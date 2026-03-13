'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — auditLogs Collection
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  DESIGN CONTRACT
 *  ───────────────
 *  • Records are IMMUTABLE — no update or delete operations ever.
 *  • Every write (HTTP or cron) that mutates state appends here.
 *  • before/after fields store field-level JSON diff for forensic replay.
 *  • TTL index auto-purges entries after 2 years (regulatory retention).
 *  • This collection should live in a SEPARATE MongoDB Atlas project
 *    in a production deployment so compromised app credentials
 *    cannot tamper with it.
 *
 *  RELATIONSHIPS
 *  ─────────────
 *  AuditLog ──► User           (actorId)     many-to-one
 *  AuditLog ──► <any model>    (targetId)    polymorphic ref
 */

const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    /* ── Who performed the action ─────────────────────────────────── */
    actorId:   { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    actorRole: String,
    actorEmail:{ type: String, select: false },    // PII — excluded by default

    /* ── What happened ────────────────────────────────────────────── */
    action:      { type: String, required: true, uppercase: true },  // 'DISASTER_REPORTED'
    module:      { type: String, required: true, uppercase: true },  // 'DISASTER'
    targetId:    mongoose.Schema.Types.ObjectId,                     // affected document
    targetModel: String,                                             // 'Disaster'

    /**
     * Contextual severity of the audited action — NOT the outcome status.
     *   LOW    → read-only, list, getById operations
     *   MEDIUM → standard writes (create, update)
     *   HIGH   → role changes, escalations, bulk ops
     *   CRITICAL → account suspension, data deletion, STATE_ADMIN ops
     */
    severity: {
      type:    String,
      enum:    ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
      default: 'LOW',
    },

    /* ── HTTP request context ─────────────────────────────────────── */
    method:     String,     // GET, POST, PATCH, DELETE
    endpoint:   String,     // /api/v1/disasters/65abc...
    ipAddress:  String,
    userAgent:  String,
    requestId:  String,     // X-Request-ID header — correlates logs for one HTTP call
    sessionId:  String,     // JWT jti — groups all actions in one user session
    durationMs: Number,     // response time (ms) — set by audit middleware

    /* ── Field-level diff snapshot ────────────────────────────────── */
    /**
     * Stored as plain objects (not subdocuments) so forensic replay
     * works regardless of schema version at time of write.
     */
    before: mongoose.Schema.Types.Mixed,
    after:  mongoose.Schema.Types.Mixed,

    /* ── Outcome ──────────────────────────────────────────────────── */
    status:    { type: String, enum: ['SUCCESS', 'FAILURE'], default: 'SUCCESS' },
    errorCode: String,    // application error code if status=FAILURE
    message:   String,
  },
  {
    timestamps: true,
    versionKey: false,
    // IMMUTABLE — override save/update to be no-ops via middleware layer.
    // This schema intentionally has no update hooks; all writes are insertions.
  }
);

/* ── TTL: auto-delete after 2 years (regulatory retention) ──────────────── */
auditLogSchema.index({ createdAt:  1 }, { expireAfterSeconds: 2 * 365 * 24 * 60 * 60 });
auditLogSchema.index({ actorId:    1 });
auditLogSchema.index({ module:     1, action:   1 });
auditLogSchema.index({ targetId:   1 });
auditLogSchema.index({ severity:   1, createdAt: -1 });
auditLogSchema.index({ requestId:  1 }, { sparse: true });
auditLogSchema.index({ sessionId:  1 }, { sparse: true });

module.exports = mongoose.model('AuditLog', auditLogSchema);
