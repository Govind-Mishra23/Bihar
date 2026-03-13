'use strict';
const jwt    = require('jsonwebtoken');
const config = require('../config');
const ApiError = require('./ApiError');

/**
 * Signs an ACCESS token.
 * @param {object} payload  — { id, role, districtId, blockId }
 */
const signAccessToken = (payload) =>
  jwt.sign(payload, config.jwt.secret, { expiresIn: config.jwt.expiresIn });

/**
 * Signs a REFRESH token.
 * @param {object} payload  — { id }
 */
const signRefreshToken = (payload) =>
  jwt.sign(payload, config.jwt.refreshSecret, {
    expiresIn: config.jwt.refreshExpiresIn,
  });

/**
 * Verifies an ACCESS token. Throws ApiError.unauthorized on failure.
 */
const verifyAccessToken = (token) => {
  try {
    return jwt.verify(token, config.jwt.secret);
  } catch (err) {
    const msg = err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token';
    throw ApiError.unauthorized(msg);
  }
};

/**
 * Verifies a REFRESH token. Throws ApiError.unauthorized on failure.
 */
const verifyRefreshToken = (token) => {
  try {
    return jwt.verify(token, config.jwt.refreshSecret);
  } catch {
    throw ApiError.unauthorized('Invalid or expired refresh token');
  }
};

/**
 * Extracts cookie-safe token options.
 */
const cookieOptions = (maxAgeMs) => ({
  httpOnly: true,
  secure:   process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  maxAge:   maxAgeMs,
});

module.exports = {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  cookieOptions,
};
