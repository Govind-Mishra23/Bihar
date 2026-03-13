'use strict';
/**
 * Access Log Middleware
 * ──────────────────────────────────────────────────────────────────────────
 * Records a lightweight access-log entry for EVERY HTTP request — GETs,
 * POSTs, failed auth attempts, 404s — regardless of whether the request
 * mutates state.  This is complementary to (not a replacement for) the
 * audit.middleware.js mutation log.
 *
 * Design goals
 * ────────────
 *  • Non-blocking  — uses a bounded in-memory write queue drained via
 *    setImmediate + AccessLog.insertMany so logging never stalls the
 *    response path.
 *  • Non-crashing  — every DB/logging operation is inside a try/catch.
 *    Errors are reported to the Winston logger and silently swallowed so
 *    that a broken logging sub-system cannot take down the API.
 *  • File extends  — calls logger.http() with a structured object on every
 *    request.  Because the Winston logger already has DailyRotateFile
 *    transports wired when LOG_TO_FILE=true, file logging is automatically
 *    enabled without changing this file.
 *  • Graceful shut — flushAccessLogQueue() drains the write queue and is
 *    called from server.js during SIGTERM/SIGINT before disconnectDB().
 *
 * Tracked fields (per AccessLog schema)
 * ────────────────────────────────────────
 *  actorId     userId from req.user._id      (null for unauthenticated)
 *  actorRole   role string from req.user.role (null for unauthenticated)
 *  method      HTTP verb
 *  route       req.originalUrl   (truncated to 512 chars)
 *  statusCode  res.statusCode
 *  success     statusCode < 400
 *  durationMs  wall-clock ms from next() to res 'finish' event
 *  ipAddress   normalised client IP
 *  userAgent   User-Agent header  (truncated to 512 chars)
 *  requestId   UUID from req.requestId (set by requestId.middleware.js)
 */

const { randomUUID }  = require('crypto');
const AccessLog       = require('../models/AccessLog.model');
const logger          = require('../utils/logger');

/* ═══════════════════════════════════════════════════════════════════════════
   WRITE QUEUE — batch insertMany to reduce per-request DB round-trips
   ═══════════════════════════════════════════════════════════════════════════
   Pattern mirrors audit.middleware.js:_auditQueue so the two queues share
   identical back-pressure and graceful-shutdown semantics.
*/
/** Maximum number of access-log payloads held in memory before forced flush */
const WRITE_QUEUE_MAX  = 500;

/** FIFO queue of pending AccessLog documents */
const _accessQueue     = [];

/** True when a setImmediate drain has already been scheduled */
let   _drainScheduled  = false;

/* ── Helpers ─────────────────────────────────────────────────────────────── */

/**
 * Truncate `value` to `maxLen` characters.
 * Returns null when value is nullish so the schema default wins.
 *
 * @param {unknown} value
 * @param {number}  maxLen
 * @returns {string|null}
 */
const truncateString = (value, maxLen) => {
  if (value == null) return null;
  const s = String(value);
  return s.length <= maxLen ? s : s.slice(0, maxLen);
};

/**
 * Normalise client IP:
 *  • Strips IPv6-mapped IPv4 prefix  (`::ffff:1.2.3.4` → `1.2.3.4`)
 *  • Falls back to socket remote address when X-Forwarded-For is absent
 *
 * Trust Proxy is configured in app.js so Express resolves XFF before we
 * read req.ip.
 *
 * @param {import('express').Request} req
 * @returns {string|null}
 */
const resolveClientIp = (req) => {
  const raw = req.ip ?? req.socket?.remoteAddress ?? null;
  if (!raw) return null;
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
};

/* ── Write queue implementation ──────────────────────────────────────────── */

/**
 * Push one access-log payload onto the bounded queue.
 * If the queue is full the oldest entry is evicted (ring-buffer behaviour)
 * to keep memory bounded under extreme load.
 *
 * @param {object} payload  Plain object matching AccessLog schema
 */
const _enqueueAccessWrite = (payload) => {
  if (_accessQueue.length >= WRITE_QUEUE_MAX) {
    const evicted = _accessQueue.shift();
    // Log eviction at debug level — not an error, just a capacity signal
    logger.debug('[AccessLog] Queue capacity reached — evicted oldest entry', {
      evictedRoute:  evicted?.route  ?? null,
      evictedMethod: evicted?.method ?? null,
    });
  }

  _accessQueue.push(payload);

  if (!_drainScheduled) {
    _drainScheduled = true;
    setImmediate(_drainAccessQueue);
  }
};

/**
 * Drain the in-memory queue by writing all pending payloads to MongoDB in a
 * single insertMany call.  `ordered: false` means MongoDB continues
 * inserting on duplicate-key errors (shouldn't happen with access logs but
 * guards against unexpected edge-cases).
 *
 * This function is intentionally fire-and-forget from the request path.
 */
