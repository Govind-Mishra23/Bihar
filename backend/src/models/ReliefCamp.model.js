'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — reliefCamps Collection
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  PURPOSE
 *  ───────
 *  Tracks every relief camp established during a disaster response — from
 *  initial setup through daily occupancy management to final closure.
 *
 *  STATUS LIFECYCLE
 *  ────────────────
 *
 *    SETTING_UP
 *        │  (manager activates camp)
 *        ▼
 *      ACTIVE  ◄──────────────────────┐
 *        │                            │ (occupant departs, space freed)
 *        │ (currentOccupancy          │
 *        │  reaches totalCapacity)    │
 *        ▼                            │
 *       FULL ───────────────────────► ACTIVE
 *        │
 *        │ (STATE_ADMIN / DISTRICT_OFFICER initiates wind-down)
 *        ▼
 *    CLOSING
 *        │
 *        ▼
 *      CLOSED (terminal)
 *
 *  INACTIVE — manual hold (blocked by authority, under inspection, etc.)
 *             Can be re-activated to ACTIVE by a DISTRICT_OFFICER.
 *
 *  NOTE: FULL ↔ ACTIVE transitions are computed AUTOMATICALLY by the
 *        pre-save hook — callers must not set status='FULL' directly.
 *
 *  DESIGN PRINCIPLES
 *  ─────────────────
 *  • district and block are DENORMALIZED strings beside their ObjectId refs.
 *    Enables fast dashboard filter queries without a $lookup.
 *
 *  • currentOccupancy > totalCapacity is PREVENTED at the schema level via
 *    a pre-validate hook that throws a ValidationError before any DB write.
 *
 *  • optimisticConcurrency: true — concurrent occupancy updates from two
 *    camp-manager tablets cannot silently overwrite each other.
 *
 *  • foodStock and medicalStock are structured sub-documents with current,
 *    capacity, and unit — not bare numbers.
 *
 *  • geoLocation follows the BDIRS GeoJSON sub-schema convention:
 *    { type: 'Point', coordinates: [longitude, latitude] }; required.
 *
 *  RELATIONSHIPS
 *  ─────────────
 *  ReliefCamp ──► Disaster   (disasterId)   many-to-one
 *  ReliefCamp ──► User       (managedBy)    current responsible officer
 *  ReliefCamp ──► User       (lastUpdatedBy) last actor to write this doc
 */

const mongoose = require('mongoose');

// ═══════════════════════════════════════════════════════════════════════════
//  ENUM CONSTANTS  (frozen arrays — single source of truth)
// ═══════════════════════════════════════════════════════════════════════════

const CAMP_STATUSES = Object.freeze([
  'SETTING_UP',
  'ACTIVE',
  'FULL',
  'INACTIVE',
  'CLOSING',
  'CLOSED',
]);

/** Statuses that represent an operational camp. */
const OPERATIONAL_STATUSES = Object.freeze(['ACTIVE', 'FULL']);

/** Statuses that accept new occupants. */
const ACCEPTING_STATUSES = Object.freeze(['ACTIVE']);

// ═══════════════════════════════════════════════════════════════════════════
//  SUB-SCHEMAS
// ═══════════════════════════════════════════════════════════════════════════

/* ── GeoJSON Point ─────────────────────────────────────────────────────────
 * coordinates: [longitude, latitude]  (GeoJSON / WGS-84 convention)
 * Identical to Report.model.js convention.
 */
const geoLocationSchema = new mongoose.Schema(
  {
    type: {
      type:     String,
      enum:     { values: ['Point'], message: 'geoLocation.type must be "Point"' },
      default:  'Point',
      required: true,
    },
    coordinates: {
      type:     [Number],
      required: [true, 'geoLocation.coordinates [longitude, latitude] are required'],
      validate: {
        validator(c) {
          return (
            Array.isArray(c) &&
            c.length === 2 &&
            c[0] >= -180 && c[0] <= 180 &&
            c[1] >=  -90 && c[1] <=  90
          );
        },
        message: 'coordinates must be [longitude ∈ [−180,180], latitude ∈ [−90,90]]',
      },
    },
  },
  { _id: false }
);

/* ── Stock sub-schema (food / medical) ─────────────────────────────────────
 * Stores both current and capacity so the API can return stock % without
 * a round-trip.  < 20 % triggers a low-stock alert in the service layer.
 */
