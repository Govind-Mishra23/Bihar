'use strict';
/**
 * Analytics Controller
 * ────────────────────
 * Thin HTTP adapter for three pure-analysis services:
 *   POST /simulate   — Disaster impact what-if simulation
 *   POST /optimize   — Resource redistribution suggestions
 *   GET  /governance — Governance KPI dashboard
 */

const asyncHandler = require('../utils/asyncHandler');
const ApiResponse  = require('../utils/ApiResponse');
const ApiError     = require('../utils/ApiError');

const { simulateImpact }          = require('../services/disasterSimulation.service');
const { optimizeResources }       = require('../services/resourceOptimization.service');
const { getGovernanceDashboard }  = require('../services/governanceAnalytics.service');

/* ── POST /simulate ─────────────────────────────────────────────────── */
const simulate = asyncHandler(async (req, res) => {
  const { baseInputs, changes, scenarioName } = req.body ?? {};

  if (!baseInputs || typeof baseInputs !== 'object') {
    throw ApiError.badRequest('baseInputs object is required');
  }
  if (!changes || typeof changes !== 'object' || Object.keys(changes).length === 0) {
    throw ApiError.badRequest('changes object with at least one factor is required');
  }

  const result = simulateImpact({ baseInputs, changes, scenarioName });
  return ApiResponse.ok(res, 'Simulation complete', result);
});

/* ── POST /optimize ─────────────────────────────────────────────────── */
const optimize = asyncHandler(async (req, res) => {
  const { districts, options } = req.body ?? {};

  if (!Array.isArray(districts) || districts.length < 2) {
    throw ApiError.badRequest('districts array with at least 2 entries is required');
  }

  const result = optimizeResources({ districts, ...(options ? { options } : {}) });
  return ApiResponse.ok(res, 'Optimization complete', result);
});

/* ── GET /governance ────────────────────────────────────────────────── */
const governance = asyncHandler(async (req, res) => {
  const { district, from, to, groupBy } = req.query;
  const opts = {
    ...(district && { district }),
    ...(from     && { from }),
    ...(to       && { to }),
    groupBy: groupBy || 'overall',
  };

  const result = await getGovernanceDashboard(opts);
  return ApiResponse.ok(res, 'Governance dashboard loaded', result);
});

module.exports = { simulate, optimize, governance };
