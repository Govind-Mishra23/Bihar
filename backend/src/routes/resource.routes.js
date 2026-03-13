'use strict';
const router        = require('express').Router();
const ctrl          = require('../controllers/resource.controller');
const validate      = require('../middleware/validate.middleware');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole, requireJurisdiction } = require('../middleware/rbac.middleware');
const { audit, captureSnapshot } = require('../middleware/audit.middleware');
const ResourceModel = require('../models/Resource.model');
const v             = require('../validators/resource.validator');
const { ROLES }     = require('../config/roles');

router.use(authenticate);

router.get  ('/',
  requireRole(ROLES.FIELD_OFFICER),
  ctrl.list
);

router.get  ('/summary/:districtId',
  requireRole(ROLES.DISTRICT_OFFICER),
  ctrl.getInventorySummary
);

router.get  ('/:id',
  requireRole(ROLES.FIELD_OFFICER),
  ctrl.getById
);

router.post ('/',
  requireRole(ROLES.BLOCK_OFFICER),
  validate(v.createResource),
  audit('RESOURCE_CREATED', 'RESOURCE', 'Resource'),
  ctrl.create
);

router.patch('/:id',
  requireRole(ROLES.BLOCK_OFFICER),
  validate(v.updateResource),
  captureSnapshot(ResourceModel),
  audit('RESOURCE_UPDATED', 'RESOURCE', 'Resource'),
  ctrl.update
);

router.post ('/:id/allocate',
  requireRole(ROLES.BLOCK_OFFICER),
  validate(v.allocateResource),
  captureSnapshot(ResourceModel),
  audit('RESOURCE_ALLOCATED', 'RESOURCE', 'Resource'),
  ctrl.allocate
);

router.post ('/:id/deallocate',
  requireRole(ROLES.BLOCK_OFFICER),
  validate(v.deallocateResource),
  captureSnapshot(ResourceModel),
  audit('RESOURCE_RETURNED', 'RESOURCE', 'Resource'),
  ctrl.deallocate
);

/**
 * POST /:id/transfer
 *
 * Minimum role: DISTRICT_OFFICER — transfers cross district boundaries and
 * require district-level authority.  STATE_ADMIN can transfer between any pair.
 *
 * The route does NOT use captureSnapshot / audit middleware because the
 * transfer touches TWO resource documents.  ResourceService.transfer() writes
 * a single compound AuditLog entry covering both sides of the operation.
 */
router.post ('/:id/transfer',
  requireRole(ROLES.DISTRICT_OFFICER),
  validate(v.transferResource),
  ctrl.transfer
);

module.exports = router;
