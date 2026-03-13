'use strict';
/**
 * Report Validators  (Joi)
 * ──────────────────────────────────────────────────────────────────────────
 * Centralises all input shapes for the /reports routes.
 *
 * FIELD OWNERSHIP
 * ───────────────
 * These schemas validate ONLY what the CLIENT supplies.
 * Fields derived server-side are never accepted from the request:
 *
 *   reporterId   ← req.user._id         (auth middleware)
 *   reporterRole ← req.user.role        (auth middleware)
 *   district     ← req.user.districtId  (service layer)
 *   block        ← req.user.blockId     (service layer)
 *   status       ← 'PENDING'            (service default)
 *
 * Allowing clients to supply those fields would let a malicious actor
 * forge the reporter identity, bypass RBAC scoping, or skip the review queue.
 */

const Joi = require('joi');

/* ── Re-usable building blocks ───────────────────────────────────────────── */

/**
 * Validates a GeoJSON Point object.
 *
 * Expected shape:
 *   { type: "Point", coordinates: [longitude, latitude] }
 *
 * Coordinate ranges:
 *   longitude ∈ [-180, 180]
 *   latitude  ∈  [-90,  90]
 *
 * The `type` field is accepted but ignored (always stored as "Point").
 * Coordinates are passed as a 2-element array — [longitude, latitude]
 * NOT [latitude, longitude].  Longitude comes first: this is the GeoJSON
 * specification and is what MongoDB's 2dsphere index expects.
 */
const geoLocationSchema = Joi.object({
  type: Joi.string().valid('Point').default('Point'),
  coordinates: Joi.array()
    .items(Joi.number())
    .length(2)
    .custom((coords, helpers) => {
      const [lon, lat] = coords;
      if (lon < -180 || lon > 180) {
        return helpers.error('any.invalid', {
          message: 'coordinates[0] (longitude) must be in [-180, 180]',
        });
      }
      if (lat < -90 || lat > 90) {
        return helpers.error('any.invalid', {
          message: 'coordinates[1] (latitude) must be in [-90, 90]',
        });
      }
      return coords;
    })
    .required()
    .messages({
      'array.length': 'coordinates must contain exactly 2 elements: [longitude, latitude]',
    }),
}).required();

/** Image URL — must be an http(s) URL, max 1000 chars. */
const imageUrlSchema = Joi.object({
  url:     Joi.string().uri({ scheme: ['http', 'https'] }).max(1000).required(),
  caption: Joi.string().trim().max(200).optional(),
});

/* ── DISASTER_TYPES — keep in sync with Report.model.js ── */
const DISASTER_TYPES = [
  'FLOOD', 'EARTHQUAKE', 'CYCLONE', 'DROUGHT', 'FIRE',
  'LANDSLIDE', 'HEATWAVE', 'COLD_WAVE', 'EPIDEMIC',
  'LIGHTNING', 'BRIDGE_COLLAPSE', 'BUILDING_COLLAPSE', 'OTHER',
];

const SEVERITY_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

/* ── Schema: submit a new disaster report ────────────────────────────────── */
/**
 * POST /api/v1/reports
 *
 * Required:
 *   rawText       — verbatim description from the reporter (10–5000 chars)
 *   disasterType  — one of DISASTER_TYPES
 *   geoLocation   — GeoJSON Point with [longitude, latitude] coordinates
 *
 * Optional:
 *   severity      — reporter's perceived severity; defaults to MEDIUM
 *                   (officers may override during verification)
 *   images        — array of cloud-storage URLs, max 10 items
 */
const submitReport = Joi.object({
  rawText: Joi.string()
    .trim()
    .min(10)
    .max(5000)
    .required()
    .messages({
      'string.min':  'rawText must be at least 10 characters',
      'string.max':  'rawText must not exceed 5000 characters',
      'any.required':'rawText is required',
    }),

  disasterType: Joi.string()
    .valid(...DISASTER_TYPES)
    .required()
    .messages({
      'any.only':    `disasterType must be one of: ${DISASTER_TYPES.join(', ')}`,
      'any.required':'disasterType is required',
    }),

  geoLocation: geoLocationSchema,

  severity: Joi.string()
    .valid(...SEVERITY_LEVELS)
    .default('MEDIUM')
    .messages({
      'any.only': `severity must be one of: ${SEVERITY_LEVELS.join(', ')}`,
    }),

  /**
   * Citizen-supplied district / block — used as a fallback when the actor
   * (PUBLIC / VOLUNTEER) has no jurisdiction set on their profile.
   * Officers' jurisdiction always takes precedence (derived from req.user).
   */
  district: Joi.string().trim().min(1).max(100).optional(),
  block:    Joi.string().trim().min(1).max(100).optional(),

  images: Joi.array()
    .items(imageUrlSchema)
    .max(10)
    .default([])
    .messages({
      'array.max': 'Maximum 10 images per report',
    }),
});

