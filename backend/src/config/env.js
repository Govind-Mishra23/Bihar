'use strict';

/**
 * @file env.js
 * @description Production-grade environment variable validation using Joi.
 *
 * WHY THIS EXISTS
 * ───────────────
 * `process.env` is an untyped flat string map.  Without validation:
 *   • A missing MONGO_URI silently produces a connection string of "undefined".
 *   • BCRYPT_SALT_ROUNDS=3 is accepted, destroying password security.
 *   • RATE_LIMIT_MAX=abc coerces to NaN, making the rate limiter non-functional.
 *   • NODE_ENV typos go undetected, causing silent environment misbehavior.
 *
 * This module runs synchronously at require() time, before any other module
 * has a chance to read process.env.  It throws a descriptive error listing
 * ALL invalid/missing variables at once so a mis-deployed pod fails loudly
 * and immediately instead of leaking data or crashing mid-flight.
 *
 * PRODUCTION-SPECIFIC RULES
 * ──────────────────────────
 *   • ALLOWED_ORIGINS must be non-empty — an empty string would cause
 *     every browser-originated request to be CORS-rejected.
 *   • JWT secrets must be ≥ 64 chars — shorter secrets are brute-forceable
 *     against a leaked token issued with RS256/HS256.
 *   • BCRYPT_SALT_ROUNDS enforced ≥ 12 in production (≥ 10 in dev/test).
 */

const Joi = require('joi');

/* ─────────────────────────────────────────────────────────────────────────
   Schema
   ───────────────────────────────────────────────────────────────────────── */
const schema = Joi.object({

  /* ── Runtime ──────────────────────────────────────────────────────────── */
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'staging', 'production')
    .default('development'),

  PORT: Joi.number()
    .integer()
    .min(1024)          // ports below 1024 require root — never run as root
    .max(65535)
    .default(5000),

  API_VERSION: Joi.string()
    .pattern(/^v\d+$/)  // e.g. v1, v2
    .default('v1'),

  /* ── Database ─────────────────────────────────────────────────────────── */
  MONGO_URI: Joi.string()
    .uri({ scheme: ['mongodb', 'mongodb+srv'] })
    .required()
    .messages({ 'string.uriCustomScheme': 'MONGO_URI must be a valid MongoDB connection string' }),

  /* ── JWT ──────────────────────────────────────────────────────────────── */
  JWT_SECRET: Joi.when('NODE_ENV', {
    is:        'production',
    then:      Joi.string().min(64).required(),
    otherwise: Joi.string().min(16).required(),
  }).messages({
    'string.min': 'JWT_SECRET is too short — use ≥ 64 chars in production (≥ 16 in dev)',
  }),

  JWT_EXPIRES_IN: Joi.string().default('15m'),

  JWT_REFRESH_SECRET: Joi.when('NODE_ENV', {
    is:        'production',
    then:      Joi.string().min(64).required(),
    otherwise: Joi.string().min(16).required(),
  }),

  JWT_REFRESH_EXPIRES_IN: Joi.string().default('7d'),

  /* ── CORS ─────────────────────────────────────────────────────────────── */
  ALLOWED_ORIGINS: Joi.when('NODE_ENV', {
    is:   'production',
    then: Joi.string()
      .min(1)
      .required()
      .messages({ 'string.empty': 'ALLOWED_ORIGINS must be set in production' }),
    otherwise: Joi.string().default(''),
  }),

  /* ── Rate limiting ────────────────────────────────────────────────────── */
  RATE_LIMIT_WINDOW_MS: Joi.number()
    .integer()
    .positive()
    .default(15 * 60 * 1000),

  RATE_LIMIT_MAX: Joi.number()
    .integer()
    .min(1)
    .default(100),

  AUTH_RATE_LIMIT_MAX: Joi.number()
    .integer()
    .min(1)
    .default(10),

  /* ── Security ─────────────────────────────────────────────────────────── */
  BCRYPT_SALT_ROUNDS: Joi.when('NODE_ENV', {
    is:        'production',
    then:      Joi.number().integer().min(12).max(20).default(12),
    otherwise: Joi.number().integer().min(10).max(20).default(10),
  }).messages({
    'number.min': 'BCRYPT_SALT_ROUNDS must be ≥ 12 in production (≥ 10 in dev)',
  }),

  /* ── Logging ──────────────────────────────────────────────────────────── */
  LOG_LEVEL: Joi.string()
    .valid('error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly')
    .default('info'),

  LOG_TO_FILE: Joi.boolean().default(false),

  /* ── AI ───────────────────────────────────────────────────────────────── */
  GEMINI_API_KEY: Joi.string().optional().allow(''),

})
  /* Allow OS/CI environment variables that are not part of this schema */
  .unknown(true)
  /* Use object-level `required()` for cross-field rules (handled by Joi.when) */
  .options({ abortEarly: false });

/* ─────────────────────────────────────────────────────────────────────────
   Validate & export
   ───────────────────────────────────────────────────────────────────────── */
const { error, value: env } = schema.validate(process.env, { convert: true });

if (error) {
  const details = error.details
    .map((d) => `  • ${d.message}`)
    .join('\n');
  // Throw synchronously so the process dies before any import can read
  // an unsafe config value.
  throw new Error(
    `[Config] Environment validation failed — server will not start:\n${details}\n`
  );
}

module.exports = env;
