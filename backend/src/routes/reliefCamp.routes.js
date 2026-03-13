'use strict';
const router          = require('express').Router();
const ctrl            = require('../controllers/reliefCamp.controller');
const validate        = require('../middleware/validate.middleware');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole }  = require('../middleware/rbac.middleware');
const { audit, captureSnapshot } = require('../middleware/audit.middleware');
const ReliefCampModel = require('../models/ReliefCamp.model');
const v               = require('../validators/reliefCamp.validator');
const { ROLES }       = require('../config/roles');

router.use(authenticate);

// Read: Field Officer and above
router.get  ('/',                   requireRole(ROLES.FIELD_OFFICER),    ctrl.list);
router.get  ('/summary/:districtId',requireRole(ROLES.DISTRICT_OFFICER), ctrl.getCapacitySummary);
// Public minimal list — any authenticated user
router.get  ('/public',                                                   ctrl.listPublic);
router.get  ('/:id',                requireRole(ROLES.FIELD_OFFICER),    ctrl.getById);

// Create: Camp Manager and above
router.post ('/',
  requireRole(ROLES.CAMP_MANAGER),
  validate(v.createCamp),
  audit('CAMP_CREATED', 'RELIEF_CAMP', 'ReliefCamp'),
  ctrl.create
);

// Update: Camp Manager and above
router.patch('/:id',
  requireRole(ROLES.CAMP_MANAGER),
  validate(v.updateCamp),
  captureSnapshot(ReliefCampModel),
  audit('CAMP_UPDATED', 'RELIEF_CAMP', 'ReliefCamp'),
  ctrl.update
);

// Occupant management
router.post ('/:id/check-in',
  requireRole(ROLES.VOLUNTEER),
  validate(v.checkInOccupant),
  captureSnapshot(ReliefCampModel),
  audit('OCCUPANT_CHECKIN', 'RELIEF_CAMP', 'ReliefCamp'),
  ctrl.checkIn
);

router.patch('/:id/occupants/:occupantId/check-out',
  requireRole(ROLES.VOLUNTEER),
  captureSnapshot(ReliefCampModel),
  audit('OCCUPANT_CHECKOUT', 'RELIEF_CAMP', 'ReliefCamp'),
  ctrl.checkOut
);

// Daily needs log
router.post ('/:id/needs',
  requireRole(ROLES.CAMP_MANAGER),
  validate(v.logNeeds),
  ctrl.logNeeds
);

module.exports = router;
