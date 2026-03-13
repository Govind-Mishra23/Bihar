'use strict';

/**
 * Standardised API response envelope.
 * Every controller returns this shape — clients can depend on it.
 *
 * {
 *   success: true | false,
 *   statusCode: 200,
 *   message: "...",
 *   data: { ... },          // present on success
 *   errors: [ ... ],        // present on failure
 *   meta: { page, limit, total }  // present on paginated responses
 * }
 */
class ApiResponse {
  constructor(statusCode, message, data = null, meta = null) {
    this.success    = statusCode < 400;
    this.statusCode = statusCode;
    this.message    = message;
    if (data  !== null) this.data  = data;
    if (meta  !== null) this.meta  = meta;
  }

  send(res) {
    return res.status(this.statusCode).json(this);
  }

  /* ── Factory helpers ───────────────────────────────────────────────────── */
  static ok(res, message, data, meta) {
    return new ApiResponse(200, message, data, meta).send(res);
  }
  static created(res, message, data) {
    return new ApiResponse(201, message, data).send(res);
  }
  static noContent(res) {
    return res.status(204).end();
  }
}

module.exports = ApiResponse;
