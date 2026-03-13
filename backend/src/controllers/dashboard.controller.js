'use strict';
/**
 * Dashboard Controller
 *
 * Thin handler layer — all computation lives in DashboardService.
 *
 * Routes
 * ──────
 *   GET /api/v1/dashboard/district
 *     DISTRICT_OFFICER → dashboard for req.user.district
 *     STATE_ADMIN      → dashboard for req.query.district (required)
 */

const asyncHandler    = require('../utils/asyncHandler');
const ApiResponse     = require('../utils/ApiResponse');
const ApiError        = require('../utils/ApiError');
const DashboardService = require('../services/dashboard.service');
const { ROLES }       = require('../config/roles');

// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /dashboard/district
 *
 * Auth matrix:
 *   DISTRICT_OFFICER → district is taken from JWT (req.user.district)
 *   STATE_ADMIN      → must supply ?district=<name> query param
 *   All others       → 403 from requireRole middleware before this handler runs
 */
const districtView = asyncHandler(async (req, res) => {
  let district;

  if (req.user.role === ROLES.STATE_ADMIN) {
    district = (req.query.district ?? '').trim();
    if (!district) {
      throw ApiError.badRequest('Query parameter "district" is required for STATE_ADMIN');
    }
  } else {
    /*
     * DISTRICT_OFFICER — district is embedded in the JWT payload at login.
     * The authenticate middleware already verified the token, so this is safe.
     */
    district = req.user.district;
    if (!district) {
      throw ApiError.forbidden('Your account is not assigned to a district');
    }
  }

  const data = await DashboardService.getDistrictDashboard(district);

  return ApiResponse.ok(res, 'Dashboard data loaded', data);
});

// ─────────────────────────────────────────────────────────────────────────────

module.exports = { districtView };
