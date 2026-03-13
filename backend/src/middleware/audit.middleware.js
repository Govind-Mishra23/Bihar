'use strict';

const { randomUUID } = require('crypto');
const AuditLog       = require('../models/AuditLog.model');
const logger         = require('../utils/logger');

// ─────────────────────────────────────────────────────────────────────────────
//  Module-level constants
//  Defined once here — never recreated inside hot function paths.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Well-known Symbol used to carry the pre-mutation document snapshot on the
 * request object across middleware.
 *
 * A Symbol is used in place of a plain string property (e.g. __auditBefore)
 * to guarantee there is no accidental collision with other middleware that
 * writes properties onto `req`.
 *
 * Exported so controllers can attach a manual snapshot when captureSnapshot()
 * is not in the middleware chain:
 *
 *   const { AUDIT_SNAPSHOT_KEY } = require('../middleware/audit.middleware');
 *   req[AUDIT_SNAPSHOT_KEY] = await DisasterService.getById(req.params.id);
 *
 * Symbol.for() is used (rather than Symbol()) so the same key is resolved
 * across multiple require() calls in test environments.
 */
const AUDIT_SNAPSHOT_KEY = Symbol.for('bdirs.auditBefore');

/**
 * Document fields excluded from the before/after diff.
 *
 * Defined once at module level — NOT recreated on every computeDiff() call.
 *
 * Excluded because they:
 *   – change on every save (_id, __v, createdAt, updatedAt)
 *   – are large, append-only sub-arrays that are diffed at a coarser level
 *     by dedicated audit events (timeline, loginHistory, …)
 */
const DIFF_SKIP_FIELDS = Object.freeze(new Set([
  '_id', '__v', 'createdAt', 'updatedAt',
  'timeline', 'loginHistory', 'assignmentHistory', 'maintenanceLog',
]));

/** Canonical severity values — single source of truth, no magic strings. */
const SEVERITY = Object.freeze({
  LOW:      'LOW',
  MEDIUM:   'MEDIUM',
  HIGH:     'HIGH',
  CRITICAL: 'CRITICAL',
});

/**
 * Frozen Set of valid severity strings.
 *
 * Replaces `Object.values(SEVERITY).includes(x)` at factory-validation time:
 *   – `Set#has()` is O(1) vs O(n) for `Array#includes()`.
 *   – More importantly, it is the correct semantic: membership test, not search.
 * With only 4 members the runtime difference is negligible, but O(1) is the
 * *correct* Big-O for "is this value a member of a fixed enumeration".
 */
const SEVERITY_VALUES = Object.freeze(new Set(Object.values(SEVERITY)));

/**
 * HTTP methods that mutate server state and therefore warrant MEDIUM severity
 * when they succeed. Stored as a Set for O(1) lookup.
 */
const MUTATING_METHODS = Object.freeze(new Set(['POST', 'PUT', 'PATCH']));

/**
 * Maximum character length stored for the User-Agent header.
 *
 * A crafted, unbounded User-Agent value would inflate every AuditLog document.
 * Truncating at 512 chars preserves enough signal for forensic analysis while
 * capping the worst-case document size contribution from a single field.
 */
const MAX_UA_LENGTH = 512;

/**
 * Maximum character length stored for the response message field.
 *
 * Response bodies are author-controlled, but defensive truncation prevents
 * unusually large error messages (e.g. stack traces) from bloating log documents.
 */
const MAX_MESSAGE_LENGTH = 512;

/**
 * WeakSet of response objects that already have the audit json-wrapper installed.
 *
 * Using a WeakSet (versus a Symbol property mutated onto `res`) has three
 * advantages:
 *   1. Does not pollute the Express response object with a module-private key.
 *   2. Entries are garbage-collected automatically when `res` is GC'd — no leak.
 *   3. State is fully encapsulated inside this module, not spread across
 *      multiple objects.
 *
 * Behaviour: if `audit()` appears twice in the same route chain, the second
 * call finds `res` already in the set and skips re-wrapping, ensuring exactly
 * one AuditLog entry is written per response.
 */
