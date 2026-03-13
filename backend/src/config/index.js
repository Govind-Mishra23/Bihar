'use strict';

/*
 * Load .env before anything else so every module that imports config can
 * read fully-resolved environment values on first require().
 */
require('dotenv').config();

/**
 * Validated, typed environment variables.
 *
 * env.js runs Joi validation synchronously and throws a descriptive multi-
 * line error listing EVERY invalid variable before a single other line of
 * application code executes.  This replaces the former forEach guard which
 * only checked three keys, accepted BCRYPT_SALT_ROUNDS=1, and swallowed
 * type errors (e.g. non-numeric PORT became NaN).
 */
const env = require('./env');

/**
 * Central configuration object — the single source of truth for all runtime
 * settings.  Application modules MUST import from here, never from
 * process.env directly, to ensure every value has been validated.
 */
const config = {
  env:        env.NODE_ENV,
  port:       env.PORT,
  apiVersion: env.API_VERSION,

  db: {
    uri: env.MONGO_URI,
    options: {
      maxPoolSize:              10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS:          45000,
    },
  },

  jwt: {
    secret:           env.JWT_SECRET,
    expiresIn:        env.JWT_EXPIRES_IN,
    refreshSecret:    env.JWT_REFRESH_SECRET,
    refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN,
  },

  gemini: {
    apiKey: env.GEMINI_API_KEY || null,
  },

  cors: {
    /*
     * Parse the comma-separated ALLOWED_ORIGINS string into an array.
     * env.js guarantees this is non-empty in production, so the filter
     * here is only a safety net for the development default empty string.
     */
    allowedOrigins: env.ALLOWED_ORIGINS
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  },

  rateLimit: {
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max:      env.RATE_LIMIT_MAX,
    authMax:  env.AUTH_RATE_LIMIT_MAX,
  },

  security: {
    /*
     * env.js enforces ≥ 12 in production, ≥ 10 in dev/test.
     * The former parseInt fallback could be set to 3 via env var.
     */
    bcryptSaltRounds: env.BCRYPT_SALT_ROUNDS,
  },

  logging: {
    level:  env.LOG_LEVEL,
    toFile: env.LOG_TO_FILE,
  },
};

module.exports = config;
