'use strict';
/**
 * /api/v1/info/* — Public informational endpoints (any authenticated user)
 */
const router       = require('express').Router();
const { authenticate }  = require('../middleware/auth.middleware');
const ApiResponse       = require('../utils/ApiResponse');
const asyncHandler      = require('../utils/asyncHandler');
const Report            = require('../models/Report.model');

/**
 * These are official Government of India / Bihar government helpline numbers.
 * They are published publicly on https://sdma.bih.nic.in and other official
 * sources. Numbers are updated here as the single backend source of truth.
 */
const EMERGENCY_CONTACTS = Object.freeze([
  { label: 'Police',            number: '100',          icon: '🚔', category: 'national' },
  { label: 'Fire Brigade',      number: '101',          icon: '🚒', category: 'national' },
  { label: 'Ambulance',         number: '108',          icon: '🚑', category: 'national' },
  { label: 'Disaster Helpline', number: '1070',         icon: '📞', category: 'national' },
  { label: 'Bihar SDRF',        number: '0612-2294204', icon: '⛑️', category: 'state'    },
  { label: 'Women Helpline',    number: '181',          icon: '🆘', category: 'national' },
  { label: 'Child Helpline',    number: '1098',         icon: '👶', category: 'national' },
]);

router.use(authenticate);

router.get('/emergency-contacts', (_req, res) => {
  return ApiResponse.ok(res, 'Emergency contacts', EMERGENCY_CONTACTS);
});

/**
 * GET /api/v1/info/area-activity?district=Supaul
 *
 * Returns real-time report count & surge level for the given district
 * over the last 24 hours vs the previous 24 hours.
 * Accessible to all authenticated users — exposes only aggregate counts
 * (no individual report content).
 */
router.get('/area-activity', asyncHandler(async (req, res) => {
  const district = (req.query.district ?? '').toString().trim();
  if (!district) {
    return ApiResponse.ok(res, 'Area activity', { count24h: 0, surgeLevel: 'NONE', district: null });
  }

  const now     = new Date();
  const h24ago  = new Date(now - 24 * 60 * 60 * 1000);
  const h48ago  = new Date(now - 48 * 60 * 60 * 1000);

  const EXCLUDED = ['REJECTED', 'DUPLICATE'];

  const [current24h, previous24h] = await Promise.all([
    Report.countDocuments({ district, status: { $nin: EXCLUDED }, createdAt: { $gte: h24ago } }),
    Report.countDocuments({ district, status: { $nin: EXCLUDED }, createdAt: { $gte: h48ago, $lt: h24ago } }),
  ]);

  // Determine surge level
  let surgeLevel = 'NONE';
  const MAX_SURGE_RATIO = 5;
  if (current24h > 0) {
    if (previous24h < 3) {
      // Low-volume: use absolute count
      if (current24h >= 10)      surgeLevel = 'CRITICAL';
      else if (current24h >= 6)  surgeLevel = 'HIGH';
      else if (current24h >= 3)  surgeLevel = 'MODERATE';
      else if (current24h >= 1)  surgeLevel = 'LOW';
    } else {
      const ratio = current24h / previous24h;
      if (ratio >= 4)      surgeLevel = 'CRITICAL';
      else if (ratio >= 3) surgeLevel = 'HIGH';
      else if (ratio >= 2) surgeLevel = 'MODERATE';
      else if (ratio >= 1.5) surgeLevel = 'LOW';
    }
  }

  return ApiResponse.ok(res, 'Area activity', {
    district,
    count24h:    current24h,
    previous24h,
    surgeLevel,
    asOf:        now,
  });
}));

module.exports = router;
