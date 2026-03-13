'use strict';
/**
 * Report Controller
 * ──────────────────────────────────────────────────────────────────────────
 * Thin orchestration layer — HTTP in, structured JSON out.
 *
 * RESPONSIBILITIES
 * ────────────────
 *   1. Delegate business logic to ReportService.
 *   2. Emit WebSocket events (non-blocking, non-crashing).
 *   3. Return a structured ApiResponse envelope.
 *   4. Schedule fire-and-forget AI enrichment after the response is sent.
 *
 * RESPONSIBILITIES OWNED BY THE ROUTE CHAIN — NOT HERE
 * ──────────────────────────────────────────────────────
 *   • Input validation   → validate(v.submitReport) middleware
 *   • Authentication     → authenticate middleware (sets req.user)
 *   • RBAC               → requireRole() middleware (per route)
 *   • Rate limiting      → reportLimiter middleware
 *   • Audit logging      → audit() middleware (intercepts res.json after send)
 *
 * SOCKET EVENT CONTRACT
 * ─────────────────────
 * On a successful submission, a `report:new` event is broadcast to the
 * `district:<districtId>` room so dashboard clients receive live updates
 * without polling.
 *
 * The payload is intentionally minimal — it contains only the fields needed
 * to render a dashboard row and display a toast notification.  Clients that
 * need the full document issue a separate GET /api/v1/reports/:id request.
 *
 * If socket.io is unavailable (e.g. test environment, init race), the
 * emission is silently skipped via tryGetIO() — it never blocks the response.
 */

const ReportService   = require('../services/report.service');
const ApiResponse     = require('../utils/ApiResponse');
const asyncHandler    = require('../utils/asyncHandler');
const logger          = require('../utils/logger');
const { tryGetIO }    = require('../utils/socket');

/* ── Socket event helper ─────────────────────────────────────────────────── */

/**
 * Emit a WebSocket event to the report's district room.
 *
 * Designed to be called AFTER the HTTP response is sent (post-res.json).
 * All errors are caught and logged — socket emission failure must NEVER
 * propagate to the client as an HTTP error.
 *
 * @param {string} event    Socket event name, e.g. 'report:new'
 * @param {object} payload  Serializable event payload.
 * @param {string} room     Room name, e.g. 'district:<id>'
 */
const emitToRoom = (event, payload, room) => {
  try {
    const io = tryGetIO();
    if (!io) return;  // Socket.io not yet initialised (e.g. test environment)

    io.to(room).emit(event, payload);

    logger.debug('[ReportController] Socket event emitted', { event, room });
  } catch (err) {
    /* Log and swallow — socket issues must not affect the HTTP response */
    logger.error('[ReportController] Socket emission error', {
      event,
      room,
      error: err.message,
    });
  }
};

/* ── Controller methods ──────────────────────────────────────────────────── */

