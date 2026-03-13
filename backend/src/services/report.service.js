'use strict';
/**
 * Report Service
 * ──────────────────────────────────────────────────────────────────────────
 * All database operations and business logic for the Report domain.
 *
 * CLEAN ARCHITECTURE CONTRACT
 * ───────────────────────────
 * • NO req / res / next — this layer has zero knowledge of HTTP.
 * • NO socket events — callers (controllers) handle side-effects.
 * • NO audit calls — audit() middleware in the route chain handles that.
 * • All public methods return plain objects (lean: true) so callers receive
 *   serializable data without Mongoose document overhead.
 * • All methods throw ApiError for expected business-rule failures, which
 *   asyncHandler forwards to the global error middleware.
 *
 * DISTRICT SCOPING
 * ────────────────
 * `district` and `block` are derived from the authenticated actor's
 * jurisdiction IDs and stored as strings on the Report document.  This
 * denormalization enables fast dashboard filter queries without a $lookup.
 *
 * TODO: when a District / Block master-data model exists, replace the
 *       `.toString()` fallback with a name-lookup:
 *         const dist = await DistrictModel.findById(actor.districtId).lean();
 *         district = dist?.name ?? actor.districtId.toString();
 */

const Report   = require('../models/Report.model');
const ApiError = require('../utils/ApiError');

/* ── Valid FSM transitions ───────────────────────────────────────────────── */
/**
 * Defines which status transitions are permitted and who can make them.
 *
 * Key   = currentStatus
 * Value = array of { to, allowedRoles } pairs
 *
 * Service layer enforces this — schema enums only prevent invalid *values*.
 * Only this map prevents invalid *transitions* (e.g. ACTIONED → PENDING).
 */
/**
 * STATUS TRANSITION RULES (authoritative)
 * ─────────────────────────────────────────────────────────────────────────
 *
 *  FROM        TO           WHO
 *  ─────────── ──────────── ─────────────────────────────────────────────
 *  PENDING   → VERIFIED     BLOCK_OFFICER, DISTRICT_OFFICER, STATE_ADMIN
 *  PENDING   → REJECTED     BLOCK_OFFICER, DISTRICT_OFFICER, STATE_ADMIN
 *  PENDING   → DUPLICATE    BLOCK_OFFICER, DISTRICT_OFFICER, STATE_ADMIN
 *  PENDING   → CLOSED       STATE_ADMIN only  (emergency close)
 *  VERIFIED  → ACTIONED     DISTRICT_OFFICER, STATE_ADMIN
 *                             ↑ BLOCK_OFFICER cannot action — they verify;
 *                               it takes a DISTRICT_OFFICER to commit response
 *  VERIFIED  → REJECTED     BLOCK_OFFICER, DISTRICT_OFFICER, STATE_ADMIN
 *  VERIFIED  → CLOSED       STATE_ADMIN only
 *  ACTIONED  → CLOSED       STATE_ADMIN only
 *                             ↑ Closure is an administrative act confirming
 *                               the entire lifecycle is officially over
 *
 *  REJECTED, DUPLICATE, CLOSED are terminal — no outbound edges.
 */
const FSM = Object.freeze({
  PENDING: [
    { to: 'VERIFIED',  allowedRoles: ['BLOCK_OFFICER', 'DISTRICT_OFFICER', 'STATE_ADMIN'] },
    { to: 'REJECTED',  allowedRoles: ['BLOCK_OFFICER', 'DISTRICT_OFFICER', 'STATE_ADMIN'] },
    { to: 'DUPLICATE', allowedRoles: ['BLOCK_OFFICER', 'DISTRICT_OFFICER', 'STATE_ADMIN'] },
    { to: 'CLOSED',    allowedRoles: ['STATE_ADMIN'] },
  ],
  VERIFIED: [
    // DISTRICT_OFFICER and above only — committing to a response is a
    // district-level decision, not a block-level one.
    { to: 'ACTIONED',  allowedRoles: ['DISTRICT_OFFICER', 'STATE_ADMIN'] },
    { to: 'REJECTED',  allowedRoles: ['BLOCK_OFFICER', 'DISTRICT_OFFICER', 'STATE_ADMIN'] },
    { to: 'CLOSED',    allowedRoles: ['STATE_ADMIN'] },
  ],
  ACTIONED: [
    // Closure confirms the entire lifecycle is officially over.
    // Only STATE_ADMIN has the authority to do this.
    { to: 'CLOSED',    allowedRoles: ['STATE_ADMIN'] },
  ],
});

