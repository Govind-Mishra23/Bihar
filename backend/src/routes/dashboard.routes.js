'use strict';
/**
 * Dashboard Routes
 *
 * Mount point: /api/v1/dashboard  (registered in routes/index.js)
 *
 * Endpoints
 * ─────────
 *   GET /district   — full district officer dashboard
 *                     DISTRICT_OFFICER uses their own district (from JWT)
 *                     STATE_ADMIN passes ?district=<name>
 */

const express           = require('express');
const { authenticate }  = require('../middleware/auth.middleware');
const { requireRole }   = require('../middleware/rbac.middleware');
const { ROLES }         = require('../config/roles');
const ctrl              = require('../controllers/dashboard.controller');

const router = express.Router();

/*
 * All dashboard routes require a valid JWT.
 * requireRole enforces minimum role level: DISTRICT_OFFICER(5).
 * STATE_ADMIN(6) inherits access because requireRole uses >= comparison.
 */
router.use(authenticate);

router.get('/district', requireRole(ROLES.DISTRICT_OFFICER), ctrl.districtView);

module.exports = router;
