'use strict';
const rateLimit = require('express-rate-limit');
const config    = require('../config');

/* ── In development, bypass all rate limiting so local testing is not throttled ── */
const isDev = config.env === 'development';
const passThrough = (_req, _res, next) => next();

/* ── Standard API rate limiter (100 req / 15 min per IP in production) ─────── */
const apiLimiter = isDev ? passThrough : rateLimit({
  windowMs: config.rateLimit.windowMs,
  max:      config.rateLimit.max,
  standardHeaders: true,      // Return rate limit info in RateLimit-* headers
  legacyHeaders:   false,
  message: {
    success:    false,
    statusCode: 429,
    message:    'Too many requests from this IP. Please try again later.',
  },
});

/* ── Strict auth limiter (10 req / 15 min per IP in production) ────────────── */
const authLimiter = isDev ? passThrough : rateLimit({
  windowMs: config.rateLimit.windowMs,
  max:      config.rateLimit.authMax,
  standardHeaders: true,
  legacyHeaders:   false,
  skipSuccessfulRequests: true,   // only count failed attempts
  message: {
    success:    false,
    statusCode: 429,
    message:    'Too many authentication attempts. Please try again in 15 minutes.',
  },
});

/* ── Report submission limiter (5 reports / 10 min per IP) ──────────────── */
const reportLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max:      5,
  standardHeaders: true,
  legacyHeaders:   false,
  message: {
    success:    false,
    statusCode: 429,
    message:    'Report submission limit reached. Please wait before submitting again.',
  },
});

module.exports = { apiLimiter, authLimiter, reportLimiter };
