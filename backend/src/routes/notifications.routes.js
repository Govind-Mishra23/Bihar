'use strict';
/**
 * GET /api/v1/notifications/my
 *
 * Returns the calling user's in-app notifications — both direct (userId match)
 * and role-broadcasts targeted to their role.  Ordered newest-first.
 * Accessible to all authenticated users (no role minimum).
 *
 * PATCH /api/v1/notifications/my/read-all — mark all as read
 * PATCH /api/v1/notifications/my/:id/read — mark one as read
 */
const router          = require('express').Router();
const mongoose        = require('mongoose');
const { authenticate } = require('../middleware/auth.middleware');
const ApiResponse      = require('../utils/ApiResponse');
const asyncHandler     = require('../utils/asyncHandler');
const Notification     = require('../models/Notification.model');

router.use(authenticate);

/* ── GET /my ─────────────────────────────────────────────────────────── */
router.get('/my', asyncHandler(async (req, res) => {
  const { _id: userId, role } = req.user;
  const limit = Math.min(parseInt(req.query.limit ?? '20', 10), 50);

  const notifications = await Notification.find({
    channel: 'IN_APP',
    $and: [
      {
        $or: [
          { userId },
          { roleTarget: role },
          { userId: null, roleTarget: null },
        ],
      },
      {
        $or: [
          { expiresAt: { $gt: new Date() } },
          { expiresAt: { $exists: false } },
        ],
      },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(limit)
    .select('-__v')
    .lean();

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return ApiResponse.ok(res, 'Notifications fetched', notifications, { total: notifications.length, unreadCount });
}));

/* ── PATCH /my/:id/read ──────────────────────────────────────────────── */
router.patch('/my/:id/read', asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Invalid notification id' });
  }
  await Notification.updateOne(
    { _id: req.params.id, userId: req.user._id },
    { isRead: true, readAt: new Date() },
  );
  return ApiResponse.ok(res, 'Notification marked read');
}));

/* ── PATCH /my/read-all ──────────────────────────────────────────────── */
router.patch('/my/read-all', asyncHandler(async (req, res) => {
  await Notification.updateMany(
    { userId: req.user._id, isRead: false, channel: 'IN_APP' },
    { isRead: true, readAt: new Date() },
  );
  return ApiResponse.ok(res, 'All notifications marked read');
}));

module.exports = router;
