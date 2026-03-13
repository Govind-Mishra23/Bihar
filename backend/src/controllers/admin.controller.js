'use strict';
const User         = require('../models/User.model');
const AuditService = require('../services/audit.service');
const ApiResponse  = require('../utils/ApiResponse');
const ApiError     = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { ROLES }    = require('../config/roles');

const AdminController = {

  /* ── User Management ─────────────────────────────────────────────────── */
  listUsers: asyncHandler(async (req, res) => {
    const { role, districtId, blockId, page = 1, limit = 20 } = req.query;
    const filter = {};
    if (role)       filter.role       = role;
    if (districtId) filter.districtId = districtId;
    if (blockId)    filter.blockId    = blockId;

    const skip = (Number(page) - 1) * Number(limit);
    const [users, total] = await Promise.all([
      User.find(filter).skip(skip).limit(Number(limit)).lean(),
      User.countDocuments(filter),
    ]);
    return ApiResponse.ok(res, 'Users fetched', users, {
      page: Number(page), limit: Number(limit), total,
      totalPages: Math.ceil(total / Number(limit)),
    });
  }),

  getUserById: asyncHandler(async (req, res) => {
    const user = await User.findById(req.params.id).lean();
    if (!user) throw ApiError.notFound('User not found');
    return ApiResponse.ok(res, 'User fetched', user);
  }),

  /** Promote or demote a user's role */
  updateUserRole: asyncHandler(async (req, res) => {
    const { role, districtId, blockId } = req.body;

    if (role === ROLES.STATE_ADMIN) {
      throw ApiError.forbidden('STATE_ADMIN role cannot be assigned via API');
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { role, districtId, blockId },
      { new: true, runValidators: true }
    );
    if (!user) throw ApiError.notFound('User not found');
    return ApiResponse.ok(res, 'User role updated', user.toPublicJSON());
  }),

  toggleUserStatus: asyncHandler(async (req, res) => {
    const user = await User.findById(req.params.id);
    if (!user) throw ApiError.notFound('User not found');

    user.isActive = !user.isActive;
    await user.save();
    return ApiResponse.ok(res, `User ${user.isActive ? 'activated' : 'deactivated'}`, {
      id: user._id, isActive: user.isActive,
    });
  }),

  /* ── Audit Logs ──────────────────────────────────────────────────────── */
  getAuditLogs: asyncHandler(async (req, res) => {
    const { data, meta } = await AuditService.list(req.query);
    return ApiResponse.ok(res, 'Audit logs fetched', data, meta);
  }),

  /* ── System Health ───────────────────────────────────────────────────── */
  getSystemHealth: asyncHandler(async (_req, res) => {
    const mongoose = require('mongoose');
    return ApiResponse.ok(res, 'System health', {
      status:   'OK',
      dbState:  mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      uptime:   process.uptime(),
      memoryMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
      nodeVersion: process.version,
    });
  }),
};

module.exports = AdminController;
