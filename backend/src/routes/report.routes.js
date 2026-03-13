'use strict';
/**
 * Report Routes  —  /api/v1/reports
 * ──────────────────────────────────────────────────────────────────────────
 *
 * ROUTE MAP
 * ─────────
 *  POST   /                  submitReport   — any authenticated user
 *  GET    /                  list           — scoped by jurisdiction
 *  GET    /:id               getById        — any authenticated user
 *  PATCH  /:id/status        updateStatus   — BLOCK_OFFICER and above
 *  PATCH  /:id/assign        assign         — BLOCK_OFFICER and above
 *
 * MIDDLEWARE CHAINS
 * ─────────────────
 *  authenticate    — parse JWT, set req.user (lean); 401 if missing/expired
 *  requireRole     — RBAC check against req.user.role;        403 if denied
 *  reportLimiter   — 10 submissions / 15 min per IP;          429 if exceeded
 *  attachScopeFilter — derive req[SCOPE_CONTEXT_KEY] from role + jurisdiction
 *  validate(schema)  — Joi strip + coerce; 422 with field-level errors
 *  captureSnapshot   — store pre-change lean doc at req[AUDIT_SNAPSHOT_KEY]
 *  audit(…)        — wrap res.json(), compute diff, enqueue AuditLog entry
 *
 * AUDIT EVENT NAMES
 * ─────────────────
 *  REPORT_SUBMITTED       — new report created by any authenticated user
 *  REPORT_STATUS_CHANGED  — triage officer transitions report status via FSM
 *  REPORT_ASSIGNED        — officer assigns report to a field officer
 */

const router          = require('express').Router();
const ctrl            = require('../controllers/report.controller');
const validate        = require('../middleware/validate.middleware');
const { authenticate }                    = require('../middleware/auth.middleware');
const { requireRole }                     = require('../middleware/rbac.middleware');
const { attachScopeFilter }               = require('../middleware/scopeFilter.middleware');
const { reportLimiter }                   = require('../middleware/rateLimiter.middleware');
const { audit, captureSnapshot }          = require('../middleware/audit.middleware');
const ReportModel                         = require('../models/Report.model');
const v                                   = require('../validators/report.validator');
const { ROLES }                           = require('../config/roles');

/* ── Submit a new disaster report ────────────────────────────────────────── */
/*
 *  Who can submit:  any authenticated user (PUBLIC and above)
 *
 *  Middleware sequence:
 *    1. authenticate     — 401 if no/expired JWT
 *    2. reportLimiter    — 429 after 10 reports / 15 min per IP
 *    3. validate(...)    — 422 with field-level Joi errors; strips unknown fields
 *       Strips any client-supplied reporterId / reporterRole / status / district
 *       so they are derived server-side from req.user in ReportService.submit()
 *    4. audit(...)       — wraps res.json(); fires setImmediate after response;
 *       stores ACTION=REPORT_SUBMITTED, before=null, after=created document
 *    5. ctrl.submitReport — creates Report, schedules AI enrichment, emits WS
 *
 *  201 Created on success.
 */
router.post(
  '/',
  authenticate,
  reportLimiter,
  validate(v.submitReport),
  audit('REPORT_SUBMITTED', 'REPORT', 'Report'),
  ctrl.submitReport
);

/* ── List reports (scoped by jurisdiction) ───────────────────────────────── */
/*
 *  STATE_ADMIN    — all reports
 *  DISTRICT_OFFICER / BLOCK_OFFICER / FIELD_OFFICER — own district
 *  PUBLIC / VOLUNTEER — own submissions only
 *
 *  attachScopeFilter derives req[SCOPE_CONTEXT_KEY] from role + districtId/blockId.
 *  ReportService.list() applies that scope to the MongoDB query.
 */
router.get(
  '/',
  authenticate,
  attachScopeFilter,
  validate(v.listReports, 'query'),
  ctrl.list
);

/* ── Geospatial radius query ─────────────────────────────────────────────── */
/*
 *  GET /nearby?lat=25.6&lng=85.1&radiusKm=10&severity=HIGH&limit=50
 *
 *  MUST be declared before /:id so Express does not match the literal
 *  string "nearby" as a Mongo ObjectId parameter.
 *
 *  Returns reports sorted nearest-first; each document includes:
 *    distanceMetres, distanceKm  — computed by $geoNear aggregation stage
 *
 *  Active statuses only:  PENDING, VERIFIED, ACTIONED
 *  CLOSED / REJECTED / DUPLICATE are excluded server-side.
 */
router.get(
  '/nearby',
  authenticate,
  validate(v.nearbyReports, 'query'),
  ctrl.getNearby
);

/* ── Get a single report by ID ───────────────────────────────────────────── */
router.get(
  '/:id',
  authenticate,
  ctrl.getById
);

/* ── Transition report status ────────────────────────────────────────────── */
/*
 *  Route-level floor gate:  BLOCK_OFFICER and above.
 *  Per-transition RBAC:     enforced by the FSM inside ReportService.
 *
 *  Full role → permitted transitions:
 *
 *   BLOCK_OFFICER     → VERIFIED, REJECTED, DUPLICATE
 *   DISTRICT_OFFICER  → VERIFIED, REJECTED, DUPLICATE, ACTIONED
 *   STATE_ADMIN       → VERIFIED, REJECTED, DUPLICATE, ACTIONED, CLOSED
 *
 *  Any attempt outside these edges returns 403 (wrong role) or 400
 *  (invalid path) from the service before any DB write occurs.
 *
 *  Middleware execution order:
 *
 *   1. authenticate         — 401 if no / expired JWT
 *   2. requireRole(BLOCK_OFFICER) — 403 if role < BLOCK_OFFICER
 *   3. captureSnapshot      — Runs findById BEFORE the update;
 *                             stores lean doc at req[AUDIT_SNAPSHOT_KEY]
 *   4. validate(...)        — 422 with field-level Joi errors;
 *                             eventId required for ACTIONED,
 *                             duplicateOfId required for DUPLICATE
 *   5. audit(...)           — wraps res.json(); after response fires:
 *                             computeDiff(snapshot, updatedDoc)
 *                             → AuditLog { before.status, after.status, Δ }
 *   6. ctrl.updateStatus    — FSM enforcement, verificationLog append,
 *                             socket broadcast, ApiResponse.ok()
 */
router.patch(
  '/:id/status',
  authenticate,
  requireRole(ROLES.BLOCK_OFFICER),
  captureSnapshot(ReportModel),
  validate(v.updateReportStatus),
  audit('REPORT_STATUS_CHANGED', 'REPORT', 'Report'),
  ctrl.updateStatus
);

/* ── Assign report to a field officer ────────────────────────────────────── */
router.patch(
  '/:id/assign',
  authenticate,
  requireRole(ROLES.BLOCK_OFFICER),
  captureSnapshot(ReportModel),
  audit('REPORT_ASSIGNED', 'REPORT', 'Report'),
  ctrl.assign
);

module.exports = router;
