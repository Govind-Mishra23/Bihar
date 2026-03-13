'use strict';
/**
 * GET /api/v1/safety-guidance
 *
 * Returns bilingual safety instructions for a given disaster type + severity.
 * Accessible to ALL authenticated users (any role) — no role minimum.
 *
 * Query params:
 *   type       — disaster type (default: FLOOD)
 *   severity   — LOW | MEDIUM | HIGH | CRITICAL (default: MEDIUM)
 *   location   — optional location context string (≤ 200 chars)
 */
const router  = require('express').Router();
const { authenticate } = require('../middleware/auth.middleware');
const asyncHandler     = require('../utils/asyncHandler');
const ApiResponse      = require('../utils/ApiResponse');
const safetyGuidanceSvc = require('../services/safetyGuidance.service');

router.use(authenticate);

router.get('/', asyncHandler(async (req, res) => {
  const type     = (req.query.type     ?? 'FLOOD').toString().toUpperCase().trim();
  const severity = (req.query.severity ?? 'MEDIUM').toString().toUpperCase().trim();
  const location = (req.query.location ?? '').toString().slice(0, 200);

  const guidance = await safetyGuidanceSvc.generateSafetyGuidance(type, severity, location);

  return ApiResponse.ok(res, 'Safety guidance generated', guidance);
}));

module.exports = router;