const _drainAccessQueue = async () => {
  _drainScheduled = false;

  if (_accessQueue.length === 0) return;

  // Drain what's currently in the queue; new entries arriving during the
  // await will be flushed on the NEXT setImmediate turn.
  const batch = _accessQueue.splice(0, _accessQueue.length);

  try {
    await AccessLog.insertMany(batch, { ordered: false });
  } catch (err) {
    // Log but never re-throw — DB errors must not surface to the request path
    logger.error('[AccessLog] insertMany failed', {
      error:      err.message,
      batchSize:  batch.length,
    });
  }
};

/* ── Core middleware ─────────────────────────────────────────────────────── */

/**
 * Express middleware that records one AccessLog document per request.
 *
 * Registration order: after requestId.middleware.js, before API routes.
 * This ensures req.requestId is already populated when the 'finish' handler
 * fires, and the finish handler is attached before any async route handler
 * can complete.
 *
 * @type {import('express').RequestHandler}
 */
const accessLog = (req, res, next) => {
  /* Capture start time BEFORE calling next() so route handler duration is
     included in the measurement. */
  const startTime = Date.now();

  /* Attach 'finish' listener before yielding to the route handler.
     'finish' fires after the last byte of the response has been flushed to
     the OS write buffer — at this point res.statusCode is final. */
  res.on('finish', () => {
    // Use a try/catch wrapper so absolutely nothing from this callback can
    // reach Express's uncaughtException handler.
    try {
      const durationMs  = Date.now() - startTime;
      const statusCode  = res.statusCode;
      const success     = statusCode < 400;

      /* Build the log payload ─────────────────────────────────────────── */
      const payload = {
        actorId:    req.user?._id   ?? null,
        actorRole:  req.user?.role  ?? null,
        method:     req.method,
        route:      truncateString(req.originalUrl, 512),
        statusCode,
        success,
        durationMs,
        ipAddress:  resolveClientIp(req),
        userAgent:  truncateString(req.headers['user-agent'], 512),
        requestId:  req.requestId   ?? randomUUID(),
      };

      /* ── 1. Non-blocking MongoDB write ────────────────────────────── */
      _enqueueAccessWrite(payload);

      /* ── 2. Winston structured log (file logging via DailyRotateFile) */
      /* Use logger.http so these lines go to the `combined` log but NOT
         the `error` log, keeping error files clean. */
      logger.http('access', {
        ...payload,
        // Omit actorId ObjectId — already logged; toString() avoids
        // accidental Mongoose object serialisation quirks in JSON output.
        actorId: payload.actorId?.toString() ?? null,
      });

    } catch (err) {
      // Last-resort catch — should never fire, but guarantees non-crashing
      logger.error('[AccessLog] Unexpected error in finish handler', {
        error: err.message,
      });
    }
  });

  next();
};

/* ── Graceful shutdown ───────────────────────────────────────────────────── */

/**
 * Flush all pending access-log records to MongoDB.
 *
 * Call this from server.js during SIGTERM/SIGINT BEFORE disconnectDB() so
 * that records buffered at shutdown time are not silently dropped.
 *
 * @returns {Promise<void>}
 */
const flushAccessLogQueue = async () => {
  _drainScheduled = false;

  if (_accessQueue.length === 0) {
    logger.info('[AccessLog] Flush: queue empty — nothing to flush');
    return;
  }

  const batch = _accessQueue.splice(0, _accessQueue.length);
  logger.info(`[AccessLog] Flush: writing ${batch.length} pending record(s) before shutdown`);

  try {
    await AccessLog.insertMany(batch, { ordered: false });
    logger.info('[AccessLog] Flush: complete');
  } catch (err) {
    logger.error('[AccessLog] Flush: insertMany failed', { error: err.message });
  }
};

/* ── Exports ─────────────────────────────────────────────────────────────── */
module.exports = {
  /**
   * Express middleware — mount globally in app.js after requestId middleware.
   * @type {import('express').RequestHandler}
   */
  accessLog,

  /**
   * Drain remaining queue entries — call during graceful shutdown in server.js
   * before disconnectDB().
   * @returns {Promise<void>}
   */
  flushAccessLogQueue,

  /* ── Exposed for unit-test inspection / extension ── */

  /**
   * Directly enqueue a payload without going through the middleware.
   * Useful for custom transports or test helpers that want to write access
   * log entries programmatically.
   *
   * @param {object} payload
   */
  enqueueAccessWrite: _enqueueAccessWrite,

  /** IPaddress resolver — exported for unit testing */
  resolveClientIp,

  /** String truncation helper — exported for unit testing */
  truncateString,
};