/**
 * Check whether `actor.role` is allowed to transition `report` to `toStatus`.
 *
 * Two distinct failure modes:
 *   400 BAD REQUEST — the transition does not exist in the FSM at all
 *                     (e.g. CLOSED → PENDING, or ACTIONED → PENDING).
 *   403 FORBIDDEN   — the transition exists but the actor's role is not
 *                     in the allowedRoles list for this edge.
 *
 * @param {object} report      Mongoose document (has .status, ._id).
 * @param {string} toStatus    Target status string.
 * @param {object} actor       Lean User document (has .role, ._id).
 * @throws {ApiError}          400 on invalid transition, 403 on RBAC failure.
 */
const assertTransitionAllowed = (report, toStatus, actor) => {
  const transitions = FSM[report.status] ?? [];
  const edge        = transitions.find((t) => t.to === toStatus);

  if (!edge) {
    const allowed = transitions.map((t) => t.to).join(', ') || 'none (terminal status)';
    throw ApiError.badRequest(
      `Invalid status transition: ${report.status} → ${toStatus}. ` +
      `Allowed from '${report.status}': ${allowed}`
    );
  }

  if (!edge.allowedRoles.includes(actor.role)) {
    throw ApiError.forbidden(
      `Role '${actor.role}' cannot transition a report to '${toStatus}'. ` +
      `This transition requires one of: ${edge.allowedRoles.join(', ')}`
    );
  }
};

/* ── Service object ──────────────────────────────────────────────────────── */