const _wrappedResponses = new WeakSet();

/**
 * MongoDB ObjectId format: 24 lowercase hex characters.
 * Used in captureSnapshot to guard against unnecessary DB CastError round-trips
 * when req.params.id is a non-ObjectId value (e.g. 'me', 'latest', 'summary').
 */
const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;

// ─────────────────────────────────────────────────────────────────────────────
//  Private helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolve the canonical client IP address.
 *
 * Resolution order:
 *   1. `req.ip` — set by Express from the TCP socket (or from x-forwarded-for
 *      when `app.set('trust proxy', n)` is configured correctly for the
 *      deployment topology). This is the only path where x-forwarded-for is
 *      trusted, because Express validates the proxy chain before using it.
 *   2. `req.socket.remoteAddress` — the raw TCP peer address; always reflects
 *      the directly connected peer (load balancer / proxy in production).
 *   3. `'unknown'` — last-resort sentinel so the field is never null.
 *
 * DELIBERATELY EXCLUDED: reading `req.headers['x-forwarded-for']` directly.
 * That header is trivially forged by any client and must only be consumed
 * after Express's proxy-trust chain has validated it (i.e. via `req.ip`).
 *
 * @param   {import('express').Request} req
 * @returns {string}
 */
const resolveClientIp = (req) => {
  const raw = req.ip || req.socket?.remoteAddress || 'unknown';
  // Normalise IPv6-mapped IPv4 (e.g. '::ffff:192.168.1.1' → '192.168.1.1') so
  // audit records contain consistent, human-readable addresses regardless of
  // whether the Node.js socket operates in dual-stack mode.
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
};

/**
 * Derive the appropriate audit severity for an HTTP event when no explicit
 * override was supplied by the route author.
 *
 * Precedence (highest to lowest):
 *   1. Any error response (4xx / 5xx) → CRITICAL
 *   2. Successful DELETE               → HIGH
 *   3. Successful state mutation       → MEDIUM  (POST / PUT / PATCH)
 *   4. Everything else                 → LOW     (GET, HEAD, …)
 *
 * @param   {string} method      HTTP method, uppercase.
 * @param   {number} statusCode  HTTP response status code.
 * @returns {string}
 */
const deriveSeverity = (method, statusCode) => {
  if (statusCode >= 400)            return SEVERITY.CRITICAL;
  if (method === 'DELETE')          return SEVERITY.HIGH;
  if (MUTATING_METHODS.has(method)) return SEVERITY.MEDIUM;
  return SEVERITY.LOW;
};

/**
 * Validate and return the X-Request-Id header value.
 *
 * NOTE: This function is intentionally removed.
 *
 * requestId.middleware.js (registered globally in app.js before all routes)
 * already performs UUID v4 validation, sets req.requestId, and echoes the
 * response header.  Having a second derivation here created a duplication
 * that could diverge silently if either implementation changed.
 *
 * The audit() factory below reads req.requestId directly, falling back to a
 * fresh randomUUID() only as a safety net for test environments that bypass
 * the global middleware stack.
 */

/**
 * Sanitise and truncate any string value to a caller-supplied maximum length.
 *
 * Replaces the former separate `sanitiseUserAgent` / `sanitiseMessage` helpers
 * — both did identical work with different length caps.  A single parameterised
 * function eliminates the duplication and makes the constraint explicit at each
 * call site.
 *
 * Returns `null` for any non-string or falsy input so callers receive a clean
 * sentinel value rather than an empty string.
 *
 * @param   {unknown} value   Raw value to sanitise.
 * @param   {number}  maxLen  Maximum UTF-16 code unit length to retain.
 * @returns {string|null}
 */
const truncateString = (value, maxLen) => {
  if (!value || typeof value !== 'string') return null;
  return value.slice(0, maxLen);
};

