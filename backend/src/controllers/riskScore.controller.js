'use strict';
const RiskScoreService = require('../services/riskScore.service');
const ApiResponse       = require('../utils/ApiResponse');
const asyncHandler      = require('../utils/asyncHandler');

const RiskScoreController = {

  getForBlock: asyncHandler(async (req, res) => {
    const score = await RiskScoreService.getForScope('BLOCK', req.params.blockId);
    return ApiResponse.ok(res, 'Risk score fetched', score);
  }),

  getForDistrict: asyncHandler(async (req, res) => {
    const score = await RiskScoreService.getForScope('DISTRICT', req.params.districtId);
    return ApiResponse.ok(res, 'Risk score fetched', score);
  }),

  getTopRiskAreas: asyncHandler(async (req, res) => {
    const limit  = parseInt(req.query.limit, 10) || 10;
    const areas  = await RiskScoreService.getTopRiskAreas(limit);
    return ApiResponse.ok(res, 'Top risk areas', areas);
  }),

  /** Manual trigger (STATE_ADMIN only) */
  triggerCompute: asyncHandler(async (req, res) => {
    const score = await RiskScoreService.computeForBlock(req.params.blockId);
    return ApiResponse.ok(res, 'Risk score recomputed', score);
  }),
};

module.exports = RiskScoreController;
