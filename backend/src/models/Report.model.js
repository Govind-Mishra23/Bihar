'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — disasterReports Collection
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  PURPOSE
 *  ───────
 *  A Report is the raw, unvalidated first signal of a disaster event.
 *  Any authenticated user submits one; Block Officers triage and either verify
 *  it (promoting to a DisasterEvent) or reject / mark it as a duplicate.
 *
 *  STATUS LIFECYCLE  (transitions enforced by service layer)
 *  ──────────────────────────────────────────────────────────
 *
 *                    ┌─────────────────────────────────────┐
 *                    ▼                                     │
 *    PENDING ──► VERIFIED ──► ACTIONED                  (any → CLOSED)
 *       │            │
 *       ├──► REJECTED (false alarm / insufficient data)
 *       └──► DUPLICATE (same event already reported)
 *
 *  DESIGN PRINCIPLES
 *  ─────────────────
 *  • rawText is IMMUTABLE — the original submission is preserved forever for
 *    legal defensibility and AI model re-training.  Officers work on a copy.
 *  • reporterId and reporterRole are IMMUTABLE — the attribution chain must
 *    not be retroactively altered.
 *  • district, block, and reporterRole are DENORMALIZED strings stored beside
 *    their ObjectId refs so common dashboard filters never incur a $lookup.
 *  • verificationLog is APPEND-ONLY — log entries are never deleted or edited,
 *    giving a tamper-evident activity trail independent of AuditLog.
 *  • aiProcessedData.rawResponse has select:false — the raw LLM payload can be
 *    several KB; excluding it by default keeps read projections lean.
 *  • optimisticConcurrency prevents two officers patching status simultaneously
 *    and overwriting each other's update (lost-update anomaly).
 *
 *  RELATIONSHIPS
 *  ─────────────
 *  Report ──► User     (reporterId)    many-to-one — who filed it
 *  Report ──► User     (assignedTo)    many-to-one — triage officer
 *  Report ──► Disaster (eventId)       many-to-one — set on ACTIONED
 *  Report ──► Report   (duplicateOfId) many-to-one — set on DUPLICATE
 */

const mongoose = require('mongoose');

// ── Enumeration constants  ────────────────────────────────────────────────
// Defined as frozen arrays at module scope — ONE source of truth referenced
// by schema enums, validators, and service-layer FSM checks.

/** All disaster categories the system recognises. */
const DISASTER_TYPES = Object.freeze([
  'FLOOD', 'EARTHQUAKE', 'CYCLONE', 'DROUGHT', 'FIRE',
  'LANDSLIDE', 'HEATWAVE', 'COLD_WAVE', 'EPIDEMIC',
  'LIGHTNING', 'BRIDGE_COLLAPSE', 'BUILDING_COLLAPSE', 'OTHER',
]);

/**
 * Role values from config/roles.js — duplicated here as a frozen array so
 * this model has zero runtime dependency on that config module.
 * Keep in sync with ROLES in src/config/roles.js.
 */
const REPORTER_ROLES = Object.freeze([
  'PUBLIC', 'VOLUNTEER', 'CAMP_MANAGER', 'FIELD_OFFICER',
  'BLOCK_OFFICER', 'DISTRICT_OFFICER', 'STATE_ADMIN',
]);