// ─────────────────────────────────────────────────────────────────────────────
//  Diff engine helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Produce a stable, key-sorted JSON string for reliable deep-equality checks.
 *
 * Plain `JSON.stringify` has a well-known key-ordering hazard:
 *   JSON.stringify({ b: 1, a: 2 }) !== JSON.stringify({ a: 2, b: 1 })
 * Mongoose `.lean()` documents returned from different query paths (e.g. a
 * `findById` vs a populated subdocument) can have differing key orders even
 * when the data is identical.  Without sort-normalisation, `computeDiff` would
 * produce false-positive change detections.
 *
 * Arrays are NOT key-sorted — array element order is semantically meaningful
 * and must be preserved.  Only plain objects are normalised.
 *
 * @param   {unknown} value  Any JSON-serialisable value.
 * @returns {string}
 */
const stableStringify = (value) => {
  // Primitives, null, and arrays go straight to JSON.stringify — no key sorting
  // needed.  Arrays retain their element order.
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return JSON.stringify(value);
  }
  // Plain objects: sort keys so that {b:1,a:2} and {a:2,b:1} produce the same
  // string.  Recurse through nested objects via JSON.stringify's replacer — we
  // keep it simple here since we call stableStringify once per field, and each
  // field is typically a scalar, Date, or shallow sub-document.
  const sorted = /** @type {Record<string, unknown>} */ ({});
  for (const key of Object.keys(value).sort()) {
    sorted[key] = value[key];
  }
  return JSON.stringify(sorted);
};

// ─────────────────────────────────────────────────────────────────────────────
//  Diff engine
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Produce a field-level diff between two plain document snapshots.
 *
 * Returns `{ before, after }` containing only the keys whose values changed.
 * For CREATE events where no previous snapshot exists, returns:
 *   `{ before: null, after: currDoc }`.
 *
 * Deep comparison is performed via JSON serialisation — handles nested objects
 * and arrays without an external deep-equal dependency. Values of `undefined`
 * are normalised to `null` during serialisation.
 *
 * @param   {object|null} prevDoc  Lean document before mutation.
 * @param   {object|null} currDoc  Lean document (or response payload) after mutation.
 * @returns {{ before: object|null, after: object|null }}
 */
const computeDiff = (prevDoc, currDoc) => {
  // No previous document → the entire currDoc is the "after" (e.g. a CREATE).
  if (!prevDoc || !currDoc) {
    return { before: prevDoc ?? null, after: currDoc ?? null };
  }

  const allKeys    = new Set([...Object.keys(prevDoc), ...Object.keys(currDoc)]);
  const diffBefore = {};
  const diffAfter  = {};

  for (const key of allKeys) {
    if (DIFF_SKIP_FIELDS.has(key)) continue;

    // JSON.stringify gives deep equality for nested objects and arrays.
    //
    // Safety: wrap each stringify call individually so a non-serialisable
    // value in one field (e.g. a circular reference on a partially-populated
    // sub-document) degrades gracefully to a sentinel string rather than
    // throwing and aborting the entire diff.
    let prev, curr;
    // Use stableStringify (key-sorted) instead of plain JSON.stringify to
    // avoid false-positive diffs caused solely by property insertion order
    // differences between two lean() query results.
    try { prev = stableStringify(prevDoc[key] ?? null); } catch { prev = '[[unserializable]]'; }
    try { curr = stableStringify(currDoc[key]  ?? null); } catch { curr = '[[unserializable]]'; }

    if (prev !== curr) {
      diffBefore[key] = prevDoc[key] ?? null;
      diffAfter[key]  = currDoc[key]  ?? null;
    }
  }

  const hasChanges = Object.keys(diffBefore).length > 0;
  return {
    before: hasChanges ? diffBefore : null,
    after:  hasChanges ? diffAfter  : null,
  };
};

