'use strict';
const router        = require('express').Router();
const ctrl          = require('../controllers/admin.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole }  = require('../middleware/rbac.middleware');
const { audit, captureSnapshot } = require('../middleware/audit.middleware');
const UserModel     = require('../models/User.model');
const { ROLES }     = require('../config/roles');

router.use(authenticate);
router.use(requireRole(ROLES.DISTRICT_OFFICER));  // minimum gate for all admin routes

// System health (STATE_ADMIN only)
router.get ('/health',            requireRole(ROLES.STATE_ADMIN), ctrl.getSystemHealth);

// Audit logs
router.get ('/audit-logs',        requireRole(ROLES.STATE_ADMIN), ctrl.getAuditLogs);

// User management (STATE_ADMIN only — governs officer assignment)
router.get ('/users',             requireRole(ROLES.STATE_ADMIN), ctrl.listUsers);
router.get ('/users/:id',         requireRole(ROLES.STATE_ADMIN), ctrl.getUserById);
router.patch('/users/:id/role',
  requireRole(ROLES.STATE_ADMIN),
  captureSnapshot(UserModel),
  audit('USER_ROLE_UPDATED', 'ADMIN', 'User', 'HIGH'),
  ctrl.updateUserRole
);
router.patch('/users/:id/toggle-status',
  requireRole(ROLES.STATE_ADMIN),
  captureSnapshot(UserModel),
  audit('USER_STATUS_TOGGLED', 'ADMIN', 'User', 'HIGH'),
  ctrl.toggleUserStatus
);

module.exports = router;
