'use strict';
const { StatusCodes } = require('http-status-codes');

/**
 * Operational error that flows through Express error handlers.
 * Distinguishes between programmer errors and known operational errors.
 */
class ApiError extends Error {
  /**
   * @param {number}  statusCode  HTTP status code
   * @param {string}  message     Human-readable error message
   * @param {Array}   errors      Field-level validation errors (optional)
   * @param {string}  stack       Custom stack trace (optional)
   */
  constructor(
    statusCode = StatusCodes.INTERNAL_SERVER_ERROR,
    message    = 'Something went wrong',
    errors     = [],
    stack      = ''
  ) {
    super(message);
    this.statusCode  = statusCode;
    this.errors      = errors;
    this.isOperational = true;      // mark as known, expected error

    if (stack) {
      this.stack = stack;
    } else {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  /* ── Factory helpers ───────────────────────────────────────────────────── */
  static badRequest(msg, errors = []) {
    return new ApiError(StatusCodes.BAD_REQUEST, msg, errors);
  }
  static unauthorized(msg = 'Unauthorized') {
    return new ApiError(StatusCodes.UNAUTHORIZED, msg);
  }
  static forbidden(msg = 'Forbidden') {
    return new ApiError(StatusCodes.FORBIDDEN, msg);
  }
  static notFound(msg = 'Resource not found') {
    return new ApiError(StatusCodes.NOT_FOUND, msg);
  }
  static conflict(msg) {
    return new ApiError(StatusCodes.CONFLICT, msg);
  }
  static tooManyRequests(msg = 'Too many requests') {
    return new ApiError(StatusCodes.TOO_MANY_REQUESTS, msg);
  }
  static internal(msg = 'Internal server error') {
    return new ApiError(StatusCodes.INTERNAL_SERVER_ERROR, msg);
  }
}

module.exports = ApiError;