// ─────────────────────────────────────────────────────────────────────────────
//  Payload builder  (pure — no I/O, fully unit-testable)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build the AuditLog document payload from the completed request context.
 *
 * Extracted from the audit() middleware closure so it can be unit-tested
 * independently without spinning up an Express app or mocking Mongoose.
 *
 * @param {object}                             p
 * @param {import('express').Request}          p.req
 * @param {import('express').Response}         p.res
 * @param {object|null}                        p.body          Parsed response body.
 * @param {string}                             p.action        Audit event label.
 * @param {string}                             p.domainModule  Domain label.
 * @param {string|null}                        p.targetModel   Mongoose model name.
 * @param {string}                             p.severity      Resolved severity.
 * @param {string}                             p.requestId     UUID for this request.
 * @param {number}                             p.durationMs    Round-trip time in ms.
 * @returns {object}  Plain object ready for AuditLog.create().
 */
const buildAuditPayload = ({
  req, res, body,
  action, domainModule, targetModel,
  severity, requestId, durationMs,
}) => {
  const isSuccess       = res.statusCode < 400;
  const { before, after } = computeDiff(
    req[AUDIT_SNAPSHOT_KEY] ?? null,
    isSuccess ? (body?.data ?? null) : null,
  );

  return {
    /* ── Actor ──────────────────────────────────────────────────────── */
    actorId:    req.user?._id   ?? null,
    actorRole:  req.user?.role  ?? null,
    // PII — stored for forensic audit trails only; never exposed in API responses.
    // User.email has select:false; the authenticate middleware uses select('+email')
    // so req.user.email is available here without an extra DB query.
    actorEmail: req.user?.email ?? null,

    /* ── Event ──────────────────────────────────────────────────────── */
    action,
    module:      domainModule,
    severity,
    // Prefer the URL param id; fall back to the created document's _id.
    // Guard against list endpoints where body.data is an array — in that case
    // there is no single targetId for the event.
    targetId:    req.params?.id ?? (Array.isArray(body?.data) ? null : body?.data?._id) ?? null,
    targetModel: targetModel    ?? null,

    /* ── State delta (only changed keys) ────────────────────────────── */
    before,
    after,

    /* ── Request context ────────────────────────────────────────────── */
    method:    req.method,
    endpoint:  req.originalUrl,
    ipAddress: resolveClientIp(req),
    userAgent: truncateString(req.headers['user-agent'], MAX_UA_LENGTH),
    requestId,
    sessionId: req.user?.jti ?? null,
    durationMs,

    /* ── Outcome ────────────────────────────────────────────────────── */
    status:    isSuccess ? 'SUCCESS' : 'FAILURE',
    errorCode: body?.errorCode ?? null,
    // Truncate to prevent large error payloads (e.g. stack traces) inflating AuditLog documents.
    message:   truncateString(body?.message, MAX_MESSAGE_LENGTH),
  };
};

// ─────────────────────────────────────────────────────────────────────────────
//  Async write queue
//
//  At low traffic one setImmediate + AuditLog.create() per request is fine.
//  Above ~100 concurrent mutations each request opens a separate Mongoose
//  operation, saturating the connection pool and adding latency to every audit
//  write.  A bounded in-process queue drains in a single insertMany() per
//  event-loop turn, cutting round-trips from O(N requests) to O(1).
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Maximum payloads held in the buffer before the oldest entry is evicted.
 *
 * Back-of-envelope sizing:
 *   500 payloads × ~1 KB average payload ≈ 500 KB worst-case heap usage.
 * Tune upward if peak QPS exceeds ~500 mutations/s and write latency is low.
 */
const WRITE_QUEUE_MAX = 500;

/**
 * FIFO buffer of pending AuditLog payloads.
 *
 * Declared `const` — entries are removed with `.splice(0)` rather than
 * reassigning the reference.  This eliminates the `let` reassignment
 * anti-pattern and keeps a single stable array reference throughout the
 * process lifetime.
 */
const _auditQueue    = [];

/** True while a drain is already scheduled for this event-loop turn. */
let _drainScheduled  = false;

