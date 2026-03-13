'use strict';
/**
 * AccessLog Model
 * ──────────────────────────────────────────────────────────────────────────
 * Stores a lightweight record for EVERY inbound HTTP request regardless of
 * whether it mutates state.  This is intentionally separate from AuditLog,
 * which captures field-level diffs for mutation operations only.
 *
 * Design constraints:
 *  • IMMUTABLE — no index writes after insert (no update/delete paths)
 *  • TTL 90 days — access logs are operational; AuditLog keeps 2 years for
 *    compliance.  Adjust ACCESS_LOG_TTL_DAYS via env if needed.
 *  • High write volume — insertMany batching in accessLog.middleware.js
 *    keeps write pressure off the event loop.
 *  • actorEmail is intentionally omitted — PII reduction; userId is enough
 *    for join-based lookups.
 */

const mongoose = require('mongoose');

/* ── TTL ──────────────────────────────────────────────────────────────────── */
const TTL_DAYS     = parseInt(process.env.ACCESS_LOG_TTL_DAYS ?? '90', 10);
const TTL_SECONDS  = TTL_DAYS * 24 * 60 * 60;

/* ── Helpers ─────────────────────────────────────────────────────────────── */
const HTTP_METHODS  = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

/* ── Schema ──────────────────────────────────────────────────────────────── */
const accessLogSchema = new mongoose.Schema(
  {
    /* ── Actor ─────────────────────────────────────────────────────────── */
    /**
     * MongoDB ObjectId of the authenticated user.
     * Nullable — public / pre-auth endpoints (e.g. /auth/login, /auth/register)
     * are logged here too, so actorId can be absent.
     */
    actorId: {
      type:    mongoose.Schema.Types.ObjectId,
      ref:     'User',
      default: null,
      index:   true,
    },

    /**
     * Role string taken from req.user.role at request time.
     * Stored as plain string — not an enum — so that role names can evolve
     * without requiring a schema migration.
     */
    actorRole: {
      type:    String,
      trim:    true,
      default: null,
    },

    /* ── Request ───────────────────────────────────────────────────────── */
    method: {
      type:     String,
      enum:     HTTP_METHODS,
      required: true,
    },

    /**
     * req.originalUrl truncated to 512 chars.
     * Includes path + query string — useful for pagination / filter analysis.
     */
    route: {
      type:     String,
      required: true,
      maxlength: 512,
      index:    true,
    },

    /**
     * Client IP after IPv6→IPv4 normalisation (::ffff:x.x.x.x → x.x.x.x).
     * X-Forwarded-For is handled upstream by requestId.middleware.js and
     * Trust Proxy configuration — the value stored here is already resolved.
     */
    ipAddress: {
      type:    String,
      default: null,
    },

    /**
     * User-Agent header truncated to 512 chars.
     * Useful for bot detection and device analytics.
     */
    userAgent: {
      type:    String,
      default: null,
      maxlength: 512,
    },

    /* ── Response ──────────────────────────────────────────────────────── */
    /**
     * HTTP status code returned to the client (e.g. 200, 201, 400, 404, 500).
     */
    statusCode: {
      type:    Number,
      required: true,
      min: 100,
      max: 599,
    },

    /**
     * Convenience boolean derived from statusCode < 400.
     * Stored explicitly to avoid needing a range query on statusCode in
     * "show me all failed requests" dashboards.
     */
    success: {
      type:    Boolean,
      required: true,
      index:   true,
    },

    /* ── Timing ────────────────────────────────────────────────────────── */
    /**
     * Wall-clock elapsed time from when the middleware fired `next()` to when
     * the response `finish` event was emitted.  Measured in milliseconds.
     */
    durationMs: {
      type:    Number,
      required: true,
      min:     0,
    },

    /* ── Correlation ───────────────────────────────────────────────────── */
    /**
     * UUID v4 injected by requestId.middleware.js.  Stored sparse — present
     * on all requests once that middleware is deployed; absent on legacy rows.
     */
    requestId: {
      type:   String,
      sparse: true,
      index:  true,
    },
  },
  {
    /* `createdAt` acts as the canonical timestamp for this record.
       `updatedAt` is disabled — access logs are immutable after insert. */
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,

    /* Enforce immutability at the Mongoose level */
    strict: true,
  }
);

/* ── Indexes ─────────────────────────────────────────────────────────────── */

/* TTL — MongoDB automatically purges documents older than TTL_SECONDS */
accessLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: TTL_SECONDS });

/* Compound: failure analysis by route */
accessLogSchema.index({ route: 1, success: 1, createdAt: -1 });

/* Compound: per-actor activity timeline */
accessLogSchema.index({ actorId: 1, createdAt: -1 });

/* Compound: slow-request detection threshold queries */
accessLogSchema.index({ durationMs: -1, createdAt: -1 });

/* ── Immutability guard ───────────────────────────────────────────────────── */
/* Prevent any document-level updates so the collection stays append-only */
accessLogSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne'], function () {
  throw new Error('[AccessLog] Immutable collection — updates are not permitted');
});

/* ── Model ───────────────────────────────────────────────────────────────── */
const AccessLog = mongoose.model('AccessLog', accessLogSchema);

module.exports = AccessLog;
