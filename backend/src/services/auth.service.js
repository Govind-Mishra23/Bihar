'use strict';
const crypto             = require('crypto');
const User               = require('../models/User.model');
const ApiError           = require('../utils/ApiError');
const { signAccessToken, signRefreshToken, verifyRefreshToken } = require('../utils/tokenUtils');

/**
 * AuthService — pure business logic, no HTTP awareness.
 * Controllers call these methods; they receive/return plain objects.
 */
const AuthService = {

  /* ── Register ────────────────────────────────────────────────────────── */
  async register(data) {
    const existing = await User.findOne({ email: data.email });
    if (existing) throw ApiError.conflict('Email already registered');

    const user = await User.create(data);
    return user.toPublicJSON();
  },

  /* ── Login ───────────────────────────────────────────────────────────── */
  async login({ email, password }) {
    const user = await User.findOne({ email }).select('+password +refreshToken').lean({ virtuals: false });
    if (!user)              throw ApiError.unauthorized('Invalid credentials');
    if (!user.isActive)     throw ApiError.forbidden('Account deactivated');

    // Use model instance for comparePassword
    const userDoc = await User.findById(user._id).select('+password');
    const match   = await userDoc.comparePassword(password);
    if (!match) throw ApiError.unauthorized('Invalid credentials');

    const payload = {
      id:         user._id.toString(),
      role:       user.role,
      districtId: user.districtId?.toString(),
      blockId:    user.blockId?.toString(),
    };

    const accessToken  = signAccessToken(payload);
    const refreshToken = signRefreshToken({ id: user._id.toString() });

    // Persist hashed refresh token
    await User.findByIdAndUpdate(user._id, {
      refreshToken,
      lastLoginAt: new Date(),
    });

    const publicUser = { ...user };
    delete publicUser.password;
    delete publicUser.refreshToken;

    return { accessToken, refreshToken, user: publicUser };
  },

  /* ── Refresh Tokens ──────────────────────────────────────────────────── */
  async refreshTokens(token) {
    const decoded = verifyRefreshToken(token);
    const user    = await User.findById(decoded.id).select('+refreshToken');

    if (!user || user.refreshToken !== token) {
      throw ApiError.unauthorized('Refresh token is invalid or reused');
    }

    const payload = {
      id:         user._id.toString(),
      role:       user.role,
      districtId: user.districtId?.toString(),
      blockId:    user.blockId?.toString(),
    };

    const newAccessToken  = signAccessToken(payload);
    const newRefreshToken = signRefreshToken({ id: user._id.toString() });

    user.refreshToken = newRefreshToken;
    await user.save();

    return { accessToken: newAccessToken, refreshToken: newRefreshToken };
  },

  /* ── Logout ──────────────────────────────────────────────────────────── */
  async logout(userId) {
    await User.findByIdAndUpdate(userId, { refreshToken: null });
  },

  /* ── Change password ─────────────────────────────────────────────────── */
  async changePassword(userId, { currentPassword, newPassword }) {
    const user = await User.findById(userId).select('+password');
    if (!user) throw ApiError.notFound('User not found');

    const match = await user.comparePassword(currentPassword);
    if (!match) throw ApiError.unauthorized('Current password is incorrect');

    user.password     = newPassword;
    user.refreshToken = null;   // invalidate all sessions
    await user.save();
  },

  /* ── Forgot password (generates reset token) ────────────────────────── */
  async forgotPassword(email) {
    const user = await User.findOne({ email });
    // Never reveal whether email exists — always succeed silently
    if (!user) return null;

    const rawToken   = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');

    user.passwordResetToken   = hashedToken;
    user.passwordResetExpires = new Date(Date.now() + 15 * 60 * 1000);  // 15 min
    await user.save({ validateBeforeSave: false });

    return rawToken;   // caller sends this to user's email
  },

  /* ── Reset password ──────────────────────────────────────────────────── */
  async resetPassword({ token, newPassword }) {
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

    const user = await User.findOne({
      passwordResetToken:   hashedToken,
      passwordResetExpires: { $gt: Date.now() },
    }).select('+password');

    if (!user) throw ApiError.badRequest('Reset token is invalid or has expired');

    user.password             = newPassword;
    user.passwordResetToken   = undefined;
    user.passwordResetExpires = undefined;
    user.refreshToken         = null;
    await user.save();
  },
};

module.exports = AuthService;