/**
 * Handle returned by `setImmediate(_drainAuditQueue)`.
 *
 * Stored so that `flushAuditQueue()` can call `clearImmediate()` before
 * triggering a direct drain.  Without this, the already-scheduled
 * `setImmediate` fires AFTER `flushAuditQueue` has drained the queue,
 * causing a second (empty) drain attempt — harmless today, but a
 * latent bug if the DB connection is closed between the two calls.
 */
let _drainHandle     = null;

/**
 * Push a single payload onto the write queue and schedule a drain if none
 * is already pending.
 *
 * Eviction strategy: drop-oldest-on-overflow rather than blocking the caller.
 * A warning is logged so the operations team can tune WRITE_QUEUE_MAX or
 * investigate underlying DB write-latency spikes.
 *
 * @param {object} payload  Ready-to-insert AuditLog document.
 */
function _enqueueAuditWrite(payload) {
  if (_auditQueue.length >= WRITE_QUEUE_MAX) {
    const evicted = _auditQueue.shift();
    logger.warn('[Audit] Write queue full — evicting oldest entry', {
      // Safe access: a malformed payload might lack these fields.
      evictedAction:    evicted?.action    ?? null,
      evictedRequestId: evicted?.requestId ?? null,
    });
  }
  _auditQueue.push(payload);

  if (!_drainScheduled) {
    _drainScheduled = true;
    // setImmediate: runs after the current I/O event so the response is
    // guaranteed to be flushed to the network before any DB work begins.
    // Store the handle so flushAuditQueue() can cancel it if needed.
    _drainHandle = setImmediate(_drainAuditQueue);
  }
}

/**
 * Drain the entire current buffer in one insertMany() call.
 *
 * Atomically swaps the live queue reference before the await so any payloads
 * enqueued while the DB round-trip is in-flight land in a fresh queue and are
 * picked up on the next scheduled drain — no entries are lost.
 *
 * `ordered: false` instructs MongoDB to continue inserting remaining documents
 * when one fails schema validation, preventing a single malformed payload from
 * silently discarding all subsequent entries in the same batch.
 *
 * Also used directly by flushAuditQueue() during graceful shutdown.
 */
async function _drainAuditQueue() {
  _drainScheduled = false;
  _drainHandle    = null;  // handle is consumed; clear stored reference

  if (_auditQueue.length === 0) return;

  // splice(0) atomically removes all current entries while keeping the same
  // const array reference — no `let` reassignment required.  Any payloads
  // enqueued while the await is in-flight land in the same (now-emptied)
  // array and will be picked up on the next scheduled drain.
  const batch = _auditQueue.splice(0);

  try {
    await AuditLog.insertMany(batch, { ordered: false });
  } catch (err) {
    // insertMany with ordered:false may partially succeed.  Log with enough
    // context for the on-call team to correlate failures with APM traces.
    logger.error('[Audit] Batch write failed', {
      batchSize:      batch.length,
      firstRequestId: batch[0]?.requestId,
      error:          err.message,
    });
  }
}

/**
 * Flush all pending audit payloads synchronously before process exit.
 *
 * MUST be called during graceful shutdown (before disconnectDB()) to prevent
 * audit records buffered in _auditQueue from being silently dropped when the
 * process receives SIGTERM or SIGINT.
 *
 * Integration in server.js:
 *
 *   const { flushAuditQueue } = require('./middleware/audit.middleware');
 *
 *   server.close(async () => {
 *     await flushAuditQueue();   // ← drain before closing DB connection
 *     await disconnectDB();
 *     process.exit(0);
 *   });
 *
 * Safe to call multiple times — a no-op when the queue is already empty.
 *
 * @returns {Promise<void>}
 */
