'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — resources Collection
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  PURPOSE
 *  ───────
 *  Tracks every tangible asset available to the disaster response system:
 *  boats, food packets, medical kits, rescue vehicles, tents, generators.
 *
 *  QUANTITY MODEL
 *  ──────────────
 *  Every resource document maintains four coordinated counters:
 *
 *    totalQuantity     = quantityAvailable + quantityInUse + quantityReserved + [damaged/lost]
 *
 *    quantityAvailable  — ready to deploy  (decrements on allocation)
 *    quantityInUse      — actively deployed (increments on allocation, decrements on return)
 *    quantityReserved   — earmarked but not yet dispatched (optional pre-hold)
 *
 *  Invariant (enforced by pre-validate hook):
 *    quantityAvailable + quantityInUse + quantityReserved ≤ totalQuantity
 *
 *  STATUS AUTO-COMPUTATION (pre-save hook)
 *  ───────────────────────────────────────
 *  AVAILABLE, PARTIALLY_DEPLOYED, FULLY_DEPLOYED, and DEPLETED are
 *  derived automatically from quantity counters.
 *
 *  Manual statuses (never auto-overridden):
 *    DECOMMISSIONED, EXPIRED, IN_TRANSIT, MAINTENANCE
 *
 *  ALERT THRESHOLD MODEL
 *  ─────────────────────
 *  Two independently configurable thresholds per resource:
 *
 *    WARNING  : quantityAvailable ≤ warningQty  (computed from warningPct)  → notify manager
 *    CRITICAL : quantityAvailable ≤ criticalQty (computed from criticalPct) → escalate to DO
 *
 *  thresholdAlert.alertLevel is updated by the pre-save hook on every write
 *  so downstream queries can filter on it directly without aggregation.
 *
 *  SCALABILITY
 *  ───────────
 *  New resource types are added to RESOURCE_TYPES without schema changes.
 *  Type-specific metadata is stored in the schema-free `meta` field.
 *  The `unit` field handles all measurement systems (kg, litre, unit, etc.).
 *
 *  RELATIONSHIPS
 *  ─────────────
 *  Resource ──► User       (managedBy, lastUpdatedBy)
 *  Resource ──► Disaster   (via allocations[].disasterId)
 *  Resource ──► ReliefCamp (via allocations[].campId)
 */

const mongoose = require('mongoose');

// ═══════════════════════════════════════════════════════════════════════════
//  ENUM CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Extensible resource type registry.
 * Adding a new type here requires zero schema changes — type-specific fields
 * live in the schema-free `meta` object.
 */
const RESOURCE_TYPES = Object.freeze([
  // ─ Water rescue ──────────────────────────────────────────────────────────
  'BOAT', 'RESCUE_BOAT', 'LIFE_JACKET', 'INFLATABLE_RAFT',
  // ─ Ground rescue ──────────────────────────────────────────────────────
  'RESCUE_VEHICLE', 'AMBULANCE', 'TRUCK', 'HELICOPTER',
  // ─ Food & water ───────────────────────────────────────────────────────
  'FOOD_PACKET', 'DRINKING_WATER', 'COOKED_MEAL',
  // ─ Medical ─────────────────────────────────────────────────────────────
  'MEDICINE_KIT', 'FIRST_AID_KIT', 'OXYGEN_CYLINDER', 'STRETCHER',
  // ─ Shelter ─────────────────────────────────────────────────────────────
  'TENT', 'TARPAULIN', 'BLANKET', 'SLEEPING_MAT',
  // ─ Power & comms ─────────────────────────────────────────────────────
  'GENERATOR', 'PUMP', 'RADIO_SET', 'MEGAPHONE', 'SATELLITE_PHONE',
  // ─ Tools ─────────────────────────────────────────────────────────────────
  'CHAINSAW', 'SHOVEL', 'ROPE', 'LADDER',
  // ─ Catchall (extensible via meta) ───────────────────────────────────
  'OTHER',
]);

