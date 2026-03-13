'use strict';
const router        = require('express').Router();
const ctrl          = require('../controllers/disaster.controller');
const validate      = require('../middleware/validate.middleware');
const { authenticate } = require('../middleware/auth.middleware');
const { requireRole, requireJurisdiction } = require('../middleware/rbac.middleware');
const { attachScopeFilter } = require('../middleware/scopeFilter.middleware');
const { reportLimiter } = require('../middleware/rateLimiter.middleware');
const { audit, captureSnapshot } = require('../middleware/audit.middleware');
const DisasterModel = require('../models/Disaster.model');
const v             = require('../validators/disaster.validator');
const { ROLES }     = require('../config/roles');

// ── Authenticated read routes ──────────────────────────────────────────────────
//
// authenticate  — verifies JWT, attaches req.user
// attachScopeFilter — derives req[SCOPE_CONTEXT_KEY] from req.user.role + districtId/blockId
//                     Throws 403 if role requires a geo field that is absent from user record.
//
// Result: DisasterService.list() and getSummary() receive a frozen scopeContext
// that is merged with any client-supplied query filters via MongoDB $and.
// A client sending ?districtId=<attacker> will get 0 results, not leaked data.
//
router.get  ('/',        authenticate, attachScopeFilter, validate(v.listDisasters, 'query'), ctrl.list);
router.get  ('/nearby',  ctrl.getNearby);
router.get  ('/summary', authenticate, attachScopeFilter, ctrl.getSummary);
router.get  ('/:id',     ctrl.getById);

// ── Citizen report (any authenticated user) ──────────────────────────────────
router.post ('/',
  authenticate,
  reportLimiter,
  validate(v.createDisaster),
  audit('DISASTER_REPORTED', 'DISASTER', 'Disaster'),
  ctrl.create
);

// ── Field officer update ──────────────────────────────────────────────────────
router.post ('/:id/field-update',
  authenticate,
  requireRole(ROLES.FIELD_OFFICER),
  validate(v.addFieldUpdate),
  captureSnapshot(DisasterModel),
  audit('FIELD_UPDATE_ADDED', 'DISASTER', 'Disaster'),
  ctrl.addFieldUpdate
);

// ── Status change (Block Officer and above) ───────────────────────────────────
//
//  Full middleware chain for this route demonstrates the audit diff pattern:
//
//  captureSnapshot(DisasterModel)
//    → findById(req.params.id).lean()          stores snapshot via req[AUDIT_SNAPSHOT_KEY]
//
//  audit('DISASTER_STATUS_CHANGED', …)
//    → wraps res.json()                        fires setImmediate after response is sent
//    → computeDiff(req[AUDIT_SNAPSHOT_KEY], body.data)
//    → AuditLog.create({ before: { status:'DRAFT' }, after: { status:'ACTIVE' } })
//
router.patch('/:id/status',
  authenticate,
  requireRole(ROLES.BLOCK_OFFICER),
  validate(v.updateStatus),
  captureSnapshot(DisasterModel),
  audit('DISASTER_STATUS_CHANGED', 'DISASTER', 'Disaster'),
  ctrl.updateStatus
);

module.exports = router;