async function flushAuditQueue() {
  // Cancel any pending setImmediate drain so it cannot fire after the DB
  // connection has been closed by disconnectDB().  Without this, the stale
  // callback would attempt an insertMany on a closed Mongoose connection and
  // throw an unhandled error during the graceful-shutdown window.
  if (_drainHandle !== null) {
    clearImmediate(_drainHandle);
    _drainHandle    = null;
    _drainScheduled = false;
  }

  if (_auditQueue.length === 0) {
    logger.info('[Audit] Flush: queue empty — nothing to write');
    return;
  }

  logger.info(`[Audit] Flush: writing ${_auditQueue.length} pending record(s) before shutdown…`);
  // Call drain directly — do not re-schedule via setImmediate; we need the
  // write to complete (or fail cleanly) before the DB connection closes.
  await _drainAuditQueue();
  logger.info('[Audit] Flush: complete');
}

// ─────────────────────────────────────────────────────────────────────────────
//  Public middleware
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pre-middleware: fetches the document identified by req.params.id BEFORE the
 * route handler runs and stores it on the request object under AUDIT_SNAPSHOT_KEY.
 *
 * The audit() middleware reads this snapshot after res.json() to build an
 * accurate field-level diff of exactly what changed.
 *
 * Guarantees:
 *   • Never blocks the request on DB failure — sets null and calls next().
 *   • Skips the query when req.params.id is absent (e.g. POST / routes).
 *
 * Usage:
 *   router.patch('/:id/status',
 *     authenticate,
 *     captureSnapshot(DisasterModel),   // ← stores pre-state on req
 *     audit('DISASTER_STATUS_CHANGED', 'DISASTER', 'Disaster'),
 *     ctrl.updateStatus
 *   );
 *
 * @param   {import('mongoose').Model}          Model  Mongoose model to query.
 * @returns {import('express').RequestHandler}
 */
const captureSnapshot = (Model) => async function captureDocumentSnapshot(req, _res, next) {
  if (!req.params?.id) return next();

  // Guard against non-ObjectId param values (e.g. 'me', 'latest', 'summary').
  // Without this check, Mongoose throws a CastError on every such route,
  // burning a DB round-trip and polluting error logs for expected paths.
  if (!OBJECT_ID_RE.test(req.params.id)) return next();

  try {
    req[AUDIT_SNAPSHOT_KEY] = await Model.findById(req.params.id).lean() ?? null;
  } catch {
    // Audit-layer failures must never block the main request path.
    req[AUDIT_SNAPSHOT_KEY] = null;
  }
  next();
};

/**
 * Audit middleware factory.
 *
 * Intercepts res.json() and writes an AuditLog entry AFTER the response has
 * been delivered to the client (via setImmediate), contributing zero latency
 * to the request lifecycle.
 *
 * Naming convention:
 *   action       — SCREAMING_SNAKE, noun + verb.  e.g. 'DISASTER_STATUS_CHANGED'
 *   domainModule — SCREAMING_SNAKE, domain name.  e.g. 'DISASTER'
 *
 * Default severity (overridable via the 4th argument):
 *   CRITICAL — any 4xx / 5xx response
 *   HIGH     — successful DELETE
 *   MEDIUM   — successful POST / PUT / PATCH
 *   LOW      — successful GET / HEAD / …
 *
 * @param   {string}      action            Event label.          e.g. 'DISASTER_STATUS_CHANGED'
 * @param   {string}      domainModule      Domain label.         e.g. 'DISASTER'
 * @param   {string|null} [targetModel]     Mongoose model name.  e.g. 'Disaster'
 * @param   {string|null} [severityOverride] Explicit: LOW | MEDIUM | HIGH | CRITICAL
 * @returns {import('express').RequestHandler}
 */
