'use strict';
const ApiError = require('./ApiError');

/**
 * Wraps async route handlers so unhandled promise rejections are forwarded
 * to Express's next(err) — eliminating try/catch boilerplate in controllers.
 *
 * OPTIONAL TIMEOUT
 * ────────────────
 * Pass a `timeoutMs` value to bound the handler's execution time.  If the
 * handler has not sent a response within the window, a 500 ApiError is
 * forwarded to the error handler and the client receives an error response.
 *
 * The timeout is implemented with a lightweight setTimeout; it only fires
 * if res.headersSent is still false when the deadline is reached, so well-
 * behaved handlers that send a response before the deadline are unaffected.
 *
 * For global request timeouts (TCP-level), use server.setTimeout() in
 * server.js.  This per-handler timeout is for handlers with known worst-case
 * latency bounds (e.g. AI classification endpoints).
 *
 * Usage:
 *   // No timeout (default behaviour)
 *   router.get('/route', asyncHandler(async (req, res) => { ... }));
 *
 *   // With 10-second timeout
 *   router.get('/ai/classify', asyncHandler(classifyHandler, 10_000));
 *
 * @param {Function}      fn          Async route handler.
 * @param {number|null}   [timeoutMs] Optional deadline in milliseconds.
 * @returns {import('express').RequestHandler}
 */
const asyncHandler = (fn, timeoutMs = null) => (req, res, next) => {
  if (!timeoutMs) {
    // Hot path: no overhead when no timeout is configured.
    return Promise.resolve(fn(req, res, next)).catch(next);
  }

  const timer = setTimeout(() => {
    if (!res.headersSent) {
      next(ApiError.internal(
        `Handler timed out after ${timeoutMs}ms — request: ${req.method} ${req.originalUrl}`
      ));
    }
  }, timeoutMs);

  return Promise.resolve(fn(req, res, next))
    .then(() => clearTimeout(timer))
    .catch((err) => {
      clearTimeout(timer);
      next(err);
    });
};

module.exports = asyncHandler;