/* ── Schema: update report status (officer triage) ───────────────────────── */
/**
 * PATCH /api/v1/reports/:id/status
 *
 * Officers use this to transition the report through the FSM.
 * Valid transitions are enforced by ReportService — the schema only validates
 * that the supplied value is a recognised status string.
 */
const REPORT_STATUSES = ['PENDING', 'VERIFIED', 'ACTIONED', 'CLOSED', 'REJECTED', 'DUPLICATE'];

const updateReportStatus = Joi.object({
  status: Joi.string()
    .valid(...REPORT_STATUSES)
    .required()
    .messages({
      'any.only':    `status must be one of: ${REPORT_STATUSES.join(', ')}`,
      'any.required':'status is required',
    }),

  note: Joi.string().trim().min(3).max(1000).optional().messages({
    'string.min': 'note must be at least 3 characters',
    'string.max': 'note must not exceed 1000 characters',
  }),

  /**
   * Required when transitioning to DUPLICATE — the canonical report's _id.
   * Joi .when() makes this conditional on the status value.
   */
  duplicateOfId: Joi.when('status', {
    is:   'DUPLICATE',
    then: Joi.string().hex().length(24).required().messages({
      'any.required': 'duplicateOfId is required when marking a report as DUPLICATE',
    }),
    otherwise: Joi.forbidden(),
  }),

  /**
   * Required when transitioning to ACTIONED — the DisasterEvent _id.
   */
  eventId: Joi.when('status', {
    is:   'ACTIONED',
    then: Joi.string().hex().length(24).required().messages({
      'any.required': 'eventId is required when actioning a report',
    }),
    otherwise: Joi.forbidden(),
  }),
});

/* ── Schema: list / filter reports ──────────────────────────────────────────
 * Officers use this against GET /api/v1/reports.
 * Scope filtering is applied by the service layer (district / block screw from
 * req.user), so clients cannot supply arbitrary districtId values to see
 * another district's data — the service overrides any client-supplied scope.
 */
const listReports = Joi.object({
  status:      Joi.string().valid(...REPORT_STATUSES).optional(),
  disasterType:Joi.string().valid(...DISASTER_TYPES).optional(),
  severity:    Joi.string().valid(...SEVERITY_LEVELS).optional(),
  assignedTo:  Joi.string().hex().length(24).optional(),
  page:        Joi.number().integer().min(1).default(1),
  limit:       Joi.number().integer().min(1).max(100).default(20),
  sortBy:      Joi.string().valid('createdAt', 'severity', 'statusUpdatedAt').default('createdAt'),
  order:       Joi.string().valid('asc', 'desc').default('desc'),
});

/* ── Schema: geospatial radius query ────────────────────────────────────────
 * GET /api/v1/reports/nearby
 *
 * Required: lat, lng       (the centre point of the search circle)
 * Optional: radiusKm       (default 10, max 100 — enforced in service)
 *           minRadiusKm    (inner exclusion radius, useful for donut queries)
 *           district       (overridden server-side for non-STATE_ADMIN actors)
 *           severity       (filter to a single tier)
 *           limit          (max documents in response, default 50, max 100)
 */
const nearbyReports = Joi.object({
  lat: Joi.number()
    .min(-90).max(90)
    .required()
    .messages({
      'number.min':  'lat must be ≥ −90',
      'number.max':  'lat must be ≤ 90',
      'any.required':'lat is required',
    }),

  lng: Joi.number()
    .min(-180).max(180)
    .required()
    .messages({
      'number.min':  'lng must be ≥ −180',
      'number.max':  'lng must be ≤ 180',
      'any.required':'lng is required',
    }),

  radiusKm: Joi.number()
    .min(0.1)
    .max(100)
    .default(10)
    .messages({
      'number.min': 'radiusKm must be at least 0.1 km',
      'number.max': 'radiusKm cannot exceed 100 km',
    }),

  minRadiusKm: Joi.number()
    .min(0)
    .default(0)
    .when('radiusKm', {
      is:       Joi.number().greater(0),
      then:     Joi.number().less(Joi.ref('radiusKm')).messages({
        'number.less': 'minRadiusKm must be less than radiusKm',
      }),
    }),

  severity: Joi.string()
    .valid(...SEVERITY_LEVELS)
    .optional()
    .messages({ 'any.only': `severity must be one of: ${SEVERITY_LEVELS.join(', ')}` }),

  district: Joi.string().trim().optional(),

  limit: Joi.number()
    .integer()
    .min(1)
    .max(100)
    .default(50),
});

module.exports = { submitReport, updateReportStatus, listReports, nearbyReports };