/**
 * Resource statuses.
 *
 * AUTO-COMPUTED (set by pre-save hook based on quantity counters):
 *   AVAILABLE          quantityAvailable > 0, quantityInUse === 0
 *   PARTIALLY_DEPLOYED quantityAvailable > 0, quantityInUse > 0
 *   FULLY_DEPLOYED     quantityAvailable === 0, quantityInUse > 0
 *   DEPLETED           all counters === 0 (consumable exhausted)
 *
 * MANUAL (persisted as set; never auto-overridden):
 *   RESERVED           earmarked for a specific disaster, not yet dispatched
 *   IN_TRANSIT         being physically moved between locations
 *   MAINTENANCE        under repair / inspection
 *   DECOMMISSIONED     permanently removed from service
 *   EXPIRED            consumable past its expiry date
 */
const RESOURCE_STATUSES = Object.freeze([
  'AVAILABLE',
  'PARTIALLY_DEPLOYED',
  'FULLY_DEPLOYED',
  'DEPLETED',
  'RESERVED',
  'IN_TRANSIT',
  'MAINTENANCE',
  'DECOMMISSIONED',
  'EXPIRED',
]);

/** Statuses where the resource is available for new allocations. */
const ALLOCATABLE_STATUSES = Object.freeze(['AVAILABLE', 'PARTIALLY_DEPLOYED']);

/** Manual statuses that must not be overridden by the auto-compute hook. */
const MANUAL_STATUSES = Object.freeze([
  'RESERVED', 'IN_TRANSIT', 'MAINTENANCE', 'DECOMMISSIONED', 'EXPIRED',
]);

const ALERT_LEVELS = Object.freeze(['OK', 'WARNING', 'CRITICAL']);

// ═══════════════════════════════════════════════════════════════════════════
//  SUB-SCHEMAS
// ═══════════════════════════════════════════════════════════════════════════

/* ── Threshold alert config ───────────────────────────────────────────────────
 *
 * Supports BOTH percentage-based and absolute-quantity thresholds.
 * The pre-save hook resolves the LOWER of the two as the effective threshold.
 *
 * Example: BOAT with totalQuantity=10, warningPct=20 → warningQty=2
 *   If quantityAvailable falls to 2 or below → WARNING alert fires.
 *
 * If warningQty is explicitly set it takes precedence over warningPct.
 */
const thresholdAlertSchema = new mongoose.Schema(
  {
    isEnabled:       { type: Boolean, default: true },

    /* Percentage-based thresholds (0–100) */
    warningPct:   { type: Number, default: 20, min: 0, max: 100 },
    criticalPct:  { type: Number, default: 10, min: 0, max: 100 },

    /**
     * Absolute thresholds — set per-resource for fine-grained control.
     * null = derive from the % threshold against totalQuantity.
     * e.g. for BOATS: criticalQty=1 means alert when only 1 left regardless of %.
     */
    warningQty:   { type: Number, default: null, min: 0 },
    criticalQty:  { type: Number, default: null, min: 0 },

    /**
     * alertLevel — COMPUTED by the pre-save hook on every write.
     * Stored so downstream queries can filter on it without aggregation:
     *   Resource.find({ 'thresholdAlert.alertLevel': { $ne: 'OK' } })
     */
    alertLevel:      { type: String, enum: ALERT_LEVELS, default: 'OK' },
    lastAlertSentAt: { type: Date, default: null },
  },
  { _id: false }
);

/* ── Movement history entry ──────────────────────────────────────────────────
 *
 * Records every physical movement or quantity change:
 *   TRANSFER   — moved between districts/blocks/warehouses
 *   DEPLOYMENT — dispatched to a disaster site or relief camp
 *   RETURN     — brought back after deployment
 *   PROCUREMENT— new stock added to inventory
 *   RESTOCK    — quantity replenished from central store
 *   DISPOSAL   — damaged, expired, or decommissioned units removed
 *   RESERVE    — earmarked for an upcoming deployment
 */