const ReportController = {

  /**
   * POST /api/v1/reports
   * Submit a new disaster report.
   *
   * Route middleware chain (enforced in report.routes.js):
   *   authenticate → reportLimiter → validate(submitReport)
   *   → audit('REPORT_SUBMITTED', 'REPORT', 'Report') → this handler
   *
   * The audit() middleware wraps res.json() BEFORE this handler runs.
   * When this handler calls ApiResponse.created(), the audit wrapper fires
   * AFTER the response is delivered, computing the diff and enqueuing:
   *   action:      'REPORT_SUBMITTED'
   *   module:      'REPORT'
   *   actorId:     req.user._id
   *   after.data:  the created Report document
   *   status:      'SUCCESS'
   */
  submitReport: asyncHandler(async (req, res) => {
    /*
     * req.body is Joi-validated and sanitised by the time we arrive here.
     * Required: rawText, disasterType, geoLocation
     * Optional: severity (default 'MEDIUM'), images (default [])
     */
    const report = await ReportService.submit(req.body, req.user);

    /*
     * ── WebSocket: broadcast to the district room ──────────────────────
     *
     * This runs SYNCHRONOUSLY before res.json() so the socket event reaches
     * dashboard clients in the same event-loop tick as the HTTP response.
     *
     * Payload is intentionally minimal — only what a dashboard list row needs:
     *   reportId, district, disasterType, severity, geoLocation, createdAt, reporterRole
     *
     * Connected BLOCK_OFFICER / DISTRICT_OFFICER clients in
     * `district:<districtId>` see the new row appear instantly.
     *
     * emitToRoom() catches all errors internally — no try/catch needed here.
     */
    emitToRoom(
      'report:new',
      {
        reportId:     report._id,
        district:     report.district,
        block:        report.block,
        disasterType: report.disasterType,
        severity:     report.severity,
        geoLocation:  report.geoLocation,
        reporterRole: report.reporterRole,
        status:       report.status,
        createdAt:    report.createdAt,
      },
      `district:${report.district}`
    );

    /*
     * ── AI enrichment — fire and forget ───────────────────────────────
     *
     * Schedule asynchronous AI classification AFTER the response is sent.
     * setImmediate() guarantees the HTTP response is already flushed to the
     * network before any AI-service I/O begins, so the client never waits
     * for the AI call.
     *
     * On completion, the AI job updates aiProcessedData on the Report and
     * emits a `report:ai_processed` socket event.
     *
     * Errors are logged and silently swallowed — AI failure must never
     * retroactively fail a submitted report.
     */
    setImmediate(async () => {
      try {
        const AIService = require('../services/ai.service');

        const aiResult = await AIService.classifyDisaster({
          rawText:      report.rawText,
          disasterType: report.disasterType,
        });

        if (aiResult) {
          const Report = require('../models/Report.model');

          const updated = await Report.findByIdAndUpdate(
            report._id,
            {
              $set: {
                aiProcessedData: {
                  suggestedType:     aiResult.label,
                  suggestedSeverity: aiResult.severity,
                  confidence:        aiResult.confidence,
                  reasoning:         aiResult.reasoning,
                  urgencyFlags:      aiResult.urgencyFlags ?? [],
                  keywords:          aiResult.keywords     ?? [],
                  modelId:           aiResult.modelId,
                  modelVersion:      aiResult.modelVersion,
                  processedAt:       new Date(),
                },
              },
            },
            { new: true, lean: true }
          );

          /* Notify district room that AI processing is complete */
          if (updated) {
            emitToRoom(
              'report:ai_processed',
              {
                reportId:          updated._id,
                suggestedType:     aiResult.label,
                suggestedSeverity: aiResult.severity,
                confidence:        aiResult.confidence,
                urgencyFlags:      aiResult.urgencyFlags ?? [],
              },
              `district:${report.district}`
            );
          }
        }
      } catch (aiErr) {
        logger.error('[ReportController] AI enrichment failed', {
          reportId: report._id,
          error:    aiErr.message,
        });
      }
    });

    /*
     * Return the report document inside the standard API envelope.
     *
     * The audit() middleware intercepts this res.json() call:
     *   before = null (CREATE event — no snapshot was taken)
     *   after  = { data: report }   ← only the new document
     *
     * The AuditLog entry is written asynchronously via the write queue
     * and does NOT add latency to this response.
     */
    return ApiResponse.created(res, 'Report submitted successfully', report);
  }),

  /**
   * GET /api/v1/reports/nearby
   * Active reports within a radius from a coordinate point.
   *
   * Route middleware chain:
   *   authenticate → validate(v.nearbyReports, 'query') → this handler
   *
   * Results are sorted nearest-first by the $geoNear aggregation stage.
   * Each document includes computed fields:
   *   distanceMetres  — raw SI distance from the query centre
   *   distanceKm      — rounded to 2 dp, suitable for UI display
   *
   * District scoping (enforced in service):
   *   STATE_ADMIN   — may query any location without district lock-in
   *   All officers  — locked to own district regardless of ?district= param
   *   PUBLIC        — no district scope; sees all active nearby reports
   */
  getNearby: asyncHandler(async (req, res) => {
    const reports = await ReportService.getNearby(req.query, req.user);
    return ApiResponse.ok(
      res,
      `${reports.length} active report(s) found within ${req.query.radiusKm ?? 10} km`,
      reports,
      { count: reports.length }
    );
  }),

  /**
   * GET /api/v1/reports
   * List reports — scoped to the authenticated user's jurisdiction.
   */
  list: asyncHandler(async (req, res) => {
    const { data, meta } = await ReportService.list(req.query, req.user);
    return ApiResponse.ok(res, 'Reports fetched', data, meta);
  }),

  /**
   * GET /api/v1/reports/:id
   * Fetch a single report by ID.
   */
  getById: asyncHandler(async (req, res) => {
    const report = await ReportService.getById(req.params.id);
    return ApiResponse.ok(res, 'Report fetched', report);
  }),

  /**
   * PATCH /api/v1/reports/:id/status
   * Transition report status (officer triage action).
   *
   * Route middleware chain (enforced in report.routes.js):
   *   authenticate
   *   → requireRole(BLOCK_OFFICER)          floor gate (route)
   *   → captureSnapshot(ReportModel)        store pre-update doc for audit diff
   *   → validate(v.updateReportStatus)      Joi — strips unknown, coerces types
   *   → audit('REPORT_STATUS_CHANGED', …)   wrap res.json for async AuditLog
   *   → this handler
   *
   * ROLE ENFORCEMENT IS LAYERED
   * ───────────────────────────
   *  Layer 1 — route gate:  requireRole(BLOCK_OFFICER)
   *    → Rejects PUBLIC / VOLUNTEER / CAMP_MANAGER / FIELD_OFFICER with 403
   *      before any DB work happens.
   *
   *  Layer 2 — FSM gate:  assertTransitionAllowed() inside ReportService
   *    → Per-transition role check.  Examples:
   *        VERIFIED → ACTIONED  requires DISTRICT_OFFICER or STATE_ADMIN
   *        *        → CLOSED    requires STATE_ADMIN only
   *    → Throws ApiError.forbidden(403) if the actor's role is not in
   *      the allowedRoles list for that specific edge.
   *
   * This two-layer approach means:
   *   • BLOCK_OFFICER can VERIFY or REJECT but cannot ACTION or CLOSE.
   *   • DISTRICT_OFFICER can VERIFY, REJECT, and ACTION but cannot CLOSE.
   *   • STATE_ADMIN can perform every transition including CLOSE.
   */
  updateStatus: asyncHandler(async (req, res) => {
    const { status, note, eventId, duplicateOfId } = req.body;

    const updated = await ReportService.updateStatus(
      req.params.id,
      status,
      req.user,
      { note, eventId, duplicateOfId }
    );

    /*
     * Recover the pre-transition status from the verificationLog entry the
     * service just appended.  This is the only reliable source — we do NOT
     * read req.body._prevStatus because it is client-supplied.
     *
     * verificationLog is append-only; the last element is the entry we just
     * created in ReportService.updateStatus().
     */
    const lastEntry  = updated.verificationLog[updated.verificationLog.length - 1];
    const fromStatus = lastEntry?.fromStatus ?? 'UNKNOWN';

    /* ── Broadcast to district room (dashboard list view) ─────────────── */
    emitToRoom(
      'report:status_changed',
      {
        reportId:   updated._id,
        fromStatus,
        toStatus:   updated.status,
        severity:   updated.severity,
        district:   updated.district,
        actorId:    req.user._id,
        actorRole:  req.user.role,
        note:       note ?? null,
        timestamp:  lastEntry?.timestamp ?? new Date(),
      },
      `district:${updated.district}`
    );

    /* ── Broadcast to report-specific room (detail view watchers) ──────── */
    emitToRoom(
      'report:status_changed',
      { reportId: updated._id, fromStatus, toStatus: updated.status },
      `report:${updated._id}`
    );

    return ApiResponse.ok(res, `Report status updated to ${status}`, updated);
  }),

  /**
   * PATCH /api/v1/reports/:id/assign
   * Assign a report to a triage officer.
   */
  assign: asyncHandler(async (req, res) => {
    const { officerId } = req.body;

    const updated = await ReportService.assign(
      req.params.id,
      officerId,
      req.user
    );

    emitToRoom(
      'report:assigned',
      {
        reportId:   updated._id,
        district:   updated.district,
        assignedTo: updated.assignedTo,
      },
      `district:${updated.district}`
    );

    return ApiResponse.ok(res, 'Report assigned successfully', updated);
  }),
};

module.exports = ReportController;