const audit = (action, domainModule, targetModel = null, severityOverride = null) => {
  // ── Factory-time validation ────────────────────────────────────────────
  // Validate all static arguments at route-registration time so misconfigured
  // routes throw loudly during server startup rather than failing silently
  // on the first real request with a Mongoose validation error.
  if (typeof action !== 'string' || action.trim() === '') {
    throw new TypeError(`audit(): 'action' must be a non-empty string (got ${JSON.stringify(action)})`);
  }
  if (typeof domainModule !== 'string' || domainModule.trim() === '') {
    throw new TypeError(`audit(): 'domainModule' must be a non-empty string (got ${JSON.stringify(domainModule)})`);
  }
  if (severityOverride !== null && !SEVERITY_VALUES.has(severityOverride)) {
    throw new TypeError(
      `audit(): invalid severityOverride "${severityOverride}". ` +
      `Must be one of: ${Object.values(SEVERITY).join(', ')}`
    );
  }

  return function auditMiddleware(req, res, next) {
    // ── Double-wrap guard ────────────────────────────────────────────────
    // If audit() appears twice in the same route chain (misconfiguration),
    // the second invocation finds `res` in the WeakSet and skips re-wrapping,
    // ensuring exactly one AuditLog entry is written per response.
    // A WeakSet is used instead of a Symbol property on `res` so the state
    // is fully contained within this module and `res` is not mutated.
    if (_wrappedResponses.has(res)) return next();
    _wrappedResponses.add(res);

    /*
     * Read the request ID that was already resolved and validated by
     * requestId.middleware.js (registered globally in app.js before routes).
     *
     * Fallback to randomUUID() only as a safety net for test environments
     * that invoke route handlers directly without the full middleware stack.
     * In production this fallback should never fire.
     */
    const requestId = req.requestId ?? randomUUID();

    const startTime    = Date.now();
    const originalJson = res.json.bind(res);

    // Name the wrapper function so it appears in stack traces instead of
    // an anonymous function, making debugging significantly easier.
    res.json = function auditResponseJson(body) {
      // ── 1. Deliver the response to the client immediately ─────────────
      // Return value is `res` (Express convention) — capturing and returning
      // it preserves response-chain compatibility for any code that does
      // `return res.json(data)` and inspects or further chains the result.
      const result = originalJson(body);

      const durationMs       = Date.now() - startTime;
      const resolvedSeverity = severityOverride ?? deriveSeverity(req.method, res.statusCode);

      // ── 2. Build payload and hand off to the write queue ──────────────
      // Building the payload is synchronous and cheap.  Failures here (e.g.
      // a thrown TypeError) are caught before they can reach the queue; the
      // queue's _drainAuditQueue handles all DB-level errors separately.
      setImmediate(() => {
        try {
          const payload = buildAuditPayload({
            req, res, body,
            action,
            domainModule,
            targetModel,
            severity:   resolvedSeverity,
            requestId,
            durationMs,
          });
          _enqueueAuditWrite(payload);
        } catch (err) {
          // Payload-build failures (bad argument types etc.) must never
          // propagate to the client or crash the process.
          logger.error('[Audit] Failed to build audit payload', {
            requestId,
            action,
            module: domainModule,
            error:  err.message,
          });
        }
      });

      return result;
    };

    next();
  };  // closes (req, res, next) => { … }
};    // closes audit() factory

module.exports = {
  audit,
  captureSnapshot,
  /**
   * Exported so controllers can attach a manual snapshot when captureSnapshot()
   * is not present in the middleware chain:
   *   req[AUDIT_SNAPSHOT_KEY] = existingDocument;
   */
  AUDIT_SNAPSHOT_KEY,
  /** Exported for unit testing the diff engine in isolation. */
  computeDiff,
  /** Exported for unit testing the payload builder in isolation. */
  buildAuditPayload,
  /**
   * Exported so callers providing severityOverride use typed constants instead
   * of magic strings:
   *
   *   const { SEVERITY } = require('../middleware/audit.middleware');
   *   router.delete('/:id', audit('ITEM_DELETED', 'ITEM', 'Item', SEVERITY.HIGH), ctrl.delete);
   */
  SEVERITY,
  /**
   * Drain all buffered audit payloads immediately.
   * Must be awaited during graceful shutdown before disconnectDB() is called
   * to ensure in-flight records are not silently discarded.
   */
  flushAuditQueue,
};
