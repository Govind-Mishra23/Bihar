'use strict';
const ResourceService    = require('../services/resource.service');
const ThresholdMonitor   = require('../services/thresholdMonitor.service');
const ApiResponse        = require('../utils/ApiResponse');
const asyncHandler       = require('../utils/asyncHandler');

const ResourceController = {

  create: asyncHandler(async (req, res) => {
    const resource = await ResourceService.create(req.body, req.user);
    /*
     * Fire-and-forget threshold check.
     * Intentionally NOT awaited — alert overhead must never delay the
     * HTTP response.  ThresholdMonitor catches and logs all internal errors.
     */
    ThresholdMonitor.checkResource(resource);
    return ApiResponse.created(res, 'Resource created', resource);
  }),

  list: asyncHandler(async (req, res) => {
    const { data, meta } = await ResourceService.list(req.query);
    return ApiResponse.ok(res, 'Resources fetched', data, meta);
  }),

  getById: asyncHandler(async (req, res) => {
    const resource = await ResourceService.getById(req.params.id);
    return ApiResponse.ok(res, 'Resource fetched', resource);
  }),

  update: asyncHandler(async (req, res) => {
    const resource = await ResourceService.update(req.params.id, req.body, req.user);
    /* Check if a totalQuantity update crossed a threshold boundary */
    ThresholdMonitor.checkResource(resource);
    return ApiResponse.ok(res, 'Resource updated', resource);
  }),

  allocate: asyncHandler(async (req, res) => {
    /*
     * Pass the full req.user object as `actor` — the service uses
     * actor._id for lastUpdatedBy and allocatedBy fields.
     */
    const resource = await ResourceService.allocate(req.params.id, req.body, req.user);
    /*
     * After allocation quantityAvailable decreases — this is the primary
     * trigger for RESOURCE_LOW_STOCK / RESOURCE_CRITICAL_STOCK alerts.
     * The Resource model's pre-save hook already updated alertLevel on save,
     * so ThresholdMonitor reads the final post-save state from `resource`.
     */
    ThresholdMonitor.checkResource(resource);
    return ApiResponse.ok(res, 'Resource allocated', resource);
  }),

  deallocate: asyncHandler(async (req, res) => {
    const resource = await ResourceService.deallocate(
      req.params.id,
      req.body.allocationId,
      req.body,
      req.user,
    );
    /*
     * After return quantityAvailable increases — alertLevel may have
     * moved from CRITICAL/WARNING back to OK.  Still run the check
     * so any "stock recovered" notification can be fired in future.
     */
    ThresholdMonitor.checkResource(resource);
    return ApiResponse.ok(res, 'Resource returned', resource);
  }),

  getInventorySummary: asyncHandler(async (req, res) => {
    const summary = await ResourceService.getInventorySummary(req.params.districtId);
    return ApiResponse.ok(res, 'Inventory summary', summary);
  }),

  /**
   * POST /:id/transfer
   *
   * Transfers `quantity` units of resource `:id` from the actor's district
   * to `toDistrict`.  Backed by a MongoDB multi-document transaction so the
   * operation is all-or-nothing.
   *
   * RBAC:  DISTRICT_OFFICER minimum — transfers cross district boundaries and
   *        must be authorised at the district level.
   *        STATE_ADMIN can transfer across any district pair.
   *
   * After a successful commit the handler:
   *   1. Emits `resource:transferred` to both district socket rooms
   *      (non-blocking — socket failure does NOT undo the transfer).
   *   2. Runs ThresholdMonitor on the source resource because its
   *      quantityAvailable decreased and may have crossed an alert threshold.
   */
  transfer: asyncHandler(async (req, res) => {
    const { source, destination } = await ResourceService.transfer(
      req.params.id,
      req.body,
      req.user,
    );

    /* ── Real-time WebSocket notifications ────────────────────────────────── */
    /*
     * Emit to BOTH districts so officers on either side see the change
     * in their dashboard without a manual refresh.
     *
     * tryGetIO() returns null if the socket server hasn't initialised yet
     * (e.g., during integration tests).  The optional-chaining guards
     * ensure a missing IO instance is silently skipped.
     */
    const { tryGetIO } = require('../utils/socket');
    const io = tryGetIO();
    if (io) {
      const payload = {
        resourceType:    source.resourceType,
        quantity:        req.body.quantity,
        fromDistrict:    source.district,
        fromDistrictId:  source.districtId,
        toDistrict:      destination.district,
        toDistrictId:    destination.districtId,
        sourceResourceId: source._id,
        destResourceId:   destination._id,
        transferredBy:   req.user._id,
        note:            req.body.note ?? null,
        timestamp:       new Date(),
      };

      /*
       * Source district room: officers here see their stock go down.
       * Destination district room: officers here see new stock arrive.
       *
       * Using two separate emits so each side gets the same payload and
       * can update their local state without filtering.
       */
      if (source.districtId) {
        io.to(`district:${source.districtId}`).emit('resource:transferred', payload);
      }
      if (destination.districtId) {
        io.to(`district:${destination.districtId}`).emit('resource:transferred', payload);
      }

      /* STATE_ADMIN always sees all cross-district transfers */
      io.to('role:STATE_ADMIN').emit('resource:transferred', payload);
    }

    /* ── Threshold check on source (availability decreased) ────────────────── */
    ThresholdMonitor.checkResource(source);

    return ApiResponse.ok(res, 'Resource transferred successfully', {
      source:      source.toObject(),
      destination: destination.toObject(),
    });
  }),
};

module.exports = ResourceController;

