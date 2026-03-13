'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — ThresholdMonitor Service
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  PURPOSE
 *  ───────
 *  Evaluates resource stock levels and camp occupancy against configurable
 *  thresholds after every mutating operation, persists an alert Notification,
 *  and emits a real-time WebSocket event to the relevant district room.
 *
 *  DESIGN PRINCIPLE — NON-BLOCKING / FIRE-AND-FORGET
 *  ──────────────────────────────────────────────────
 *  Every public function in this module is designed to be called WITHOUT
 *  `await` in controllers, so the HTTP response is never delayed by
 *  notification overhead.  All errors are caught internally and logged —
 *  nothing ever bubbles up to the caller.
 *
 *  Recommended call pattern (controller):
 *
 *    const resource = await ResourceService.allocate(…);
 *    ThresholdMonitor.checkResource(resource);   // ← intentionally no await
 *    return ApiResponse.ok(res, …, resource);
 *
 *  DEDUPLICATION — IN-MEMORY COOLDOWN
 *  ───────────────────────────────────
 *  An in-process Map tracks the last time each (entity, alert-level) pair
 *  fired.  Repeat alerts within the cooldown window (default 30 min) are
 *  silently suppressed, preventing alert storms when a resource oscillates
 *  around a threshold boundary.
 *
 *  For multi-process deployments, replace _cooldowns with a Redis TTL key.
 *  The interface is identical; only the backing store changes.
 *
 *  THRESHOLDS
 *  ──────────
 *  Resources: thresholdAlert.alertLevel is pre-computed by the Resource
 *             model's pre-save hook and stored on the document.  This
 *             service reads that field — it does NOT re-compute thresholds.
 *
 *  Camps:     Fixed at CAMP_NEAR_PCT (90%) and CAMP_FULL_PCT (100%).
 *             The camp is fetched by ID so only the camp's _id needs to be
 *             passed, not the full document (useful after checkIn/checkOut
 *             operations that return the occupant, not the camp).
 *
 *  SOCKET ROOMS TARGETED
 *  ─────────────────────
 *  • `district:<districtId>` — all authenticated officers in that district
 *  • `role:STATE_ADMIN`      — state-level visibility
 *
 *  Events:
 *    `alert:resource`  →  resource stock alert
 *    `alert:camp`      →  camp occupancy alert
 *
 *  PUBLIC API
 *  ──────────
 *  checkResource(resource)         — takes an already-saved Resource doc
 *  checkCampById(campId)           — fetches the camp by _id, then checks
 *  checkCamp(camp)                 — takes an already-loaded camp doc
 *  clearCooldowns()                — test/diagnostic helper
 */

const ReliefCamp   = require('../models/ReliefCamp.model');
const Notification = require('../models/Notification.model');
const { tryGetIO } = require('../utils/socket');
const logger       = require('../utils/logger');

// ─────────────────────────────────────────────────────────────────────────────
//  CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────

const CAMP_NEAR_PCT   = 90;   // occupancyPct ≥ this → CAMP_NEAR_CAPACITY
const COOLDOWN_MS     = 30 * 60 * 1000;  // 30 minutes between repeat alerts
const NOTIFICATION_TTL_MS = 30 * 24 * 60 * 60 * 1000;  // 30-day expiry for IN_APP

// ─────────────────────────────────────────────────────────────────────────────
//  IN-MEMORY COOLDOWN STORE
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Map<string, number>
 * key   : `<entity>:<id>:<subType>` e.g. "resource:65abc...:RESOURCE_CRITICAL_STOCK"
 * value : Date.now() timestamp of last emission
 */
const _cooldowns = new Map();

function _hasCooldown(key) {
  const last = _cooldowns.get(key);
  return last !== undefined && (Date.now() - last) < COOLDOWN_MS;
}

function _setCooldown(key) {
  _cooldowns.set(key, Date.now());
}

// ─────────────────────────────────────────────────────────────────────────────
//  INTERNAL — PERSIST + EMIT
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Persist one Notification document and emit the socket event.
 * NEVER throws — all errors are caught and logged.
 *
 * @param {object} opts
 * @param {string}   opts.subType        — Notification.subType value
 * @param {string}   opts.title          — Short heading shown in UI
 * @param {string}   opts.body           — Full alert message
 * @param {string}   opts.priority       — 'HIGH' | 'URGENT'
 * @param {string}   opts.roleTarget     — Role to broadcast to
 * @param {*}        opts.districtTarget — ObjectId of target district
 * @param {*}        [opts.resourceId]   — Resource._id (if resource alert)
 * @param {*}        [opts.campId]       — ReliefCamp._id (if camp alert)
 * @param {*}        [opts.eventId]      — Disaster._id (context, optional)
 * @param {object}   opts.metadata       — Threshold context for frontend
 * @param {string}   opts.socketEvent    — Socket event name to emit
 */
