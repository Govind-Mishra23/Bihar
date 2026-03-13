'use strict';
const router   = require('express').Router();
const ctrl     = require('../controllers/riskScore.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole }  = require('../middleware/rbac.middleware');
const { ROLES }        = require('../config/roles');

router.use(authenticate);

router.get('/top',                         requireRole(ROLES.DISTRICT_OFFICER), ctrl.getTopRiskAreas);
router.get('/block/:blockId',              requireRole(ROLES.BLOCK_OFFICER),    ctrl.getForBlock);
router.get('/district/:districtId',        requireRole(ROLES.DISTRICT_OFFICER), ctrl.getForDistrict);
router.post('/compute/block/:blockId',     requireRole(ROLES.STATE_ADMIN),      ctrl.triggerCompute);

module.exports = router;
