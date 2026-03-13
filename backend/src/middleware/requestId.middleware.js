'use strict';

/**
 * @file requestId.middleware.js
 * @description Attaches a UUID v4 request identifier to every inbound request.
 *
 * WHY THIS IS NEEDED
 * ──────────────────
 * Without a request identifier, correlating a client-reported error with a
 * specific server log entry requires matching on timestamp + endpoint + IP,
 * which is unreliable under concurrent traffic.  With a requestId:
 *
 *   • The client receives X-Request-Id in every response and can include it
 *     in bug reports or support tickets.
 *   • Every log line emitted during a request can be tagged with requestId,
 *     enabling O(1) log lookup in Loki / CloudWatch.
 *   • Distributed tracing systems (Jaeger, OTLP) can use requestId as a
 *     correlation key across service boundaries.
 *
 * SECURITY DESIGN
 * ───────────────
 * Clients may send their own X-Request-Id (useful for end-to-end tracing from
 * a frontend SDK).  The header is accepted ONLY if it passes a strict UUID v4
 * regex — preventing injection of arbitrary strings into log columns.
 * All other inputs (missing, malformed, wrong version) are replaced with a
 * fresh server-generated UUID.
 *
 * PLACEMENT
 * ─────────
 * This middleware must be registered BEFORE morgan / other logging middleware
 * so that req.requestId is available to the log formatter.
 *
 * Usage in app.js:
 *   const { requestId } = require('./middleware/requestId.middleware');
 *   app.use(requestId);
 *   app.use(morgan(...));   // req.requestId now available in morgan tokens
 */

const { randomUUID } = require('crypto');

/**
 * UUID v4 — identical regex to the one in audit.middleware.js.
 * Both modules define it locally rather than sharing a utility import to
 * avoid a circular-dependency risk between middleware files.
 */
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Response header name — kept as a constant to avoid typos across call sites. */
const REQUEST_ID_HEADER = 'X-Request-Id';

/**
 * Express middleware.
 *
 * 1. Reads X-Request-Id from the incoming request.
 * 2. Validates it as a UUID v4; falls back to a freshly generated UUID.
 * 3. Attaches the resolved value to:
 *      req.requestId  — readable by any downstream middleware / controller
 *      res header     — echoed back to the client in every response
 *
 * @type {import('express').RequestHandler}
 */
const requestId = (req, res, next) => {
  const incoming = req.headers[REQUEST_ID_HEADER.toLowerCase()];

  const id = (typeof incoming === 'string' && UUID_V4_RE.test(incoming))
    ? incoming
    : randomUUID();

  req.requestId = id;
  res.setHeader(REQUEST_ID_HEADER, id);
  next();
};

module.exports = { requestId, REQUEST_ID_HEADER };
