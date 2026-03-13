'use strict';
const DisasterService     = require('../services/disaster.service');
const AIService           = require('../services/ai.service');
const ApiResponse         = require('../utils/ApiResponse');
const asyncHandler        = require('../utils/asyncHandler');
const { SCOPE_CONTEXT_KEY } = require('../middleware/scopeFilter.middleware');

const DisasterController = {

  create: asyncHandler(async (req, res) => {
    const disaster = await DisasterService.create(req.body, req.user._id);

    // Async AI classification — fire & forget, don't block response
    setImmediate(async () => {
      const result = await AIService.classifyDisaster({
        title:       disaster.title,
        description: disaster.description,
      });
      if (result) {
        await require('../models/Disaster.model').findByIdAndUpdate(
          disaster._id,
          { aiClassification: result }
        );
      }
    });

    return ApiResponse.created(res, 'Disaster reported successfully', disaster);
  }),

  list: asyncHandler(async (req, res) => {
    const scopeCtx = req[SCOPE_CONTEXT_KEY] ?? null;
    const { data, meta } = await DisasterService.list(req.query, scopeCtx);
    return ApiResponse.ok(res, 'Disasters fetched', data, meta);
  }),

  getById: asyncHandler(async (req, res) => {
    const disaster = await DisasterService.getById(req.params.id);
    return ApiResponse.ok(res, 'Disaster fetched', disaster);
  }),

  /**
   * Update disaster status — AUDIT INTEGRATION EXAMPLE
   * ──────────────────────────────────────────────────
   * The route chain for this endpoint is:
   *
   *   authenticate
   *   → requireRole(BLOCK_OFFICER)                 ← RBAC gate
   *   → captureSnapshot(DisasterModel)            ← fetches pre-change doc,
   *                                                  stores it via req[AUDIT_SNAPSHOT_KEY]
   *   → audit('DISASTER_STATUS_CHANGED', …)       ← intercepts res.json(); after response
   *                                                  is sent, calls computeDiff(
   *                                                    req[AUDIT_SNAPSHOT_KEY], body.data)
   *                                                  and writes AuditLog
   *   → ctrl.updateStatus                         ← this handler — no audit code needed
   *
   * The stored AuditLog entry will contain:
   *   before: { status: 'DRAFT' }            ← only the changed fields
   *   after:  { status: 'ACTIVE' }
   *   before: { status: 'ACTIVE', severity: 'LOW' }   ← if multiple fields changed
   *   after:  { status: 'ESCALATED', severity: 'HIGH' }
   *
   * MANUAL OVERRIDE (when captureSnapshot is not in the route chain):
   * If a controller method needs to explicitly control the snapshot
   * — for example, because the pre-change doc is already fetched as part
   * of business logic — assign it directly before calling the service:
   *
   *   const { AUDIT_SNAPSHOT_KEY } = require('../middleware/audit.middleware');
   *   const existing = await DisasterService.getById(req.params.id);
   *   req[AUDIT_SNAPSHOT_KEY] = existing;   ← audit() middleware reads this Symbol key
   *   const updated = await DisasterService.updateStatus(…);
   *   return ApiResponse.ok(res, 'Status updated', updated);
   *
   * This avoids the double-fetch that would occur if captureSnapshot were
   * also in the middleware chain.
   * ──────────────────────────────────────────────────────────────────────
   */
  updateStatus: asyncHandler(async (req, res) => {
    // captureSnapshot() in the route chain has already stored the pre-change
    // document on req[AUDIT_SNAPSHOT_KEY] by this point.
    // audit() will diff it against the response body after res.json() fires.
    const disaster = await DisasterService.updateStatus(req.params.id, req.body, req.user);
    return ApiResponse.ok(res, 'Status updated', disaster);
  }),

  addFieldUpdate: asyncHandler(async (req, res) => {
    const disaster = await DisasterService.addFieldUpdate(
      req.params.id, req.body.note, req.user._id
    );
    return ApiResponse.ok(res, 'Field update added', disaster);
  }),

  getNearby: asyncHandler(async (req, res) => {
    const { lng, lat, radius } = req.query;
    const disasters = await DisasterService.getNearby({
      lng:      parseFloat(lng),
      lat:      parseFloat(lat),
      radiusKm: parseFloat(radius) || 50,
    });
    return ApiResponse.ok(res, 'Nearby disasters', disasters);
  }),

  getSummary: asyncHandler(async (req, res) => {
    /* Scope context is attached by attachScopeFilter in the route chain.
       Service will apply buildScopedQuery internally — no manual filter needed. */
    const scopeCtx = req[SCOPE_CONTEXT_KEY] ?? null;
    const summary  = await DisasterService.getSummary(scopeCtx);
    return ApiResponse.ok(res, 'Summary fetched', summary);
  }),
};

module.exports = DisasterController;
