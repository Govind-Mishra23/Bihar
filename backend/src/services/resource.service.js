'use strict';
const mongoose   = require('mongoose');
const Resource   = require('../models/Resource.model');
const ApiError   = require('../utils/ApiError');
const AuditService = require('./audit.service');
const { ALLOCATABLE_STATUSES } = require('../models/Resource.model');

const ResourceService = {

  async create(data, actor) {
    /*
     * quantityAvailable defaults to totalQuantity at creation —
     * all stock starts as available before any allocation occurs.
     * district must be supplied by the caller (derived from actor.districtId
     * or explicitly set for cross-district procurements).
     */
    const resource = await Resource.create({
      ...data,
      quantityAvailable: data.totalQuantity,
      quantityInUse:     0,
      quantityReserved:  0,
      lastUpdatedBy:     actor._id,
      managedBy:         data.managedBy ?? actor._id,
    });
    return resource;
  },

  async list({ resourceType, district, block, status, alertLevel, page = 1, limit = 20 }) {
    const filter = { status: { $nin: ['DECOMMISSIONED', 'EXPIRED'] } };
    if (resourceType) filter.resourceType = resourceType;
    if (district)     filter.district     = district;
    if (block)        filter.block        = block;
    if (status)       filter.status       = status;
    if (alertLevel)   filter['thresholdAlert.alertLevel'] = alertLevel;

    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      Resource.find(filter)
        .sort({ quantityAvailable: -1, resourceType: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Resource.countDocuments(filter),
    ]);
    return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  },

  async getById(id) {
    const resource = await Resource.findById(id).lean();
    if (!resource) throw ApiError.notFound('Resource not found');
    return resource;
  },

  async update(id, data, actor) {
    const resource = await Resource.findByIdAndUpdate(
      id,
      { ...data, lastUpdatedBy: actor._id },
      { new: true, runValidators: true }
    );
    if (!resource) throw ApiError.notFound('Resource not found');
    return resource;
  },

  /* ── Allocate to a disaster / camp ────────────────────────────────────── */
  async allocate(resourceId, { disasterId, campId, quantity, note }, actor) {
    const resource = await Resource.findById(resourceId);
    if (!resource) throw ApiError.notFound('Resource not found');

    if (!ALLOCATABLE_STATUSES.includes(resource.status)) {
      throw ApiError.conflict(
        `Resource cannot be allocated in status '${resource.status}'`
      );
    }
    if (resource.quantityAvailable < quantity) {
      throw ApiError.badRequest(
        `Insufficient stock. Available: ${resource.quantityAvailable}, Requested: ${quantity}`
      );
    }

    resource.quantityAvailable -= quantity;
    resource.quantityInUse     += quantity;
    resource.lastUpdatedBy      = actor._id;

    resource.allocations.push({ disasterId, campId, quantity, allocatedBy: actor._id, note });

    /* Append movement history entry */
    resource.movementHistory.push({
      movementType: 'DEPLOYMENT',
      quantity,
      fromDistrict:  resource.district,
      disasterId,
      campId:        campId ?? null,
      authorizedBy:  actor._id,
      note,
    });

    await resource.save();  // pre-save hook recomputes status + alertLevel
    return resource;
  },

  /* ── Return / deallocate ──────────────────────────────────────────────────── */
  async deallocate(resourceId, allocationId, { returnCondition, note } = {}, actor) {
    const resource = await Resource.findById(resourceId);
    if (!resource) throw ApiError.notFound('Resource not found');

    const allocation = resource.allocations.id(allocationId);
    if (!allocation)           throw ApiError.notFound('Allocation record not found');
    if (allocation.returnedAt) throw ApiError.conflict('Resources already returned');

    allocation.returnedAt       = new Date();
    allocation.returnedBy       = actor._id;
    allocation.returnCondition  = returnCondition ?? null;

    resource.quantityAvailable += allocation.quantity;
    resource.quantityInUse     -= allocation.quantity;
    resource.lastUpdatedBy      = actor._id;

    resource.movementHistory.push({
      movementType: 'RETURN',
      quantity:      allocation.quantity,
      toDistrict:    resource.district,
      authorizedBy:  actor._id,
      note,
    });

    await resource.save();
    return resource;
  },

  /* ── Inventory summary per district ────────────────────────────────────────── */
  async getInventorySummary(district) {
    return Resource.getInventorySummary(district);
  },

  /* ── Transfer resources between districts ────────────────────────────────── */
  /**
   * Atomically move `quantity` units of a resource from one district to
   * another inside a single MongoDB multi-document transaction.
   *
   * TRANSACTION GUARANTEE
   * ─────────────────────
   * Both documents (source and destination) are modified within the same
   * session.  If either save fails — due to a validation error, a write
   * conflict on an optimistically-locked document, or any other reason —
   * `abortTransaction()` rolls back ALL writes to both documents.
   * The caller receives a thrown ApiError; no partial state reaches the DB.
   *
   * REQUIRES: MongoDB Replica Set (transactions are not supported on
   * standalone `mongod`).  For local development use:
   *   `mongod --replSet rs0`  and  `rs.initiate()` in mongoshell.
   *
   * QUANTITY MODEL
   * ──────────────
   * totalQuantity changes on both sides because ownership moves between
   * districts.  quantityInUse and quantityReserved remain at the source
   * (they represent active deployments, not stockpile stock).
   *
   *   source.totalQuantity     -= quantity
   *   source.quantityAvailable -= quantity   (pre-validate checks ≥ 0)
   *
   *   dest.totalQuantity     += quantity
   *   dest.quantityAvailable += quantity
   *
   * DESTINATION RESOLUTION ORDER
   * ─────────────────────────────
   * 1. Use `destResourceId` if provided (caller explicitly picked a doc).
   * 2. Find an ACTIVE resource of the same type in `toDistrict`.
   * 3. Create a new Resource document in `toDistrict` (cloned from source
   *    metadata; quantity = transferred amount; quantities start at value).
   *
   * @param {string|ObjectId} sourceId            Source Resource._id
   * @param {object}          opts
   * @param {string}          opts.toDistrict      Destination district name
   * @param {string}          [opts.toDistrictId]  Destination district ObjectId
   * @param {number}          opts.quantity        Whole number ≥ 1
   * @param {string}          [opts.note]          Transfer reason / auth ref
   * @param {string}          [opts.destResourceId] Explicit dest Resource._id
   * @param {object}          actor                Authenticated user (req.user)
   * @returns {Promise<{ source: object, destination: object }>}
   */
  async transfer(sourceId, { toDistrict, toDistrictId, quantity, note, destResourceId }, actor) {
    const session = await mongoose.startSession();

    let source, dest;

    try {
      session.startTransaction({
        /*
         * readConcern:'snapshot' + writeConcern:'majority' is the only
         * combination that provides true ACID isolation across documents.
         * Snapshot reads guarantee that both documents are fetched at the
         * SAME logical point in time, even under concurrent writes.
         */
        readConcern:  { level: 'snapshot' },
        writeConcern: { w: 'majority' },
      });

      /* ── 1. Fetch and validate source ────────────────────────────────── */
      source = await Resource.findById(sourceId).session(session);
      if (!source) throw ApiError.notFound('Source resource not found');

      /* Actor must belong to the source district (or be STATE_ADMIN) */
      const isStateAdmin = actor.role === 'STATE_ADMIN';
      if (!isStateAdmin && source.district !== actor.district) {
        throw ApiError.forbidden(
          `You can only transfer resources from your own district (${actor.district})`
        );
      }

      /* Cannot transfer from a locked-out status */
      const NON_TRANSFERABLE = ['DECOMMISSIONED', 'EXPIRED', 'MAINTENANCE'];
      if (NON_TRANSFERABLE.includes(source.status)) {
        throw ApiError.conflict(
          `Resource in status '${source.status}' cannot be transferred`
        );
      }

      /* Prevent transferring into the same district (logical no-op) */
      if (source.district === toDistrict) {
        throw ApiError.badRequest(
          `Source and destination district are the same ('${toDistrict}')`
        );
      }

      /* Validate availability — belt-and-suspenders before the atomic decrement */
      if (source.quantityAvailable < quantity) {
        throw ApiError.badRequest(
          `Insufficient available stock in ${source.district}. ` +
          `Available: ${source.quantityAvailable}, Requested: ${quantity}`
        );
      }

      /* ── 2. Resolve destination resource ─────────────────────────────── */
      if (destResourceId) {
        dest = await Resource.findById(destResourceId).session(session);
        if (!dest) throw ApiError.notFound('Destination resource not found');
        if (dest.district !== toDistrict) {
          throw ApiError.badRequest(
            `destResourceId belongs to district '${dest.district}', not '${toDistrict}'`
          );
        }
      } else {
        /* Auto-locate: same resourceType + toDistrict, not decommissioned/expired */
        dest = await Resource.findOne({
          resourceType: source.resourceType,
          district:     toDistrict,
          status:       { $nin: ['DECOMMISSIONED', 'EXPIRED'] },
        }).session(session);
      }

      /* ── 3. Mutate source ─────────────────────────────────────────────────── */
      source.totalQuantity     -= quantity;  // ownership moves out
      source.quantityAvailable -= quantity;  // cannot go negative — pre-validate guards this
      source.lastUpdatedBy      = actor._id;

      source.movementHistory.push({
        movementType:  'TRANSFER',
        quantity,
        fromDistrict:  source.district,
        toDistrict,
        toWarehouseId: dest?.warehouseId ?? null,
        authorizedBy:  actor._id,
        movedAt:       new Date(),
        note,
      });

      /* ── 4. Mutate or create destination ────────────────────────────────── */
      if (dest) {
        /* Existing resource at destination — increment its stock */
        dest.totalQuantity     += quantity;
        dest.quantityAvailable += quantity;
        dest.lastUpdatedBy      = actor._id;

        dest.movementHistory.push({
          movementType:  'TRANSFER',
          quantity,
          fromDistrict:  source.district,
          toDistrict,
          fromWarehouseId: source.warehouseId ?? null,
          authorizedBy:  actor._id,
          movedAt:       new Date(),
          note,
        });

        await dest.save({ session });
      } else {
        /*
         * No resource of this type in the destination district.
         * Create a new document cloned from source metadata.
         * Only the district, block, quantity fields differ.
         */
        const [newDest] = await Resource.create(
          [
            {
              name:              source.name,
              resourceType:      source.resourceType,
              unit:              source.unit,
              condition:         source.condition,
              totalQuantity:     quantity,
              quantityAvailable: quantity,
              quantityInUse:     0,
              quantityReserved:  0,
              district:          toDistrict,
              districtId:        toDistrictId ?? null,
              managedBy:         actor._id,
              lastUpdatedBy:     actor._id,
              meta:              source.meta ?? {},
              movementHistory: [
                {
                  movementType:    'TRANSFER',
                  quantity,
                  fromDistrict:    source.district,
                  toDistrict,
                  fromWarehouseId: source.warehouseId ?? null,
                  authorizedBy:    actor._id,
                  movedAt:         new Date(),
                  note,
                },
              ],
            },
          ],
          { session }
        );
        dest = newDest;
      }

      await source.save({ session });

      /* ── 5. Commit ───────────────────────────────────────────────────────── */
      await session.commitTransaction();

    } catch (err) {
      /*
       * abortTransaction() is a no-op if the transaction was never started,
       * so this is always safe to call.
       */
      await session.abortTransaction();
      /*
       * Re-throw ApiErrors unchanged so the controller/asyncHandler pipeline
       * renders the correct HTTP status code.
       * Wrap unexpected errors (e.g. Mongoose ValidationError from hooks) in
       * a readable 400 response.
       */
      if (err.isApiError) throw err;
      if (err.name === 'ValidationError') {
        const messages = Object.values(err.errors).map((e) => e.message).join('; ');
        throw ApiError.badRequest(`Validation failed: ${messages}`);
      }
      throw err;
    } finally {
      /* Always release the session back to the connection pool */
      await session.endSession();
    }

    /* ── 6. Post-commit: audit + socket ────────────────────────────────── */
    /*
     * Audit the transfer as a SINGLE compound record covering both sides.
     * This runs OUTSIDE the transaction: audit writes are append-only and
     * non-critical.  A failure here must NOT roll back the committed transfer.
     */
    AuditService.write({
      actorId:     actor._id,
      actorRole:   actor.role,
      actorEmail:  actor.email,
      action:      'RESOURCE_TRANSFERRED',
      module:      'RESOURCE',
      targetId:    source._id,
      targetModel: 'Resource',
      before: {
        sourceDistrict:          source.district,
        sourceTotalQuantity:     source.totalQuantity + quantity,  // pre-transfer
        sourceQuantityAvailable: source.quantityAvailable + quantity,
      },
      after: {
        sourceDistrict:          source.district,
        sourceTotalQuantity:     source.totalQuantity,
        sourceQuantityAvailable: source.quantityAvailable,
        destDistrict:            toDistrict,
        destResourceId:          dest._id,
        quantity,
      },
      severity: 'HIGH',
      message:  `${quantity} ${source.unit}(s) of ${source.resourceType} transferred ` +
                `from ${source.district} to ${toDistrict}`,
    }).catch((auditErr) => {
      /* Audit failure is non-fatal — log and continue */
      const logger = require('../utils/logger');
      logger.error('[ResourceService.transfer] Audit write failed', {
        error: auditErr.message,
        sourceId: source._id,
        destId:   dest._id,
      });
    });

    return { source, destination: dest };
  },

};

module.exports = ResourceService;

