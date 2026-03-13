'use strict';
const User             = require('../models/User.model');
const { verifyAccessToken } = require('../utils/tokenUtils');
const ApiError         = require('../utils/ApiError');
const asyncHandler     = require('../utils/asyncHandler');

/**
 * Extracts and verifies the Bearer token.
 * Attaches `req.user` (lean user document) on success.
 */
const authenticate = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    throw ApiError.unauthorized('Authorization header missing or malformed');
  }

  const token = authHeader.split(' ')[1];
  const decoded = verifyAccessToken(token);   // throws ApiError on failure

  const user = await User.findById(decoded.id).select('+isActive').lean();

  if (!user)           throw ApiError.unauthorized('User no longer exists');
  if (!user.isActive)  throw ApiError.forbidden('Account is deactivated');

  req.user = user;
  next();
});

/**
 * Optional authentication — populates req.user if token is present,
 * but does NOT reject unauthenticated requests.
 */
const optionalAuth = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return next();

  try {
    const token   = authHeader.split(' ')[1];
    const decoded = verifyAccessToken(token);
    const user    = await User.findById(decoded.id).lean();
    if (user?.isActive) req.user = user;
  } catch {
    // silently ignore invalid tokens in optional mode
  }
  next();
});

module.exports = { authenticate, optionalAuth };
