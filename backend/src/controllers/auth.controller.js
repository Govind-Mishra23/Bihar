'use strict';
const AuthService       = require('../services/auth.service');
const ApiResponse       = require('../utils/ApiResponse');
const asyncHandler      = require('../utils/asyncHandler');
const { cookieOptions } = require('../utils/tokenUtils');

/* Refresh token cookie TTL in ms */
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const AuthController = {

  register: asyncHandler(async (req, res) => {
    const user = await AuthService.register(req.body);
    return ApiResponse.created(res, 'Registration successful', user);
  }),

  login: asyncHandler(async (req, res) => {
    const { accessToken, refreshToken, user } = await AuthService.login(req.body);

    res.cookie('refreshToken', refreshToken, cookieOptions(REFRESH_TTL_MS));
    return ApiResponse.ok(res, 'Login successful', { accessToken, user });
  }),

  refreshToken: asyncHandler(async (req, res) => {
    const token = req.body.refreshToken || req.cookies?.refreshToken;
    const { accessToken, refreshToken } = await AuthService.refreshTokens(token);

    res.cookie('refreshToken', refreshToken, cookieOptions(REFRESH_TTL_MS));
    return ApiResponse.ok(res, 'Tokens refreshed', { accessToken });
  }),

  logout: asyncHandler(async (req, res) => {
    await AuthService.logout(req.user._id);
    res.clearCookie('refreshToken');
    return ApiResponse.ok(res, 'Logged out successfully');
  }),

  getMe: asyncHandler(async (req, res) => {
    return ApiResponse.ok(res, 'Profile fetched', req.user);
  }),

  changePassword: asyncHandler(async (req, res) => {
    await AuthService.changePassword(req.user._id, req.body);
    return ApiResponse.ok(res, 'Password changed successfully');
  }),

  forgotPassword: asyncHandler(async (req, res) => {
    const rawToken = await AuthService.forgotPassword(req.body.email);
    // TODO: send email with rawToken — always return 200 to avoid enumeration
    return ApiResponse.ok(res, 'If your email is registered you will receive a reset link');
  }),

  resetPassword: asyncHandler(async (req, res) => {
    await AuthService.resetPassword(req.body);
    return ApiResponse.ok(res, 'Password reset successfully. Please log in.');
  }),
};

module.exports = AuthController;