/** Severity levels — identical across Report, Disaster, and AuditLog. */
const SEVERITY_LEVELS = Object.freeze(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

/** Complete set of terminal and non-terminal report statuses. */
const REPORT_STATUSES = Object.freeze([
  'PENDING',    // submitted, awaiting triage
  'VERIFIED',   // confirmed real by an officer
  'ACTIONED',   // promoted to a DisasterEvent
  'CLOSED',     // force-closed without action (STATE_ADMIN)
  'REJECTED',   // false alarm or insufficient data
  'DUPLICATE',  // duplicate of another report
]);

/** Actions that can appear in a verificationLog entry. */
const LOG_ACTIONS = Object.freeze([
  'ASSIGNED',    // report handed to an officer
  'REVIEWED',    // officer opened and read it
  'VERIFIED',    // status → VERIFIED
  'REJECTED',    // status → REJECTED
  'ACTIONED',    // status → ACTIONED (eventId linked)
  'ESCALATED',   // severity raised
  'CLOSED',      // status → CLOSED
  'NOTE_ADDED',  // free-form note without status change
]);

// ── Sub-schemas ───────────────────────────────────────────────────────────

/* ── GeoJSON Point ────────────────────────────────────────────────────────
 *
 * GeoJSON coordinate order is [longitude, latitude] — NOT [lat, lng].
 * Longitude: −180 → +180  |  Latitude: −90 → +90
 *
 * Storing the full GeoJSON object (not just two Number fields) is required
 * by MongoDB for the 2dsphere index and all geospatial query operators.
 */
const geoLocationSchema = new mongoose.Schema(
  {
    type: {
      type:     String,
      enum:     { values: ['Point'], message: 'geoLocation.type must be "Point"' },
      required: true,
      default:  'Point',
    },
    coordinates: {
      type:     [Number],
      required: [true, 'geoLocation.coordinates [longitude, latitude] are required'],
      validate: {
        validator(c) {
          return (
            Array.isArray(c) &&
            c.length === 2 &&
            c[0] >= -180 && c[0] <= 180 &&   // longitude
            c[1] >= -90  && c[1] <= 90        // latitude
          );
        },
        message: 'coordinates must be [longitude ∈ [-180,180], latitude ∈ [-90,90]]',
      },
    },
  },
  { _id: false }
);

/* ── Image attachment ────────────────────────────────────────────────────
 *
 * Stored as an array of lightweight descriptors — binary data lives in cloud
 * storage (S3 / GCS); only the URL is persisted here.
 * _id:true so individual images can be addressed in presigned-URL workflows.
 */
const imageSchema = new mongoose.Schema(
  {
    url: {
      type:      String,
      required:  [true, 'Image URL is required'],
      maxlength: [1000, 'Image URL must not exceed 1000 characters'],
      validate: {
        validator: (v) => /^https?:\/\/.{3,}/.test(v),
        message:   'url must be a valid http(s) URL',
      },
    },
    caption:    { type: String, trim: true, maxlength: [200, 'Caption max 200 chars'] },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

/* ── AI processed data ───────────────────────────────────────────────────
 *
 * Populated asynchronously by the AI enrichment job after report creation.
 * The entire sub-document is optional — reports are fully usable before AI
 * processing (e.g. urgent field submissions without connectivity).
 *
 * rawResponse uses select:false: the serialised LLM payload can exceed 10 KB
 * and is only needed during debugging / re-processing — never for display.
 */
const aiProcessedDataSchema = new mongoose.Schema(
  {
    suggestedType:     { type: String, enum: [...DISASTER_TYPES, null] },
    suggestedSeverity: { type: String, enum: [...SEVERITY_LEVELS, null] },
    /** Confidence score — 0.0 (uncertain) → 1.0 (certain). */
    confidence:        { type: Number, min: 0, max: 1 },
    /** Natural-language explanation of the AI's classification decision. */
    reasoning:         { type: String, maxlength: 2000 },
    /** High-signal flags detected: ['MASS_CASUALTY', 'DISEASE_SPREAD']. */
    urgencyFlags:      { type: [String], default: [] },
    /** Named entities extracted from rawText (locations, affected parties). */
    keywords:          { type: [String], default: [] },
    modelId:           String,    // e.g. 'gemini-1.5-flash'
    modelVersion:      String,    // e.g. '001'
    processedAt:       Date,
    /**
     * Full serialised LLM response — excluded from all default projections.
     * Fetch explicitly: Report.findById(id).select('+aiProcessedData.rawResponse')
     */
    rawResponse: { type: mongoose.Schema.Types.Mixed, select: false },

    // ── Cache-aware fields (added for MongoDB-backed AI cache) ────────────

    /**
     * SHA-256 hex digest of the normalised rawText used for classification.
     *
     * Calculation:
     *   crypto.createHash('sha256')
     *         .update(rawText.trim().toLowerCase().replace(/\s+/g, ' '))
     *         .digest('hex')
     *
     * This is the _id of the corresponding AiCache document.  Stored here so:
     *   1. A single $lookup can retrieve the cached record without re-hashing.
     *   2. Re-processing logic can invalidate the AiCache entry by this key.
     *   3. Duplicate-report detection can query reports sharing the same hash.
     *
     * The compound index on aiProcessedData.inputHash is defined on the
     * parent schema below, with sparse: true so unprocessed reports (null)
     * don't consume index space.
     */
    inputHash: {
      type:    String,
      match:   [/^[0-9a-f]{64}$/, 'inputHash must be a 64-char hex digest'],
    },

    /**
     * Additive urgency score 0–10 produced by the classification pipeline.
     *
     * Maps directly from ai.service.js output contract field `urgencyScore`.
     * Stored here so dashboard queries can sort/filter by urgency without
     * calling the AI service again.
     */
    urgencyScore: {
      type: Number,
      min:  0,
      max:  10,
    },

    /**
     * 2–3 sentence factual summary produced by the AI/rules pipeline.
     * Maps from ai.service.js output contract field `shortSummary`.
     * Used in notification templates and commander dashboard cards.
     */
    shortSummary: {
      type:      String,
      maxlength: [500, 'shortSummary max 500 chars'],
      trim:      true,
    },

    /**
     * Which classification pipeline produced this result.
     *
     * 'GEMINI'        — Gemini API responded with valid JSON
     * 'RULE_BASED'    — Gemini unavailable; deterministic keyword classifier
     * 'FALLBACK_STUB' — Input too short or non-classifiable
     *
     * Maps from ai.service.js output contract field `source`.
     */
    source: {
      type: String,
      enum: {
        values:  ['GEMINI', 'RULE_BASED', 'FALLBACK_STUB'],
        message: 'Invalid AI source: {VALUE}',
      },
    },

    /**
     * Whether this result was served from cache (L1 or L2) rather than
     * freshly computed.  Stored for observability — the query:
     *   db.reports.countDocuments({ 'aiProcessedData.cachedResult': true })
     * gives the L2 hit ratio for reports that have been persisted.
     */
    cachedResult: {
      type:    Boolean,
      default: false,
    },
  },
  { _id: false }
);

/* ── Verification log entry ──────────────────────────────────────────────
 *
 * Every officer action on this report is appended here — status transitions,
 * assignments, and free-text notes.  Entries are NEVER updated or removed.
 * _id:true so individual entries can be cross-referenced in AuditLog.targetId.
 */
const verificationEntrySchema = new mongoose.Schema(
  {
    actor: {
      type:     mongoose.Schema.Types.ObjectId,
      ref:      'User',
      required: [true, 'verificationLog entry requires actor'],
    },
    actorRole: {
      type:     String,
      enum:     { values: REPORTER_ROLES, message: 'Invalid actorRole: {VALUE}' },
      required: true,
    },
    action: {
      type:     String,
      enum:     { values: LOG_ACTIONS, message: 'Invalid log action: {VALUE}' },
      required: true,
    },
    fromStatus: { type: String, enum: [...REPORT_STATUSES, null], default: null },
    toStatus:   { type: String, enum: [...REPORT_STATUSES, null], default: null },
    note:       { type: String, trim: true, maxlength: [1000, 'Note max 1000 chars'] },
    timestamp:  { type: Date, default: Date.now },
  },
  { _id: true }
);

// ═══════════════════════════════════════════════════════════════════════════
//  MAIN SCHEMA
// ═══════════════════════════════════════════════════════════════════════════
const disasterReportSchema = new mongoose.Schema(
  {
    // ── Reporter ──────────────────────────────────────────────────────────
    /**
     * ObjectId of the User who filed this report.
     * immutable: true — attribution must never change after submission.
     */
    reporterId: {
      type:      mongoose.Schema.Types.ObjectId,
      ref:       'User',
      required:  [true, 'reporterId is required'],
      immutable: true,
    },

    /**
     * Role of the reporter at submission time — denormalized from req.user.role.
     *
     * WHY DENORMALIZE: triage queries frequently filter by reporterRole
     * (e.g. "show FIELD_OFFICER reports first"). Without this field the query
     * would need a $lookup on the User collection on every list endpoint.
     *
     * immutable: true — the role cannot be retroactively changed; past reports
     * always reflect the role held at the time of filing.
     */
    reporterRole: {
      type:      String,
      enum:      { values: REPORTER_ROLES, message: 'Invalid reporterRole: {VALUE}' },
      required:  [true, 'reporterRole is required'],
      immutable: true,
    },

    // ── Geography ─────────────────────────────────────────────────────────
    /**
     * Human-readable district name — denormalized for fast equality filters.
     *
     * WHY DENORMALIZE: "all PENDING reports in Patna" is issued on every
     * dashboard page-load. An indexed string equality lookup is 10–100×
     * faster than a $lookup + $match pipeline at this query frequency.
     */
    district: {
      type:      String,
      required:  [true, 'district is required'],
      trim:      true,
      maxlength: [100, 'district name too long'],
    },

    /** Human-readable block name — optional for PUBLIC/VOLUNTEER reporters who have no block assignment. */
    block: {
      type:      String,
      required:  false,
      trim:      true,
      maxlength: [100, 'block name too long'],
    },

    /**
     * GeoJSON Point: { type: "Point", coordinates: [longitude, latitude] }
     *
     * CRITICAL: GeoJSON uses [longitude, latitude] — NOT [lat, lng].
     * Required for 2dsphere index enabling:
     *   • $near        → "reports within N km of my location"
     *   • $geoWithin   → "reports inside district boundary polygon"
     *   • $geoIntersects → cross-boundary analysis
     */
    geoLocation: {
      type:     geoLocationSchema,
      required: [true, 'geoLocation is required'],
    },

    // ── Report Content ────────────────────────────────────────────────────
    /**
     * User-selected disaster category — what the reporter believes is happening.
     * Officer-confirmed type is stored in the promoted DisasterEvent document.
     */
    disasterType: {
      type:     String,
      required: [true, 'disasterType is required'],
      enum:     { values: DISASTER_TYPES, message: 'Invalid disasterType: {VALUE}' },
    },

    /**
     * Verbatim text submitted by the reporter — IMMUTABLE after creation.
     *
     * WHY IMMUTABLE:
     *   1. Legal defensibility — courts may require the original submission.
     *   2. AI re-training — modified text poisons training datasets.
     *   3. Forensic analysis — even "corrected" text could be evidence.
     *
     * Officers append notes to verificationLog; rawText is never edited.
     */
    rawText: {
      type:      String,
      required:  [true, 'rawText is required'],
      trim:      true,
      minlength: [10, 'rawText must be at least 10 characters'],
      maxlength: [5000, 'rawText must not exceed 5000 characters'],
      immutable: true,
    },

    // ── AI Layer ──────────────────────────────────────────────────────────
    /**
     * Enrichment payload written by the async AI processing job post-creation.
     * Null until the job runs — callers must handle the null case gracefully.
     *
     * Extended design note: the schema is intentionally open (Mixed rawResponse)
     * so future model outputs (embeddings, structured JSON) can be stored
     * without a migration.  Add typed sub-fields as the AI integration matures.
     */
    aiProcessedData: {
      type:    aiProcessedDataSchema,
      default: null,
    },

    // ── Classification ────────────────────────────────────────────────────
    /**
     * Officer-confirmed severity.  Defaults to MEDIUM so unreviewed reports
     * surface above LOW-priority content in dashboards.
     * AI job may suggest an override; officer has final say.
     */
    severity: {
      type:     String,
      required: [true, 'severity is required'],
      enum:     { values: SEVERITY_LEVELS, message: 'severity must be LOW | MEDIUM | HIGH | CRITICAL' },
      default:  'MEDIUM',
    },

    // ── Status Lifecycle ──────────────────────────────────────────────────
    /**
     * FSM — valid transitions enforced by service layer, not schema:
     *
     *   PENDING ──► VERIFIED ──► ACTIONED
     *      │            │
     *      ├──► REJECTED (false alarm)
     *      └──► DUPLICATE
     *
     *   Any status ──► CLOSED (STATE_ADMIN force-close)
     */
    status: {
      type:    String,
      enum:    { values: REPORT_STATUSES, message: 'Invalid status: {VALUE}' },
      default: 'PENDING',
    },
    /**
     * Timestamp of the last status transition — maintained by the pre-save hook.
     * Enables cheap SLA range queries without unwinding verificationLog:
     *   db.reports.find({ status: 'PENDING', statusUpdatedAt: { $lt: cutoff } })
     */
    statusUpdatedAt: { type: Date, default: Date.now },

    // ── Media ─────────────────────────────────────────────────────────────
    /**
     * Photographic / video evidence attached by the reporter.
     * Binary data lives in cloud storage; only URLs are stored here.
     * Capped at 10 per report to bound document size.
     */
    images: {
      type:     [imageSchema],
      default:  [],
      validate: {
        validator: (arr) => arr.length <= 10,
        message:   'Maximum 10 images per report',
      },
    },

    // ── Verification & Activity Log ───────────────────────────────────────
    /**
     * Append-only ordered log of every officer action on this report.
     *
     * APPEND-ONLY CONTRACT: entries are inserted via $push atomically;
     * never modified or removed via $pull / findOneAndUpdate.
     *
     * Provides:
     *   • Full chain of custody independent of the AuditLog collection.
     *   • "Who touched this report and when?" without a separate query.
     *   • SLA analysis: time between PENDING → VERIFIED → ACTIONED.
     */
    verificationLog: {
      type:    [verificationEntrySchema],
      default: [],
    },

    // ── Assignment ────────────────────────────────────────────────────────
    /**
     * The officer currently responsible for triaging this report.
     * Nullable — unassigned until a BLOCK_OFFICER or above claims it.
     */
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User',    default: null },
    assignedAt: { type: Date,                                            default: null },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User',    default: null },

    // ── Promotion to DisasterEvent ────────────────────────────────────────
    /**
     * Set when status becomes ACTIONED — links this report to the Disaster
     * document it created or contributed to.
     */
    eventId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Disaster', default: null },
    promotedAt: { type: Date,                                            default: null },
    promotedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User',     default: null },

    // ── Duplicate link ────────────────────────────────────────────────────
    /** When status = DUPLICATE, points to the canonical report. */
    duplicateOfId: { type: mongoose.Schema.Types.ObjectId, ref: 'Report', default: null },

    // ── Extensibility ─────────────────────────────────────────────────────
    /**
     * Schema-free escape hatch for future integrations without migrations.
     * Examples: NDRF tracking IDs, IMD weather-alert refs, WhatsApp IDs,
     * IoT sensor payloads, NDMA declaration numbers.
     * NOT indexed — do not filter on meta fields in application code.
     */
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  {
    timestamps:            true,   // auto-manages createdAt + updatedAt
    versionKey:            '__v',  // required by optimisticConcurrency
    optimisticConcurrency: true,   // prevents concurrent-patch lost-update anomaly
  }
);

// ═══════════════════════════════════════════════════════════════════════════
//  INDEXES
//  ───────
//  Every index below has a documented query pattern proving it is used.
//  Unused indexes waste write throughput and working-set RAM — document all.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * 2dsphere — enables ALL MongoDB geospatial operators.
 *
 * sparse:true — documents without geoLocation (legacy rows if any) are
 * excluded from the index, keeping it lean and preventing null-coordinate
 * validation errors at index time.
 *
 * Required for: "Show reports within 10 km", "All reports inside Patna boundary".
 */
disasterReportSchema.index(
  { geoLocation: '2dsphere' },
  { sparse: true, name: 'idx_geoLocation_2dsphere' }
);

/**
 * Compound geo index for the primary geospatial dashboard query:
 *   "Active reports within X km, optionally filtered by district / severity"
 *
 * WHY A COMPOUND GEO INDEX?
 * ─────────────────────────
 * MongoDB can create compound indexes where one field uses the '2dsphere'
 * index type.  When the query filter contains BOTH a geospatial predicate
 * AND equality predicates on the other compound fields, MongoDB applies
 * the equality filters DURING the index scan (not as a post-filter on the
 * full result set).  This dramatically reduces the number of documents
 * brought into working set before the status / severity check fires.
 *
 * Without this index:  geo scan → materialise ALL nearby docs → filter
 * With    this index:  geo scan → skip CLOSED/REJECTED docs in-index → done
 *
 * Key order rationale:
 *   geoLocation  — must be declared as '2dsphere'; drives the geo scan
 *   status       — highest cardinality filter; culls CLOSED/REJECTED early
 *   district     — narrows to a single district when supplied
 *   severity     — further narrows to a severity tier
 *
 * Used by: Report.getNearby() aggregation  ($geoNear stage + query filter)
 */
disasterReportSchema.index(
  { geoLocation: '2dsphere', status: 1, district: 1, severity: -1 },
  { sparse: true, name: 'idx_geo_status_district_severity' }
);

/**
 * (district, status) — primary triage queue for DISTRICT_OFFICER.
 * Covers: db.reports.find({ district: 'Patna', status: 'PENDING' })
 */
disasterReportSchema.index(
  { district: 1, status: 1 },
  { name: 'idx_district_status' }
);

/**
 * (district, severity DESC, status) — "urgent PENDING reports" panel.
 * severity:-1 so the index naturally returns CRITICAL first without a sort.
 * Covers: db.reports.find({ district, severity: 'HIGH', status: 'PENDING' })
 */
disasterReportSchema.index(
  { district: 1, severity: -1, status: 1 },
  { name: 'idx_district_severity_status' }
);

/**
 * (block, status) — BLOCK_OFFICER's local triage queue.
 * Covers: db.reports.find({ block: 'Patna Sadar', status: 'PENDING' })
 */
disasterReportSchema.index(
  { block: 1, status: 1 },
  { name: 'idx_block_status' }
);

/**
 * (reporterId) — "My submitted reports" feed for CITIZEN / FIELD_OFFICER.
 * Covers: db.reports.find({ reporterId: <userId> }).sort({ createdAt: -1 })
 */
disasterReportSchema.index(
  { reporterId: 1 },
  { name: 'idx_reporterId' }
);

/**
 * (reporterRole, status) — "All FIELD_OFFICER reports awaiting review".
 * Covers: db.reports.find({ reporterRole: 'FIELD_OFFICER', status: 'PENDING' })
 */
disasterReportSchema.index(
  { reporterRole: 1, status: 1 },
  { name: 'idx_reporterRole_status' }
);

/**
 * (assignedTo) — sparse — "Reports assigned to me" officer inbox.
 * sparse:true — unassigned (null) documents are excluded, keeping it lean.
 * Covers: db.reports.find({ assignedTo: <officerId> })
 */
disasterReportSchema.index(
  { assignedTo: 1 },
  { sparse: true, name: 'idx_assignedTo' }
);

/**
 * (disasterType, district, status) — type-specific district dashboard.
 * Covers: db.reports.find({ disasterType: 'FLOOD', district: 'Vaishali', status: 'VERIFIED' })
 */
disasterReportSchema.index(
  { disasterType: 1, district: 1, status: 1 },
  { name: 'idx_disasterType_district_status' }
);

/**
 * (eventId) — sparse — "All reports linked to DisasterEvent X".
 * sparse:true — majority of documents (PENDING / REJECTED) have null eventId.
 * Covers: db.reports.find({ eventId: <disasterId> })
 */
disasterReportSchema.index(
  { eventId: 1 },
  { sparse: true, name: 'idx_eventId' }
);

/**
 * (createdAt DESC) — recent reports global feed and analytics.
 * Covers all paginated list queries sorted newest-first without equality filters.
 */
disasterReportSchema.index(
  { createdAt: -1 },
  { name: 'idx_createdAt_desc' }
);

/**
 * (block, createdAt DESC) — compound index for block-scoped surge detection.
 *
 * Used by reportSurge.service.js to count reports in consecutive 24-hour
 * windows for a specific block.  The equality prefix on `block` reduces the
 * createdAt range scan to a single geographic scope, making the aggregation
 * pipeline O(seconds) rather than O(full-collection).
 *
 * Covers:
 *   db.reports.aggregate([{ $match: { block: 'Danapur', createdAt: { $gte: t }, status: { $nin: [...] } } }])
 */
disasterReportSchema.index(
  { block: 1, createdAt: -1 },
  { name: 'idx_block_createdAt_surge' }
);

/**
 * (district, createdAt DESC) — compound index for district-scoped surge detection.
 *
 * Used by reportSurge.service.js when scope = 'DISTRICT'.  Mirrors the block
 * index above but at district granularity.
 *
 * Covers:
 *   db.reports.aggregate([{ $match: { district: 'Patna', createdAt: { $gte: t }, status: { $nin: [...] } } }])
 */
disasterReportSchema.index(
  { district: 1, createdAt: -1 },
  { name: 'idx_district_createdAt_surge' }
);

/**
 * (aiProcessedData.inputHash) — AI cache lookup and duplicate-report detection.
 *
 * Sparse: reports without AI processing (inputHash === null/undefined) are
 * excluded from the index, keeping its size proportional to the number of
 * actually-processed documents rather than the full collection.
 *
 * Use cases:
 *   1. Re-processing pipeline: find all reports sharing the same rawText hash
 *      so they can all be updated atomically when a cache entry is invalidated.
 *   2. Duplicate detection: query for existing reports with the same hash
 *      before accepting a new submission.
 *   3. Admin tooling: locate the stored result for a specific hash key without
 *      hitting the ai_cache collection.
 */
disasterReportSchema.index(
  { 'aiProcessedData.inputHash': 1 },
  { sparse: true, name: 'idx_ai_inputHash' }
);

/**
 * (district, status, promotedAt) — governance Metric 2: avgTimeToAction.
 *
 * Covers the getAvgTimeToAction aggregation pipeline Stage 1:
 *   db.reports.aggregate([{ $match: { district, status: 'ACTIONED', promotedAt: { $ne: null } } }])
 *
 * Without this index the query falls back to idx_district_status and applies
 * a post-scan filter on promotedAt, doubling the documents examined.
 * sparse:true — only ACTIONED reports have a non-null promotedAt, so roughly
 * 20–40% of the collection would be null-excluded without this flag.
 */
disasterReportSchema.index(
  { district: 1, status: 1, promotedAt: 1 },
  { sparse: true, name: 'idx_district_status_promotedAt' }
);

// ═══════════════════════════════════════════════════════════════════════════
//  HOOKS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Pre-save: keep statusUpdatedAt in sync with status changes.
 *
 * Storing statusUpdatedAt on the document enables cheap SLA range queries:
 *   "reports that have been PENDING for more than 24 hours"
 *   db.reports.find({ status: 'PENDING', statusUpdatedAt: { $lt: cutoff } })
 *
 * Without this, that query requires unwinding + filtering the verificationLog
 * array — two aggregation stages per document scanned.
 */
disasterReportSchema.pre('save', function preSaveHook(next) {
  if (this.isModified('status')) {
    this.statusUpdatedAt = new Date();
  }
  next();
});

// ═══════════════════════════════════════════════════════════════════════════
//  STATIC QUERY HELPERS
//  Pure query factories — no business logic, no side effects.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * All PENDING reports in a given district, most-severe and oldest-first.
 * Used by DISTRICT_OFFICER and BLOCK_OFFICER triage dashboards.
 *
 * @param   {string} district  District name string.
 * @returns {mongoose.Query}
 */
disasterReportSchema.statics.getPendingByDistrict = function getPendingByDistrict(district) {
  return this
    .find({ district, status: 'PENDING' })
    .sort({ severity: -1, createdAt: 1 })
    .populate('reporterId', 'name phone role')
    .populate('assignedTo',  'name role')
    .lean();
};

/**
 * All reports linked to a specific DisasterEvent, insertion-order.
 *
 * @param   {string|mongoose.Types.ObjectId} eventId
 * @returns {mongoose.Query}
 */
disasterReportSchema.statics.getByEvent = function getByEvent(eventId) {
  return this
    .find({ eventId })
    .sort({ createdAt: 1 })
    .populate('reporterId', 'name role')
    .lean();
};

/**
 * Stale PENDING reports — waiting longer than `thresholdMs` milliseconds.
 * Used by the SLA monitoring job to trigger escalation notifications.
 *
 * @param   {string} district     Scope to a specific district.
 * @param   {number} thresholdMs  Staleness threshold in milliseconds.
 * @returns {mongoose.Query}
 */
disasterReportSchema.statics.getStale = function getStale(district, thresholdMs) {
  const cutoff = new Date(Date.now() - thresholdMs);
  return this
    .find({ district, status: 'PENDING', statusUpdatedAt: { $lt: cutoff } })
    .sort({ statusUpdatedAt: 1 })
    .lean();
};

/**
 * Geospatial radius query — active reports within `radiusKm` kilometres.
 *
 * OPERATOR CHOICE: $geoNear aggregation stage
 * ───────────────────────────────────────────
 * $geoNear (aggregation) is preferred over the find-level $near operator
 * because it:
 *   1. Returns `distanceMetres` as a computed field in every document —
 *      callers can render "2.4 km away" without a second round-trip.
 *   2. Accepts a `query` sub-document that is applied INSIDE the geo scan,
 *      not as a post-filter — pairs with idx_geo_status_district_severity.
 *   3. Supports both minDistance and maxDistance in the same stage.
 *   4. Allows downstream $project / $limit stages in the same pipeline.
 *
 * ACTIVE STATUSES DEFINITION
 * ──────────────────────────
 * An "active" report is one that still represents an unresolved event:
 *   PENDING   — awaiting triage
 *   VERIFIED  — confirmed, awaiting response
 *   ACTIONED  — response committed, not yet closed
 *
 * CLOSED, REJECTED, and DUPLICATE are excluded because:
 *   CLOSED    — lifecycle officially over
 *   REJECTED  — false alarm; showing it would mislead
 *   DUPLICATE — canonical report already covers the event
 *
 * @param {object} params
 * @param {number}   params.lng         Longitude of the search centre.
 * @param {number}   params.lat         Latitude of the search centre.
 * @param {number}   [params.radiusKm=10]  Search radius in kilometres.
 * @param {number}   [params.minRadiusKm=0]  Inner exclusion radius (km).
 * @param {string}   [params.district]  Optional district equality filter.
 * @param {string}   [params.severity]  Optional severity equality filter.
 * @param {string[]} [params.statuses]  Override active-status whitelist.
 * @param {number}   [params.limit=50]  Max documents to return.
 * @returns {Promise<object[]>}  Plain objects with `distanceMetres` + `distanceKm`.
 */
const ACTIVE_STATUSES = Object.freeze(['PENDING', 'VERIFIED', 'ACTIONED']);

disasterReportSchema.statics.getNearby = function getNearby({
  lng,
  lat,
  radiusKm    = 10,
  minRadiusKm = 0,
  district,
  severity,
  statuses    = ACTIVE_STATUSES,
  limit       = 50,
}) {
  /*
   * Build the $geoNear `query` filter.
   *
   * This filter is evaluated DURING the 2dsphere index scan — not as a
   * post-filter on the result set.  Keep it tight: every equality predicate
   * here reduces the number of documents MongoDB loads into working set.
   */
  const geoNearFilter = {
    status: { $in: statuses },  // exclude CLOSED / REJECTED / DUPLICATE
    ...(district && { district }),
    ...(severity && { severity }),
  };

  return this.aggregate([
    /*
     * Stage 1 — $geoNear
     * ───────────────────
     * • MUST be the first stage in the pipeline.
     * • Uses idx_geo_status_district_severity (compound 2dsphere index).
     * • maxDistance / minDistance are in METRES (MongoDB GeoJSON is always SI).
     * • distanceField injects the computed distance into every document.
     * • spherical:true uses the WGS-84 earth model (correct for lat/lng coords).
     */
    {
      $geoNear: {
        near:          { type: 'Point', coordinates: [lng, lat] },
        distanceField: 'distanceMetres',
        maxDistance:   radiusKm    * 1_000,              // km → metres
        minDistance:   minRadiusKm * 1_000,
        spherical:     true,
        query:         geoNearFilter,
      },
    },

    /*
     * Stage 2 — $addFields
     * ────────────────────
     * Compute distanceKm (rounded to 2 dp) so the API response is
     * human-readable without floating-point noise on the client side.
     */
    {
      $addFields: {
        distanceKm: {
          $round: [{ $divide: ['$distanceMetres', 1_000] }, 2],
        },
      },
    },

    /*
     * Stage 3 — $limit
     * ─────────────────
     * Applied BEFORE $project to avoid projecting documents that will be
     * discarded.  $geoNear already returns results in ascending distance
     * order so the first `limit` documents are the closest ones.
     */
    { $limit: limit },

    /*
     * Stage 4 — $project
     * ───────────────────
     * Strip fields that are:
     *   • Large and irrelevant for map/list views (rawText, verificationLog)
     *   • Explicitly select:false on the schema (aiProcessedData.rawResponse)
     * Retain everything else so callers can render rich list rows.
     */
    {
      $project: {
        rawText:                        0,
        verificationLog:                0,
        'aiProcessedData.rawResponse':  0,
        'aiProcessedData.reasoning':    0,
        meta:                           0,
      },
    },
  ]);
};

// ═══════════════════════════════════════════════════════════════════════════
//  MODEL
// ═══════════════════════════════════════════════════════════════════════════
const Report = mongoose.model('Report', disasterReportSchema);

module.exports = Report;