const ReportService = {

  /**
   * Submit a new disaster report.
   *
   * WHAT THIS METHOD OWNS
   * ─────────────────────
   *  • Derive district / block from actor jurisdiction.
   *  • Apply server-controlled defaults (status = PENDING).
   *  • Persist to MongoDB.
   *  • Return the lean document for the controller to respond with.
   *
   * WHAT THIS METHOD DOES NOT OWN
   * ────────────────────────────────
   *  • Input validation  → Joi middleware in the route chain.
   *  • Audit logging     → audit() middleware in the route chain.
   *  • Socket emission   → controller (after this method returns).
   *  • AI enrichment     → controller (fire-and-forget after response).
   *
   * @param {object} data    Joi-validated request body:
   *                         { rawText, disasterType, geoLocation, severity, images }
   * @param {object} actor   Lean User document from req.user.
   * @returns {Promise<object>}  Lean Report document.
   */
  async submit(data, actor) {
    const { rawText, disasterType, geoLocation, severity, images = [],
            district: clientDistrict, block: clientBlock } = data;

    /*
     * District & block: prefer the actor's server-side jurisdiction (ObjectId
     * → string). For PUBLIC / VOLUNTEER users with no jurisdiction, fall back
     * to the citizen-supplied district/block from the form, then 'UNSCOPED'.
     */
    const district = actor.districtId?.toString() ?? clientDistrict ?? 'UNSCOPED';
    const block     = actor.blockId?.toString()    ?? clientBlock    ?? undefined;

    const report = await Report.create({
      /* ── Attribution (server-controlled, never from client) ── */
      reporterId:   actor._id,
      reporterRole: actor.role,
      district,
      block,

      /* ── Submission content ── */
      rawText,
      disasterType,
      geoLocation: {
        type:        'Point',
        coordinates: geoLocation.coordinates,  // [lon, lat] already validated
      },
      severity,
      images,

      /* ── Lifecycle defaults ── */
      status:          'PENDING',
      statusUpdatedAt: new Date(),

      /* ── aiProcessedData defaults to null via schema ── */
    });

    return report.toObject();
  },

  /**
   * List reports for a given actor, applying jurisdiction scoping.
   *
   * Scoping rules:
   *   BLOCK_OFFICER     → can see only their district's reports
   *   DISTRICT_OFFICER  → can see only their district's reports
   *   STATE_ADMIN       → can see all reports (no district filter)
   *   FIELD_OFFICER     → can see only their district's reports
   *   VOLUNTEER / PUBLIC → can see only their own submissions
   *
   * @param {object} query   Joi-validated query params (status, severity, etc.)
   * @param {object} actor   Lean User document from req.user.
   * @returns {Promise<{ data: object[], meta: object }>}
   */
  async list(query, actor) {
    const { status, disasterType, severity, assignedTo, page = 1, limit = 20, sortBy = 'createdAt', order = 'desc' } = query;

    /* Build base filter — start with jurisdiction scope */
    const filter = {};

    if (actor.role === 'STATE_ADMIN') {
      /* No district filter — can see everything */
    } else if (['BLOCK_OFFICER', 'DISTRICT_OFFICER', 'FIELD_OFFICER', 'CAMP_MANAGER'].includes(actor.role)) {
      filter.district = actor.districtId?.toString();
    } else {
      /* PUBLIC / VOLUNTEER — can only see their own reports */
      filter.reporterId = actor._id;
    }

    /* Apply optional client filters ON TOP of the scoped filter */
    if (status)       filter.status       = status;
    if (disasterType) filter.disasterType = disasterType;
    if (severity)     filter.severity     = severity;
    if (assignedTo)   filter.assignedTo   = assignedTo;

    const skip      = (page - 1) * limit;
    const sortOrder = order === 'asc' ? 1 : -1;

    const [data, total] = await Promise.all([
      Report.find(filter)
        .sort({ [sortBy]: sortOrder })
        .skip(skip)
        .limit(limit)
        .populate('reporterId', 'name phone role')
        .populate('assignedTo',  'name role')
        .lean(),
      Report.countDocuments(filter),
    ]);

    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  },

  /**
   * Fetch a single report by _id.
   * Callers are responsible for verifying the actor has jurisdiction access.
   *
   * @param {string} reportId  MongoDB ObjectId string.
   * @returns {Promise<object>}  Lean Report document.
   * @throws {ApiError.notFound}  when the report does not exist.
   */
  async getById(reportId) {
    const report = await Report.findById(reportId)
      .populate('reporterId', 'name phone role')
      .populate('assignedTo',  'name role')
      .populate('verificationLog.actor', 'name role')
      .lean();

    if (!report) throw ApiError.notFound(`Report ${reportId} not found`);
    return report;
  },

  /**
   * Transition a report's status (officer triage).
   *
   * Enforces the FSM transition table and appends a verificationLog entry.
   * The optimisticConcurrency version key (__v) prevents concurrent updates
   * from silently overwriting each other.
   *
   * @param {string} reportId    MongoDB ObjectId string.
   * @param {string} toStatus    Target status.
   * @param {object} actor       Lean User document.
   * @param {object} [opts]      Optional fields:
   *   @param {string} [opts.note]          Triage note.
   *   @param {string} [opts.eventId]       Required when toStatus = 'ACTIONED'.
   *   @param {string} [opts.duplicateOfId] Required when toStatus = 'DUPLICATE'.
   * @returns {Promise<object>}  Updated lean Report document.
   */
  async updateStatus(reportId, toStatus, actor, opts = {}) {
    const report = await Report.findById(reportId);
    if (!report) throw ApiError.notFound(`Report ${reportId} not found`);

    /* Enforce FSM — throws ApiError on invalid transition or insufficient role */
    assertTransitionAllowed(report, toStatus, actor);

    const logEntry = {
      actor:      actor._id,
      actorRole:  actor.role,
      action:     toStatus,          // LOG_ACTIONS mirrors REPORT_STATUSES
      fromStatus: report.status,
      toStatus,
      note:       opts.note ?? null,
      timestamp:  new Date(),
    };

    report.status      = toStatus;
    report.assignedTo  = report.assignedTo;  // unchanged unless caller sets it

    if (toStatus === 'ACTIONED' && opts.eventId) {
      report.eventId    = opts.eventId;
      report.promotedAt = new Date();
      report.promotedBy = actor._id;
    }

    if (toStatus === 'DUPLICATE' && opts.duplicateOfId) {
      report.duplicateOfId = opts.duplicateOfId;
    }

    report.verificationLog.push(logEntry);

    await report.save();  // pre-save hook updates statusUpdatedAt; __v increments

    return report.toObject();
  },

  /**
   * Geospatial radius query — active reports within a radius from a point.
   *
   * Delegates entirely to Report.getNearby() which runs a $geoNear aggregation
   * pipeline.  Role-based district scoping is enforced here so officers cannot
   * query outside their jurisdiction even if they supply a different districtId.
   *
   * @param {object} params
   * @param {number}   params.lng          Longitude of the centre point.
   * @param {number}   params.lat          Latitude of the centre point.
   * @param {number}   [params.radiusKm]   Radius in kilometres (default 10).
   * @param {number}   [params.minRadiusKm] Inner exclusion radius (default 0).
   * @param {string}   [params.district]   Optional district filter from query.
   * @param {string}   [params.severity]   Optional severity filter.
   * @param {number}   [params.limit]      Max results (capped at 100 server-side).
   * @param {object}   actor              Lean User doc from req.user.
   * @returns {Promise<object[]>}
   */
  async getNearby(params, actor) {
    const {
      lng, lat,
      radiusKm    = 10,
      minRadiusKm = 0,
      district: clientDistrict,
      severity,
      limit = 50,
    } = params;

    /*
     * District scoping — same rules as list():
     *   STATE_ADMIN      → may query any district (use client-supplied value or none)
     *   All officers     → locked to their own district; client value ignored
     *   PUBLIC/VOLUNTEER → no district scope (only public data relevant to location)
     */
    let district = clientDistrict;
    if (!['STATE_ADMIN'].includes(actor.role) && actor.districtId) {
      district = actor.districtId.toString();
    }

    return Report.getNearby({
      lng,
      lat,
      radiusKm:    Math.min(radiusKm, 100),   // server-side cap at 100 km
      minRadiusKm,
      district,
      severity,
      limit:       Math.min(limit, 100),       // cap result set
    });
  },

  /**
   * Assign the report to a triage officer.
   *
   * @param {string} reportId    MongoDB ObjectId string.
   * @param {string} officerId   User _id of the assignee.
   * @param {object} actor       Lean User document of the assigning officer.
   * @returns {Promise<object>}  Updated lean Report document.
   */
  async assign(reportId, officerId, actor, opts = {}) {
    const report = await Report.findById(reportId);
    if (!report) throw ApiError.notFound(`Report ${reportId} not found`);

    if (['CLOSED', 'REJECTED', 'DUPLICATE'].includes(report.status)) {
      throw ApiError.badRequest(`Cannot assign a report in terminal status '${report.status}'`);
    }

    report.assignedTo = officerId;
    report.assignedAt = new Date();
    report.assignedBy = actor._id;

    report.verificationLog.push({
      actor:     actor._id,
      actorRole: actor.role,
      action:    'ASSIGNED',
      note:      opts?.note ?? null,
      timestamp: new Date(),
    });

    await report.save();
    return report.toObject();
  },
};

module.exports = ReportService;