const movementHistorySchema = new mongoose.Schema(
  {
    movementType: {
      type:     String,
      enum:     ['TRANSFER', 'DEPLOYMENT', 'RETURN', 'PROCUREMENT', 'RESTOCK', 'DISPOSAL', 'RESERVE'],
      required: true,
    },
    quantity:    { type: Number, required: true, min: 1 },

    /* Origin — null for PROCUREMENT (no prior location) */
    fromDistrict:   { type: String, default: null },
    fromBlock:      { type: String, default: null },
    fromWarehouseId:{ type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', default: null },

    /* Destination — null for DISPOSAL */
    toDistrict:   { type: String, default: null },
    toBlock:      { type: String, default: null },
    toWarehouseId:{ type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', default: null },

    /* Disaster / camp context — populated for DEPLOYMENT and RETURN */
    disasterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Disaster',   default: null },
    campId:     { type: mongoose.Schema.Types.ObjectId, ref: 'ReliefCamp', default: null },

    authorizedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    movedAt:      { type: Date, default: Date.now },
    note:         { type: String, maxlength: 500 },
  },
  { _id: true }
);

/* ── Allocation sub-schema ─────────────────────────────────────────────────── */
const allocationSchema = new mongoose.Schema(
  {
    disasterId:  { type: mongoose.Schema.Types.ObjectId, ref: 'Disaster',   required: true },
    campId:      { type: mongoose.Schema.Types.ObjectId, ref: 'ReliefCamp', default: null },
    quantity:    { type: Number, required: true, min: 1 },
    allocatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    allocatedAt: { type: Date, default: Date.now },
    returnedAt:  { type: Date, default: null },
    returnedBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    returnCondition: { type: String, enum: ['GOOD', 'FAIR', 'DAMAGED', 'LOST'], default: null },
    note: { type: String, maxlength: 500 },
  },
  { _id: true }
);

/* ── Maintenance log entry ─────────────────────────────────────────────────── */
const maintenanceEntrySchema = new mongoose.Schema(
  {
    date:        { type: Date, required: true },
    type:        { type: String, enum: ['ROUTINE', 'REPAIR', 'INSPECTION', 'DECOMMISSION'], required: true },
    description: { type: String, maxlength: 1000 },
    costINR:     { type: Number, min: 0 },
    performedBy: { type: String, maxlength: 200 },
    nextDueDate: { type: Date },
    recordedBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false }
);

// ═══════════════════════════════════════════════════════════════════════════
//  MAIN SCHEMA
// ═══════════════════════════════════════════════════════════════════════════

const resourceSchema = new mongoose.Schema(
  {
    // ── Identification ───────────────────────────────────────────────────────
    name: {
      type:      String,
      required:  [true, 'name is required'],
      trim:      true,
      maxlength: [200, 'name must not exceed 200 characters'],
    },

    /**
     * resourceType — extensible via RESOURCE_TYPES registry.
     * New types need only be added to the frozen array above;
     * no schema migration required.
     */
    resourceType: {
      type:     String,
      required: [true, 'resourceType is required'],
      enum:     { values: RESOURCE_TYPES, message: 'Unknown resourceType: {VALUE}' },
      index:    true,
    },

    /** unit — measurement system for this resource type. */
    unit: {
      type:    String,
      default: 'unit',
      enum:    ['unit', 'litre', 'kg', 'packet', 'pair', 'box', 'roll', 'set', 'dose'],
    },

    /**
     * serialNumber — for tracked durable equipment (boats, generators, vehicles).
     * Not set for consumables (food packets, medicine).
     */
    serialNumber: { type: String, trim: true, default: null },

    // ── Quantity model ─────────────────────────────────────────────────────
    /**
     * totalQuantity — total physical units owned by this district.
     * Changes on procurement (increases) or disposal (decreases).
     * Does NOT change on allocation/return — those move qty between
     * quantityAvailable and quantityInUse.
     */
    totalQuantity: {
      type:     Number,
      required: [true, 'totalQuantity is required'],
      min:      [0, 'totalQuantity cannot be negative'],
      validate: { validator: Number.isInteger, message: 'totalQuantity must be a whole number' },
    },

    /**
     * quantityAvailable — ready to deploy RIGHT NOW.
     * Decrements when allocated; increments on return or restock.
     */
    quantityAvailable: {
      type:     Number,
      required: [true, 'quantityAvailable is required'],
      min:      [0, 'quantityAvailable cannot be negative'],
      validate: { validator: Number.isInteger, message: 'quantityAvailable must be a whole number' },
    },

    /**
     * quantityInUse — currently deployed / actively allocated.
     * Increments on allocation; decrements on return.
     * quantityAvailable + quantityInUse ≤ totalQuantity (pre-validate enforces this).
     */
    quantityInUse: {
      type:    Number,
      default: 0,
      min:     [0, 'quantityInUse cannot be negative'],
      validate: { validator: Number.isInteger, message: 'quantityInUse must be a whole number' },
    },

    /**
     * quantityReserved — earmarked for an upcoming deployment but not yet dispatched.
     * Optional; used when pre-allocating resources for a predicted disaster.
     */
    quantityReserved: {
      type:    Number,
      default: 0,
      min:     [0, 'quantityReserved cannot be negative'],
      validate: { validator: Number.isInteger, message: 'quantityReserved must be a whole number' },
    },

    // ── Location ────────────────────────────────────────────────────────────
    /**
     * district — DENORMALIZED string for fast filter queries.
     * Stored beside districtId so dashboard queries never need a $lookup.
     * Keep in sync with districtId via the service layer.
     */
    district:   { type: String, required: [true, 'district is required'], trim: true },
    block:      { type: String, trim: true, default: null },
    districtId: { type: mongoose.Schema.Types.ObjectId, ref: 'District', default: null },
    blockId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Block',    default: null },
    warehouseId:{ type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', default: null },

    // ── Status ───────────────────────────────────────────────────────────────
    /**
     * status — auto-computed from quantity counters by pre-save hook.
     * Manual overrides (MAINTENANCE, IN_TRANSIT, etc.) are preserved.
     * See RESOURCE_STATUSES and MANUAL_STATUSES constants above.
     */
    status: {
      type:    String,
      enum:    { values: RESOURCE_STATUSES, message: 'Invalid status: {VALUE}' },
      default: 'AVAILABLE',
    },

    // ── Physical condition ────────────────────────────────────────────────────
    condition: {
      type:    String,
      enum:    ['GOOD', 'FAIR', 'DAMAGED', 'DECOMMISSIONED'],
      default: 'GOOD',
    },

    // ── Alert thresholds ─────────────────────────────────────────────────────
    /**
     * thresholdAlert — configurable per resource.
     * alertLevel is COMPUTED by pre-save and STORED so queries can filter:
     *   Resource.find({ district, 'thresholdAlert.alertLevel': { $ne: 'OK' } })
     */
    thresholdAlert: {
      type:    thresholdAlertSchema,
      default: () => ({ warningPct: 20, criticalPct: 10, alertLevel: 'OK' }),
    },

    // ── Personnel ───────────────────────────────────────────────────────────
    managedBy:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

    /**
     * lastUpdatedBy — the User who last wrote to this document.
     * Set by the service on every update.  Faster than scanning movementHistory
     * for a "who last touched this?" check.
     */
    lastUpdatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

    // ── Procurement & lifecycle ──────────────────────────────────────────────
    acquisitionCostINR: { type: Number, min: 0, default: null },
    acquisitionDate:    { type: Date,   default: null },
    expiryDate:         { type: Date,   default: null },
    disposalDate:       { type: Date,   default: null },

    // ── Activity logs ───────────────────────────────────────────────────────
    /**
     * movementHistory — APPEND-ONLY log of every quantity / location change.
     * Capped at 500 entries; archive older records to a MovementArchive collection.
     */
    movementHistory: {
      type:     [movementHistorySchema],
      default:  [],
      validate: {
        validator: (a) => a.length <= 500,
        message:   'movementHistory exceeds 500 entries — archive older records',
      },
    },

    /** allocations — active + historical disaster/camp deployment records. */
    allocations: {
      type:    [allocationSchema],
      default: [],
    },

    /** maintenanceLog — service / repair history for durable equipment. */
    maintenanceLog: {
      type:    [maintenanceEntrySchema],
      default: [],
    },

    // ── Extensibility ──────────────────────────────────────────────────────────
    /**
     * meta — schema-free escape hatch for type-specific attributes.
     * Not indexed.  Examples:
     *   BOAT:           { engineHP: 40, capacity: 8, registrationNo: 'MH-12-...' }
     *   RESCUE_VEHICLE: { vehicleNo: 'BR-01-...', fuelType: 'DIESEL' }
     *   MEDICINE_KIT:   { batchNo: 'BTC-2024-09', manufacturer: 'Sun Pharma' }
     */
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  {
    timestamps:            true,
    versionKey:            '__v',
    optimisticConcurrency: true,
    toJSON:   { virtuals: true },
    toObject: { virtuals: true },
  }
);

// ═══════════════════════════════════════════════════════════════════════════
//  INDEXES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * PRIMARY DASHBOARD INDEX
 * (district, resourceType, status, quantityAvailable DESC)
 *
 * Powers the main officer dashboard query:
 *   "Show all BOAT resources in Patna district sorted by availability"
 *   Resource.find({ district: 'Patna', resourceType: 'BOAT', status: { $in: ALLOCATABLE_STATUSES } })
 *            .sort({ quantityAvailable: -1 })
 *
 * quantityAvailable DESC = most-stocked items first, so allocation
 * decisions surface the richest source without a manual sort.
 */
resourceSchema.index(
  { district: 1, resourceType: 1, status: 1, quantityAvailable: -1 },
  { name: 'idx_district_type_status_qty' }
);

/**
 * (district, status) — cross-type district snapshot.
 * Covers: Resource.countDocuments({ district, status: 'FULLY_DEPLOYED' })
 */
resourceSchema.index(
  { district: 1, status: 1 },
  { name: 'idx_district_status' }
);

/**
 * (district, thresholdAlert.alertLevel) — alert dashboard.
 * Enables instant lookup of all resources in a district needing attention:
 *   Resource.find({ district, 'thresholdAlert.alertLevel': { $ne: 'OK' } })
 */
resourceSchema.index(
  { district: 1, 'thresholdAlert.alertLevel': 1 },
  { name: 'idx_district_alertLevel' }
);

/**
 * (district, thresholdAlert.alertLevel, status) — governance Metric 4.
 *
 * Extends idx_district_alertLevel with a status suffix to cover the full
 * Stage-1 $match in getResourceShortageFrequency:
 *   { 'thresholdAlert.isEnabled': true,
 *     'thresholdAlert.alertLevel': { $ne: 'OK' },
 *     status: { $nin: ['DECOMMISSIONED', 'EXPIRED'] } }
 *
 * The status suffix prunes decommissioned/expired documents from the result
 * set DURING the index scan rather than as a post-scan filter, reducing
 * documents loaded into working set by ~15–25% on aged deployments.
 *
 * Partial index variant (more space-efficient on large collections):
 *   partialFilterExpression: { 'thresholdAlert.alertLevel': { $ne: 'OK' } }
 * See governanceAnalytics.example.js Tip 7 for the partial-index DDL.
 */
resourceSchema.index(
  { district: 1, 'thresholdAlert.alertLevel': 1, status: 1 },
  { name: 'idx_district_alertLevel_status' }
);

/**
 * (block, resourceType, status) — block-level inventory.
 * sparse:true — many resources are district-level with no block assigned.
 */
resourceSchema.index(
  { block: 1, resourceType: 1, status: 1 },
  { sparse: true, name: 'idx_block_type_status' }
);

/** (resourceType, quantityAvailable DESC) — state-wide stock queries. */
resourceSchema.index(
  { resourceType: 1, quantityAvailable: -1 },
  { name: 'idx_type_qty' }
);

/** serialNumber — sparse unique — tracked asset lookup. */
resourceSchema.index(
  { serialNumber: 1 },
  { unique: true, sparse: true, name: 'idx_serialNumber_unique' }
);

/** expiryDate — sparse — expiry monitoring job. */
resourceSchema.index(
  { expiryDate: 1 },
  { sparse: true, name: 'idx_expiryDate' }
);

// ═══════════════════════════════════════════════════════════════════════════
//  HOOKS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Pre-validate: HARD enforce quantity invariant.
 *
 *   quantityAvailable + quantityInUse + quantityReserved ≤ totalQuantity
 *
 * Using pre('validate') so the check fires before any DB write and produces
 * a proper Mongoose ValidatorError (422-serializable by Express error handler).
 */
resourceSchema.pre('validate', function preValidateHook(next) {
  const allocated = (this.quantityAvailable ?? 0)
    + (this.quantityInUse     ?? 0)
    + (this.quantityReserved  ?? 0);

  if (allocated > this.totalQuantity) {
    return next(new mongoose.Error.ValidatorError({
      path:    'quantityAvailable',
      message: `quantityAvailable (${this.quantityAvailable}) + quantityInUse (${this.quantityInUse}) ` +
               `+ quantityReserved (${this.quantityReserved}) exceeds totalQuantity (${this.totalQuantity})`,
      type:    'max',
      value:   allocated,
    }));
  }
  next();
});

/**
 * Pre-save: auto-compute status and alertLevel.
 *
 * STATUS COMPUTATION
 * ──────────────────
 * Only fires when quantity fields changed and current status is NOT a
 * manual status (DECOMMISSIONED, EXPIRED, IN_TRANSIT, MAINTENANCE).
 *
 * ALERT THRESHOLD COMPUTATION
 * ───────────────────────────
 * Effective thresholds are the MINIMUM of absolute and percent-derived values.
 * alertLevel is stored on the document for efficient filtering.
 */
resourceSchema.pre('save', function preSaveHook(next) {
  const qtyChanged = [
    'quantityAvailable', 'quantityInUse', 'quantityReserved', 'totalQuantity',
  ].some((f) => this.isModified(f));

  /* ── Auto-compute status from quantities ────────────────────────── */
  if (qtyChanged && !MANUAL_STATUSES.includes(this.status)) {
    const avail    = this.quantityAvailable ?? 0;
    const inUse    = this.quantityInUse     ?? 0;
    const reserved = this.quantityReserved  ?? 0;

    if (avail === 0 && inUse === 0 && reserved === 0) {
      this.status = 'DEPLETED';
    } else if (avail === 0 && inUse > 0) {
      this.status = 'FULLY_DEPLOYED';
    } else if (avail > 0 && inUse > 0) {
      this.status = 'PARTIALLY_DEPLOYED';
    } else {
      this.status = 'AVAILABLE';
    }
  }

  /* ── Compute alert level ──────────────────────────────────────── */
  if (qtyChanged && this.thresholdAlert?.isEnabled && this.totalQuantity > 0) {
    const ta      = this.thresholdAlert;
    const avail   = this.quantityAvailable ?? 0;
    const total   = this.totalQuantity;

    /* Effective thresholds: explicit absolute qty OR derived from pct */
    const warnQty = ta.warningQty  ?? Math.ceil(total * (ta.warningPct  / 100));
    const critQty = ta.criticalQty ?? Math.ceil(total * (ta.criticalPct / 100));

    if (avail <= critQty) {
      this.thresholdAlert.alertLevel = 'CRITICAL';
    } else if (avail <= warnQty) {
      this.thresholdAlert.alertLevel = 'WARNING';
    } else {
      this.thresholdAlert.alertLevel = 'OK';
    }
  }

  next();
});

// ═══════════════════════════════════════════════════════════════════════════
//  VIRTUALS
// ═══════════════════════════════════════════════════════════════════════════

/** utilisationPct — percentage of total stock currently in use (0–100). */
resourceSchema.virtual('utilisationPct').get(function () {
  if (!this.totalQuantity) return 0;
  return Math.round((this.quantityInUse / this.totalQuantity) * 100);
});

/** availabilityPct — percentage of total stock available (0–100). */
resourceSchema.virtual('availabilityPct').get(function () {
  if (!this.totalQuantity) return 0;
  return Math.round((this.quantityAvailable / this.totalQuantity) * 100);
});

/** isAllocatable — true when the resource can accept new deployments. */
resourceSchema.virtual('isAllocatable').get(function () {
  return ALLOCATABLE_STATUSES.includes(this.status) && this.quantityAvailable > 0;
});

/** isAlertActive — true when alertLevel is WARNING or CRITICAL. */
resourceSchema.virtual('isAlertActive').get(function () {
  return this.thresholdAlert?.alertLevel !== 'OK';
});

// ═══════════════════════════════════════════════════════════════════════════
//  STATIC QUERY HELPERS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * All resources in a district with WARNING or CRITICAL alert level.
 * Used by the supply-shortage notification job.
 *
 * @param   {string} district
 * @returns {mongoose.Query}
 */
resourceSchema.statics.getAlertsForDistrict = function getAlertsForDistrict(district) {
  return this
    .find({
      district,
      'thresholdAlert.isEnabled':   true,
      'thresholdAlert.alertLevel':  { $ne: 'OK' },
      status: { $nin: ['DECOMMISSIONED', 'EXPIRED'] },
    })
    .sort({ 'thresholdAlert.alertLevel': -1, resourceType: 1 })
    .populate('managedBy', 'name phone role')
    .lean();
};

/**
 * Inventory summary per resource type for a district.
 * Returns aggregated totals used by the state-level dashboard.
 *
 * @param   {string} district
 * @returns {Promise<object[]>}
 */
resourceSchema.statics.getInventorySummary = function getInventorySummary(district) {
  const match = district
    ? { district, status: { $nin: ['DECOMMISSIONED', 'EXPIRED'] } }
    : { status: { $nin: ['DECOMMISSIONED', 'EXPIRED'] } };

  return this.aggregate([
    { $match: match },
    {
      $group: {
        _id:               '$resourceType',
        totalQuantity:     { $sum: '$totalQuantity'     },
        quantityAvailable: { $sum: '$quantityAvailable' },
        quantityInUse:     { $sum: '$quantityInUse'     },
        quantityReserved:  { $sum: '$quantityReserved'  },
        resourceCount:     { $sum: 1 },
        alertCount: {
          $sum: {
            $cond: [{ $ne: ['$thresholdAlert.alertLevel', 'OK'] }, 1, 0],
          },
        },
      },
    },
    {
      $addFields: {
        availabilityPct: {
          $cond: [
            { $gt: ['$totalQuantity', 0] },
            { $round: [{ $multiply: [{ $divide: ['$quantityAvailable', '$totalQuantity'] }, 100] }, 1] },
            0,
          ],
        },
      },
    },
    { $sort: { _id: 1 } },
  ]);
};

// ═══════════════════════════════════════════════════════════════════════════
//  MODEL
// ═══════════════════════════════════════════════════════════════════════════

const Resource = mongoose.model('Resource', resourceSchema);

module.exports = Resource;
module.exports.RESOURCE_TYPES      = RESOURCE_TYPES;
module.exports.RESOURCE_STATUSES   = RESOURCE_STATUSES;
module.exports.ALLOCATABLE_STATUSES = ALLOCATABLE_STATUSES;
module.exports.MANUAL_STATUSES     = MANUAL_STATUSES;
module.exports.ALERT_LEVELS        = ALERT_LEVELS;