async function _persist(opts) {
  const {
    subType, title, body, priority,
    roleTarget, districtTarget,
    resourceId, campId, eventId,
    metadata, socketEvent,
  } = opts;

  /* ── 1. Persist to notifications collection ──────────────────────────────── */
  let notification;
  try {
    notification = await Notification.create({
      type:           'ALERT',
      subType,
      title,
      body,
      priority,
      channel:        'IN_APP',
      roleTarget,
      districtTarget: districtTarget ?? null,
      resourceId:     resourceId ?? null,
      campId:         campId     ?? null,
      eventId:        eventId    ?? null,
      metadata,
      expiresAt:      new Date(Date.now() + NOTIFICATION_TTL_MS),
    });
  } catch (dbErr) {
    logger.error('[ThresholdMonitor] Failed to persist notification', {
      subType,
      error: dbErr.message,
    });
    return;  // don't attempt socket emit if DB write failed
  }

  /* ── 2. Emit real-time WebSocket event ───────────────────────────────────── */
  try {
    const io = tryGetIO();
    if (!io) return;

    const payload = {
      notificationId: notification._id,
      subType,
      title,
      body,
      priority,
      metadata,
      createdAt:      notification.createdAt,
    };

    if (districtTarget) {
      /* Emit to every authenticated officer in this district */
      io.to(`district:${districtTarget}`).emit(socketEvent, payload);
    }

    /* State admins always receive all alerts for cross-district awareness */
    io.to('role:STATE_ADMIN').emit(socketEvent, payload);

  } catch (socketErr) {
    logger.warn('[ThresholdMonitor] Socket emission failed (alert already persisted)', {
      subType,
      notificationId: notification._id,
      error:          socketErr.message,
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  PUBLIC — RESOURCE CHECK
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Evaluate whether a Resource document warrants a threshold alert.
 *
 * Reads `resource.thresholdAlert.alertLevel` which is pre-computed by the
 * Resource model's pre-save hook on every save — this function does NOT
 * re-derive thresholds, keeping logic DRY.
 *
 * Call this AFTER any service operation that mutates quantity counters:
 *   allocate, deallocate, create, update (when totalQuantity changes).
 *
 * @param  {object} resource  Saved Mongoose Resource document (or lean clone)
 * @returns {Promise<void>}   Always resolves; never rejects.
 */
async function checkResource(resource) {
  try {
    const alertLevel = resource?.thresholdAlert?.alertLevel;

    /* No alert configuration, or stock OK — nothing to do */
    if (!alertLevel || alertLevel === 'OK') return;

    /* Cooldown check — suppress duplicate alerts within 30 min */
    const dedupKey = `resource:${resource._id}:${alertLevel}`;
    if (_hasCooldown(dedupKey)) {
      logger.debug('[ThresholdMonitor] Resource alert suppressed by cooldown', { dedupKey });
      return;
    }
    _setCooldown(dedupKey);

    /* Compute human-readable availability percentage */
    const availPct = resource.totalQuantity > 0
      ? Math.round((resource.quantityAvailable / resource.totalQuantity) * 100)
      : 0;

    const isCritical = alertLevel === 'CRITICAL';
    const subType    = isCritical ? 'RESOURCE_CRITICAL_STOCK' : 'RESOURCE_LOW_STOCK';
    const priority   = isCritical ? 'URGENT' : 'HIGH';
    const label      = isCritical ? '🔴 CRITICAL' : '🟡 WARNING';

    await _persist({
      subType,
      title:    `${label}: ${resource.resourceType} stock low — ${resource.district}`,
      body:     `Only ${resource.quantityAvailable} ${resource.unit}(s) of ` +
                `${resource.resourceType} available in ${resource.district} ` +
                `(${availPct}% of ${resource.totalQuantity} total). ` +
                (isCritical
                  ? 'Immediate replenishment required.'
                  : 'Consider requesting restock from central stores.'),
      priority,
      roleTarget:     'DISTRICT_OFFICER',
      districtTarget: resource.districtId ?? null,
      resourceId:     resource._id,
      metadata: {
        resourceType:      resource.resourceType,
        district:          resource.district,
        quantityAvailable: resource.quantityAvailable,
        quantityInUse:     resource.quantityInUse,
        totalQuantity:     resource.totalQuantity,
        availabilityPct:   availPct,
        alertLevel,
        warningPct:        resource.thresholdAlert?.warningPct  ?? null,
        criticalPct:       resource.thresholdAlert?.criticalPct ?? null,
      },
      socketEvent: 'alert:resource',
    });

    logger.info('[ThresholdMonitor] Resource alert fired', {
      subType,
      resourceId:   resource._id,
      resourceType: resource.resourceType,
      district:     resource.district,
      alertLevel,
      availPct,
    });
  } catch (err) {
    /* Belt-and-suspenders: _persist already guards itself, but wrap the
       whole function so no edge-case ever propagates to the caller. */
    logger.error('[ThresholdMonitor] checkResource failed unexpectedly', {
      resourceId: resource?._id,
      error:      err.message,
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  PUBLIC — CAMP CHECK (document variant)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Evaluate whether a ReliefCamp document warrants a capacity alert.
 *
 * @param  {object} camp  Saved Mongoose ReliefCamp document (or lean clone)
 * @returns {Promise<void>}
 */
async function checkCamp(camp) {
  try {
    if (!camp?.totalCapacity) return;

    const occupancyPct = Math.round((camp.currentOccupancy / camp.totalCapacity) * 100);

    /* Below warning threshold — nothing to do */
    if (occupancyPct < CAMP_NEAR_PCT) return;

    const isAtCapacity = camp.currentOccupancy >= camp.totalCapacity;
    const subType  = isAtCapacity ? 'CAMP_AT_CAPACITY' : 'CAMP_NEAR_CAPACITY';
    const priority = isAtCapacity ? 'URGENT' : 'HIGH';
    const label    = isAtCapacity ? '🔴 FULL' : '🟡 NEAR CAPACITY';

    const dedupKey = `camp:${camp._id}:${subType}`;
    if (_hasCooldown(dedupKey)) {
      logger.debug('[ThresholdMonitor] Camp alert suppressed by cooldown', { dedupKey });
      return;
    }
    _setCooldown(dedupKey);

    const campName = camp.campName ?? camp.name ?? 'Relief Camp';

    await _persist({
      subType,
      title:    `${label}: ${campName} — ${camp.district}`,
      body:     `${campName} in ${camp.district} is at ${occupancyPct}% capacity ` +
                `(${camp.currentOccupancy}/${camp.totalCapacity} occupants). ` +
                (isAtCapacity
                  ? 'No more admissions possible. Open additional camps immediately.'
                  : 'Consider load-balancing admissions to nearby camps.'),
      priority,
      roleTarget:     'DISTRICT_OFFICER',
      districtTarget: camp.districtId ?? null,
      campId:         camp._id,
      metadata: {
        campName,
        district:         camp.district,
        currentOccupancy: camp.currentOccupancy,
        totalCapacity:    camp.totalCapacity,
        occupancyPct,
        availableSlots:   camp.totalCapacity - camp.currentOccupancy,
        campStatus:       camp.status,
      },
      socketEvent: 'alert:camp',
    });

    logger.info('[ThresholdMonitor] Camp alert fired', {
      subType,
      campId:       camp._id,
      campName,
      district:     camp.district,
      occupancyPct,
    });
  } catch (err) {
    logger.error('[ThresholdMonitor] checkCamp failed unexpectedly', {
      campId: camp?._id,
      error:  err.message,
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  PUBLIC — CAMP CHECK (ID variant)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fetch a ReliefCamp by ID, then run checkCamp() on it.
 *
 * Use this from controllers where the operation returns a sub-document
 * (e.g. checkIn returns the occupant record, not the parent camp) so you
 * don't have the full camp document in scope:
 *
 *   ThresholdMonitor.checkCampById(req.params.id);   // no await
 *
 * @param  {string|ObjectId} campId
 * @returns {Promise<void>}
 */
async function checkCampById(campId) {
  try {
    /**
     * Lean fetch — we only need currentOccupancy, totalCapacity, district,
     * districtId, campName, and status.  Lean is faster and uses less memory
     * since we don't need the full Mongoose document for notification logic.
     */
    const camp = await ReliefCamp.findById(campId)
      .select('campName name district districtId currentOccupancy totalCapacity status _id')
      .lean();

    if (!camp) {
      logger.warn('[ThresholdMonitor] checkCampById: camp not found', { campId });
      return;
    }

    await checkCamp(camp);
  } catch (err) {
    logger.error('[ThresholdMonitor] checkCampById failed unexpectedly', {
      campId: String(campId),
      error:  err.message,
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  DIAGNOSTIC / TEST HELPER
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Flush the in-process cooldown map.
 * Call this in jest `afterEach` or when you need to force-fire an alert
 * in staging without waiting 30 minutes.
 */
function clearCooldowns() {
  _cooldowns.clear();
}

module.exports = {
  checkResource,
  checkCamp,
  checkCampById,
  clearCooldowns,
  /** Expose constants for tests and external schedulers */
  CAMP_NEAR_PCT,
  COOLDOWN_MS,
};
