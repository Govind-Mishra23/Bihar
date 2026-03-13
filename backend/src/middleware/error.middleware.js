'use strict';
const mongoose         = require('mongoose');
const { StatusCodes }  = require('http-status-codes');
const ApiError         = require('../utils/ApiError');
const logger           = require('../utils/logger');
const config           = require('../config');

/* ── Normalise known library errors into ApiError ───────────────────────── */
const normaliseError = (err) => {
  // Malformed JSON body — express.json() passes a SyntaxError to next().
  // Without this guard the error falls through to the 500 handler because
  // SyntaxError has no statusCode property.
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return ApiError.badRequest('Malformed JSON body');
  }

  // Mongoose cast error (invalid ObjectId)
  if (err instanceof mongoose.Error.CastError) {
    return ApiError.badRequest(`Invalid value for field: ${err.path}`);
  }

  // Mongoose validation error
  if (err instanceof mongoose.Error.ValidationError) {
    const errors = Object.values(err.errors).map((e) => ({
      field:   e.path,
      message: e.message,
    }));
    return ApiError.badRequest('Validation failed', errors);
  }

  // MongoDB duplicate key
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue ?? {})[0] || 'field';
    return ApiError.conflict(`Duplicate value for ${field}`);
  }

  // JWT errors are already converted to ApiError upstream but just in case
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return ApiError.unauthorized('Invalid or expired token');
  }

  return err;
};

/* ── 404 handler ─────────────────────────────────────────────────────────── */
const notFoundHandler = (req, _res, next) => {
  next(ApiError.notFound(`Route ${req.originalUrl} not found`));
};

/* ── Global error handler ────────────────────────────────────────────────── */
// eslint-disable-next-line no-unused-vars
const globalErrorHandler = (err, req, res, _next) => {
  const error = normaliseError(err);

  const statusCode = error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
  const isOperational = error.isOperational === true;

  // Log non-operational (programmer) errors with full stack
  if (!isOperational) {
    logger.error(`[Unhandled Error] ${error.message}`, {
      requestId: req.requestId,   // set by requestId.middleware
      stack:     error.stack,
      method:    req.method,
      url:       req.originalUrl,
      ip:        req.ip,
      userId:    req.user?._id,
    });
  } else {
    logger.warn(`[Operational Error] ${statusCode} — ${error.message}`, {
      requestId: req.requestId,
      url:       req.originalUrl,
      userId:    req.user?._id,
    });
  }

  const response = {
    success:    false,
    statusCode,
    message:    error.message || 'Internal server error',
    /*
     * requestId: echoed in every error response for log correlation.
     * Clients should include this value in bug reports so the specific
     * server log entry can be found in O(1) via a log query.
     */
    requestId:  req.requestId ?? null,
  };

  if (error.errors?.length) response.errors = error.errors;

  // Only expose stack trace in development
  if (config.env === 'development' && !isOperational) {
    response.stack = error.stack;
  }

  return res.status(statusCode).json(response);
};

module.exports = { notFoundHandler, globalErrorHandler };