const stockSchema = new mongoose.Schema(
  {
    current:  { type: Number, default: 0, min: [0, 'Stock cannot be negative'] },
    capacity: { type: Number, default: 0, min: [0, 'Stock capacity cannot be negative'] },
    unit:     { type: String, default: 'UNITS' },
    lastAuditedAt: { type: Date, default: null },
  },
  { _id: false }
);

/* ── Occupant sub-schema ─────────────────────────────────────────────────── */
const occupantSchema = new mongoose.Schema(
  {
    name:               { type: String, required: true, trim: true,    maxlength: 100 },
    age:                { type: Number, min: 0, max: 130 },
    gender:             { type: String, enum: ['MALE', 'FEMALE', 'OTHER', 'UNDISCLOSED'] },
    phone:              { type: String, maxlength: 15 },
    isVulnerable:       { type: Boolean, default: false },
    medicalConditions:  [{ type: String, maxlength: 100 }],
    checkedInAt:  { type: Date, default: Date.now },
    checkedOutAt: { type: Date, default: null },
    checkedInBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    checkedOutBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note:         { type: String, maxlength: 500 },
  },
  { _id: true }
);

/* ── Daily headcount snapshot ───────────────────────────────────────────────
 * Point-in-time count — recorded by manager once per day.
 * Drives SLA reporting and district allocation analytics.
 */
