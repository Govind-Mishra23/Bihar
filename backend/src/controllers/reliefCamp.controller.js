'use strict';
const ReliefCampService  = require('../services/reliefCamp.service');
const ThresholdMonitor   = require('../services/thresholdMonitor.service');
const ApiResponse        = require('../utils/ApiResponse');
const asyncHandler       = require('../utils/asyncHandler');

const ReliefCampController = {

  create: asyncHandler(async (req, res) => {
    const camp = await ReliefCampService.create(req.body, req.user._id);
    return ApiResponse.created(res, 'Relief camp created', camp);
  }),

  list: asyncHandler(async (req, res) => {
    const { data, meta } = await ReliefCampService.list(req.query);
    return ApiResponse.ok(res, 'Relief camps fetched', data, meta);
  }),

  getById: asyncHandler(async (req, res) => {
    const camp = await ReliefCampService.getById(req.params.id);
    return ApiResponse.ok(res, 'Relief camp fetched', camp);
  }),

  update: asyncHandler(async (req, res) => {
    const camp = await ReliefCampService.update(req.params.id, req.body);
    /*
     * An update may directly set currentOccupancy or totalCapacity.
     * We have the full camp doc here so use the doc variant (faster—no
     * extra DB query).
     */
    ThresholdMonitor.checkCamp(camp);
    return ApiResponse.ok(res, 'Relief camp updated', camp);
  }),

  checkIn: asyncHandler(async (req, res) => {
    const occupant = await ReliefCampService.checkIn(req.params.id, req.body);
    /*
     * checkIn returns the new occupant sub-document, not the parent camp.
     * Use checkCampById so ThresholdMonitor fetches the updated camp doc
     * internally — this is fire-and-forget (no await), so the extra lean
     * DB query does not affect HTTP response latency.
     */
    ThresholdMonitor.checkCampById(req.params.id);
    return ApiResponse.created(res, 'Occupant checked in', occupant);
  }),

  checkOut: asyncHandler(async (req, res) => {
    const occupant = await ReliefCampService.checkOut(req.params.id, req.params.occupantId);
    /*
     * checkOut decreases occupancy. Run the check so cooldowns are reset
     * if the camp drops back below the warning threshold, allowing a
     * fresh alert to fire the next time it approaches capacity.
     */
    ThresholdMonitor.checkCampById(req.params.id);
    return ApiResponse.ok(res, 'Occupant checked out', occupant);
  }),

  logNeeds: asyncHandler(async (req, res) => {
    const entry = await ReliefCampService.logNeeds(req.params.id, req.body);
    return ApiResponse.created(res, 'Needs logged', entry);
  }),

  getCapacitySummary: asyncHandler(async (req, res) => {
    const summary = await ReliefCampService.getCapacitySummary(req.params.districtId);
    return ApiResponse.ok(res, 'Capacity summary', summary);
  }),

  /**
   * GET /relief-camps/public
   * Minimal camp list accessible to ALL authenticated users (any role).
   * Returns only fields a citizen needs: name, district, block, status,
   * capacity, currentOccupancy, address.
   */
  listPublic: asyncHandler(async (req, res) => {
    const ReliefCamp = require('../models/ReliefCamp.model');
    const { district, status } = req.query;
    const filter = {};
    if (district) filter.district = district;
    // Default to operational camps only unless caller asks for a specific status
    if (status) filter.status = status;
    else filter.status = { $in: ['ACTIVE', 'FULL'] };

    const camps = await ReliefCamp.find(filter)
      .select('name district block status totalCapacity currentOccupancy address geoLocation')
      .sort({ district: 1, name: 1 })
      .limit(50)
      .lean();

    return ApiResponse.ok(res, 'Public relief camps fetched', camps);
  }),
};

module.exports = ReliefCampController;

