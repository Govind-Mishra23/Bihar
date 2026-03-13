'use strict';
/**
 * Analytics Routes — /api/v1/analytics
 *
 *   POST /simulate    — run a what-if disaster impact simulation
 *   POST /optimize    — compute resource redistribution suggestions
 *   GET  /governance  — governance performance KPI dashboard
 *
 * All endpoints require authentication + DISTRICT_OFFICER level.
 */

const router = require('express').Router();
const ctrl   = require('../controllers/analytics.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole }  = require('../middleware/rbac.middleware');
const { ROLES }        = require('../config/roles');

router.use(authenticate);

router.post('/simulate',   requireRole(ROLES.DISTRICT_OFFICER), ctrl.simulate);
router.post('/optimize',   requireRole(ROLES.DISTRICT_OFFICER), ctrl.optimize);
router.get ('/governance', requireRole(ROLES.DISTRICT_OFFICER), ctrl.governance);

module.exports = router;