const headcountSchema = new mongoose.Schema(
  {
    date:            { type: Date,   required: true },
    count:           { type: Number, required: true, min: 0 },
    vulnerableCount: { type: Number, default: 0,     min: 0 },
    foodStockPct:    { type: Number, default: null,   min: 0, max: 100 },
    medicalStockPct: { type: Number, default: null,   min: 0, max: 100 },
    recordedBy:      { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false }
);

/* ── Needs request entry ─────────────────────────────────────────────────── */
const needsEntrySchema = new mongoose.Schema(
  {
    date:        { type: Date,   default: Date.now },
    meals:       { type: Number, default: 0, min: 0 },
    waterLitres: { type: Number, default: 0, min: 0 },
    medicalKits: { type: Number, default: 0, min: 0 },
    blankets:    { type: Number, default: 0, min: 0 },
    note:        { type: String, maxlength: 500 },
    reportedBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    isAlertSent: { type: Boolean, default: false },
  },
  { _id: false }
);

/* ── Status history entry ────────────────────────────────────────────────── */
const statusHistorySchema = new mongoose.Schema(
  {
    from:      { type: String },
    to:        { type: String, required: true },
    changedAt: { type: Date, default: Date.now },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note:      { type: String, maxlength: 500 },
  },
  { _id: false }
);

// ═══════════════════════════════════════════════════════════════════════════
//  MAIN SCHEMA
// ═══════════════════════════════════════════════════════════════════════════

const reliefCampSchema = new mongoose.Schema(
  {
    // ── Identification ─────────────────────────────────────────────────────
    campName: {
      type:      String,
      required:  [true, 'campName is required'],
      trim:      true,
      maxlength: [200, 'campName must not exceed 200 characters'],
    },

    /**
     * Auto-generated code for physical signage and logistics.
     * Pattern: <DISTRICT_CODE>-<TYPE>-<SEQ>  e.g. "PTN-FLOOD-001"
     * unique+sparse — draft camps may not have a code yet.
     */
    campCode: {
      type:      String,
      trim:      true,
      uppercase: true,
      default:   null,
    },

    // ── Linked disaster ────────────────────────────────────────────────────
    disasterId: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      'Disaster',
      required: [true, 'disasterId is required'],
    },

    // ── Geography ──────────────────────────────────────────────────────────
    address: {
      type:      String,
      required:  [true, 'address is required'],
      trim:      true,
      maxlength: [400, 'address must not exceed 400 characters'],
    },

    /**
     * district and block — DENORMALIZED strings.
     * Alongside ObjectId refs for fast equality filter queries.
     */
    district:   { type: String, required: [true, 'district is required'], trim: true },
    block:      { type: String, trim: true },
    districtId: { type: mongoose.Schema.Types.ObjectId, ref: 'District', default: null },
    blockId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Block',    default: null },

    /**
     * geoLocation — GeoJSON Point.
     * Required — every camp must appear on the map.
     * coordinates: [longitude, latitude]
     */
    geoLocation: {
      type:     geoLocationSchema,
      required: [true, 'geoLocation is required'],
    },

    // ── Status lifecycle ───────────────────────────────────────────────────
    status: {
      type:    String,
      enum:    { values: CAMP_STATUSES, message: 'Invalid camp status: {VALUE}' },
      default: 'SETTING_UP',
    },
    statusHistory: { type: [statusHistorySchema], default: [] },

    // ── Capacity & Occupancy ───────────────────────────────────────────────
    totalCapacity: {
      type:     Number,
      required: [true, 'totalCapacity is required'],
      min:      [1, 'totalCapacity must be at least 1'],
      validate: { validator: Number.isInteger, message: 'totalCapacity must be a whole number' },
    },

    /**
     * currentOccupancy — MUST NOT exceed totalCapacity.
     * Enforced by pre-validate hook (schema level) AND service-layer
     * atomic conditional update (application level).
     */
    currentOccupancy: {
      type:     Number,
      default:  0,
      min:      [0, 'currentOccupancy cannot be negative'],
      validate: { validator: Number.isInteger, message: 'currentOccupancy must be a whole number' },
    },

    vulnerableOccupancy: { type: Number, default: 0, min: [0, 'vulnerableOccupancy cannot be negative'] },

    // ── Supplies ───────────────────────────────────────────────────────────
    foodStock: {
      type:    stockSchema,
      default: () => ({ current: 0, capacity: 0, unit: 'MEALS' }),
    },
    medicalStock: {
      type:    stockSchema,
      default: () => ({ current: 0, capacity: 0, unit: 'KITS' }),
    },

    // ── Facilities ─────────────────────────────────────────────────────────
    facilities: {
      hasWater:            { type: Boolean, default: false },
      hasFood:             { type: Boolean, default: false },
      hasMedical:          { type: Boolean, default: false },
      hasSanitation:       { type: Boolean, default: false },
      hasPower:            { type: Boolean, default: false },
      hasInternet:         { type: Boolean, default: false },
      hasChildCare:        { type: Boolean, default: false },
      hasWheelchairAccess: { type: Boolean, default: false },
    },

    // ── Personnel ─────────────────────────────────────────────────────────
    /**
     * managedBy — currently responsible officer (CAMP_MANAGER / FIELD_OFFICER).
     * Nullable until formally assigned.
     */
    managedBy:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

    /**
     * lastUpdatedBy — last User to write to this document.
     * Set by the service layer on every save/patch.
     * Faster than unwinding statusHistory for "who last touched this?".
     */
    lastUpdatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

    // ── Activity logs ──────────────────────────────────────────────────────
    /**
     * occupants — capped at 200 for walk-in kiosk scenarios.
     * For larger camps use a dedicated Occupant collection.
     */
    occupants: {
      type:     [occupantSchema],
      default:  [],
      validate: { validator: (a) => a.length <= 200, message: 'Maximum 200 embedded occupants' },
    },
    dailyHeadcount: {
      type:     [headcountSchema],
      default:  [],
      validate: { validator: (a) => a.length <= 365, message: 'dailyHeadcount exceeds 365 entries — archive older records' },
    },
    needsLog: {
      type:     [needsEntrySchema],
      default:  [],
      validate: { validator: (a) => a.length <= 100, message: 'needsLog exceeds 100 entries — archive older records' },
    },

    // ── Temporal ───────────────────────────────────────────────────────────
    openedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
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
 * 2dsphere — all geospatial operators ($near, $geoNear, $geoWithin).
 * Required for map display and "find camps within X km" queries.
 */
reliefCampSchema.index(
  { 'geoLocation': '2dsphere' },
  { name: 'idx_geoLocation_2dsphere' }
);

/**
 * Compound geo + status — filters operational status DURING the geo scan.
 * Used by getNearby() so CLOSED/SETTING_UP documents are skipped in-index.
 */
reliefCampSchema.index(
  { 'geoLocation': '2dsphere', status: 1 },
  { name: 'idx_geo_status' }
);

/**
 * (district, status) — primary DISTRICT_OFFICER dashboard query.
 * Covers: find({ district: 'Patna', status: 'ACTIVE' })
 */
reliefCampSchema.index(
  { district: 1, status: 1 },
  { name: 'idx_district_status' }
);

/**
 * (district, status, currentOccupancy DESC) — "camps with space" panel.
 * Sorted by occupancy DESC = near-full camps surface first for load-balancing.
 */
reliefCampSchema.index(
  { district: 1, status: 1, currentOccupancy: -1 },
  { name: 'idx_district_status_occupancy' }
);

/** (block, status) — BLOCK_OFFICER local view. */
reliefCampSchema.index(
  { block: 1, status: 1 },
  { name: 'idx_block_status' }
);

/** (disasterId) — all camps serving a specific disaster event. */
reliefCampSchema.index(
  { disasterId: 1 },
  { name: 'idx_disasterId' }
);

/** (managedBy) — sparse — officer's assigned camps. */
reliefCampSchema.index(
  { managedBy: 1 },
  { sparse: true, name: 'idx_managedBy' }
);

/** campCode — unique, sparse (null during draft phase). */
reliefCampSchema.index(
  { campCode: 1 },
  { unique: true, sparse: true, name: 'idx_campCode_unique' }
);

/**
 * (district, statusHistory.to, statusHistory.changedAt) — governance Metric 3.
 *
 * Supports the getCampOvercrowdingIncidents historical pipeline Stage 1.
 * An index on a sub-document array field narrows which camp documents are
 * fetched before the in-document $filter stage runs on statusHistory.
 *
 * Without this index Mongo must COLLSCAN every camp document and evaluate
 * the $filter in-memory for all of them.
 *
 * Covers:
 *   Stage 1: $match { district } — equality narrows to one district.
 *   The subsequent $filter on statusHistory.to reads from already-resident
 *   documents; the index cannot substitute the in-document scan of sub-docs
 *   but dramatically reduces the set of parent documents examined.
 */
reliefCampSchema.index(
  { district: 1, 'statusHistory.to': 1, 'statusHistory.changedAt': -1 },
  { name: 'idx_camp_district_statusHistoryTo_changedAt' }
);

// ═══════════════════════════════════════════════════════════════════════════
//  HOOKS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Pre-validate: HARD enforce currentOccupancy ≤ totalCapacity.
 *
 * Fires before every .save() — produces a 422 ValidationError if violated.
 * This is the last-resort guard; the service layer should always use an
 * atomic conditional update to prevent overflow at the application level:
 *
 *   ReliefCamp.findOneAndUpdate(
 *     { _id, status: 'ACTIVE', currentOccupancy: { $lt: '$totalCapacity' } },
 *     { $inc: { currentOccupancy: 1 } },
 *     { new: true }
 *   )
 */
reliefCampSchema.pre('validate', function preValidateHook(next) {
  if (this.currentOccupancy > this.totalCapacity) {
    const err = new mongoose.Error.ValidatorError({
      path:    'currentOccupancy',
      message: `currentOccupancy (${this.currentOccupancy}) cannot exceed totalCapacity (${this.totalCapacity})`,
      type:    'max',
      value:   this.currentOccupancy,
    });
    return next(err);
  }
  next();
});

/**
 * Pre-save: AUTO-TRANSITION status between ACTIVE and FULL.
 *
 * Callers must NOT manually set status='FULL' — this hook owns that.
 *   currentOccupancy >= totalCapacity AND status === 'ACTIVE'  → FULL
 *   currentOccupancy <  totalCapacity AND status === 'FULL'    → ACTIVE
 */
reliefCampSchema.pre('save', function preSaveHook(next) {
  const capacityChanged = this.isModified('currentOccupancy') || this.isModified('totalCapacity');
  const statusChanged   = this.isModified('status');

  if (capacityChanged) {
    if (this.currentOccupancy >= this.totalCapacity && this.status === 'ACTIVE') {
      const prev = this.status;
      this.status = 'FULL';
      this.statusHistory.push({ from: prev, to: 'FULL' });
    } else if (this.currentOccupancy < this.totalCapacity && this.status === 'FULL') {
      this.status = 'ACTIVE';
      this.statusHistory.push({ from: 'FULL', to: 'ACTIVE' });
    }
  }

  if (statusChanged && this.status === 'ACTIVE' && !this.openedAt) {
    this.openedAt = new Date();
  }
  if (statusChanged && this.status === 'CLOSED' && !this.closedAt) {
    this.closedAt = new Date();
  }

  next();
});

// ═══════════════════════════════════════════════════════════════════════════
//  VIRTUALS
// ═══════════════════════════════════════════════════════════════════════════

/** occupancyPct — 0–100, used for progress bars. */
reliefCampSchema.virtual('occupancyPct').get(function () {
  if (!this.totalCapacity) return 0;
  return Math.round((this.currentOccupancy / this.totalCapacity) * 100);
});

/** availableSlots — how many more occupants can be admitted. */
reliefCampSchema.virtual('availableSlots').get(function () {
  return Math.max(0, this.totalCapacity - this.currentOccupancy);
});

/** foodStockPct — null when capacity is unset; < 20 triggers alert. */
reliefCampSchema.virtual('foodStockPct').get(function () {
  const cap = this.foodStock?.capacity;
  if (!cap) return null;
  return Math.round((this.foodStock.current / cap) * 100);
});

/** medicalStockPct — null when capacity is unset; < 20 triggers alert. */
reliefCampSchema.virtual('medicalStockPct').get(function () {
  const cap = this.medicalStock?.capacity;
  if (!cap) return null;
  return Math.round((this.medicalStock.current / cap) * 100);
});

/** isAccepting — true when status === 'ACTIVE' (space available). */
reliefCampSchema.virtual('isAccepting').get(function () {
  return ACCEPTING_STATUSES.includes(this.status);
});

// ═══════════════════════════════════════════════════════════════════════════
//  STATIC QUERY HELPERS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * All operational camps in a district, most available space first.
 * Used by the "allocate evacuee" screen.
 */
reliefCampSchema.statics.getActiveByDistrict = function getActiveByDistrict(district) {
  return this
    .find({ district, status: { $in: OPERATIONAL_STATUSES } })
    .sort({ currentOccupancy: 1, campName: 1 })
    .populate('managedBy', 'name phone role')
    .lean();
};

/**
 * $geoNear aggregation — operational camps within a radius.
 * Returns documents sorted nearest-first with computed `distanceKm`.
 */
reliefCampSchema.statics.getNearby = function getNearby({
  lng, lat, radiusKm = 20, district, limit = 20,
}) {
  return this.aggregate([
    {
      $geoNear: {
        near:          { type: 'Point', coordinates: [lng, lat] },
        distanceField: 'distanceMetres',
        maxDistance:   radiusKm * 1_000,
        spherical:     true,
        query:         { status: { $in: OPERATIONAL_STATUSES }, ...(district && { district }) },
      },
    },
    { $addFields: { distanceKm: { $round: [{ $divide: ['$distanceMetres', 1_000] }, 2] } } },
    { $limit: limit },
    { $project: { occupants: 0, dailyHeadcount: 0, needsLog: 0, statusHistory: 0 } },
  ]);
};

/**
 * Camps with food or medical stock below 20% — for supply-allocation job.
 */
reliefCampSchema.statics.getLowStockCamps = function getLowStockCamps(district) {
  return this.aggregate([
    { $match: { district, status: { $in: OPERATIONAL_STATUSES } } },
    {
      $addFields: {
        computedFoodPct: {
          $cond: [
            { $gt: ['$foodStock.capacity', 0] },
            { $round: [{ $multiply: [{ $divide: ['$foodStock.current', '$foodStock.capacity'] }, 100] }, 1] },
            null,
          ],
        },
        computedMedicalPct: {
          $cond: [
            { $gt: ['$medicalStock.capacity', 0] },
            { $round: [{ $multiply: [{ $divide: ['$medicalStock.current', '$medicalStock.capacity'] }, 100] }, 1] },
            null,
          ],
        },
      },
    },
    {
      $match: {
        $or: [
          { computedFoodPct:    { $lt: 20, $ne: null } },
          { computedMedicalPct: { $lt: 20, $ne: null } },
        ],
      },
    },
    { $sort: { computedFoodPct: 1 } },
  ]);
};

/**
 * District-level capacity summary for state-level dashboard widgets.
 */
reliefCampSchema.statics.getCapacitySummary = function getCapacitySummary(district) {
  const match = district
    ? { district, status: { $in: OPERATIONAL_STATUSES } }
    : { status: { $in: OPERATIONAL_STATUSES } };

  return this.aggregate([
    { $match: match },
    {
      $group: {
        _id:             { district: '$district', status: '$status' },
        campCount:       { $sum: 1 },
        totalCapacity:   { $sum: '$totalCapacity' },
        totalOccupancy:  { $sum: '$currentOccupancy' },
        totalVulnerable: { $sum: '$vulnerableOccupancy' },
        availableSlots:  { $sum: { $subtract: ['$totalCapacity', '$currentOccupancy'] } },
      },
    },
    { $sort: { '_id.district': 1, '_id.status': 1 } },
  ]);
};

// ═══════════════════════════════════════════════════════════════════════════
//  MODEL
// ═══════════════════════════════════════════════════════════════════════════

const ReliefCamp = mongoose.model('ReliefCamp', reliefCampSchema);

module.exports = ReliefCamp;
module.exports.CAMP_STATUSES        = CAMP_STATUSES;
module.exports.OPERATIONAL_STATUSES = OPERATIONAL_STATUSES;
module.exports.ACCEPTING_STATUSES   = ACCEPTING_STATUSES;
