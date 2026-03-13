'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — Report Surge Detection Service
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  PURPOSE
 *  ───────
 *  Detects abnormal spikes in citizen disaster-report submissions for a given
 *  geographic scope (BLOCK or DISTRICT) by comparing two consecutive 24-hour
 *  windows.  The result is a 0–100 surgeIndex that feeds directly into the
 *  `citizenReportSurge` input of the weighted risk-scoring formula:
 *
 *    riskScore = (0.40 × rainfallIndex)
 *              + (0.30 × citizenReportSurge)  ← this service produces this
 *              + (0.20 × resourceShortageLevel)
 *              + (0.10 × historicalFloodFactor)
 *
 *  ALGORITHM OVERVIEW
 *  ──────────────────
 *
 *    ─── 48 hours ago ──── 24 hours ago ──── now ───►
 *    │◄───── PREVIOUS window ─────►│◄── CURRENT window ──►│
 *
 *    1. Run ONE aggregation with a 48h $match window.
 *    2. Tag each document as 'current' or 'previous' via $addFields + $cond.
 *    3. $group → two counts in a single DB round-trip.
 *    4. Compute surgeRatio  = currentCount / previousCount.
 *    5. Map to surgeIndex   = clamp( ln(surgeRatio) / ln(MAX_SURGE_RATIO) × 100, 0, 100 ).
 *    6. Map to surgeLevel   = NONE | LOW | MODERATE | HIGH | CRITICAL.
 *
 *  INDEX STRATEGY
 *  ──────────────
 *  The $match stage uses two new compound indexes added to Report.model.js:
 *
 *    idx_block_createdAt_surge    (block,    createdAt: -1)
 *    idx_district_createdAt_surge (district, createdAt: -1)
 *
 *  With the block/district-prefix equality predicate, MongoDB first narrows
 *  to a single geographic scope in the index, then does a range scan only on
 *  the ~48h slice — far more selective than scanning the full createdAt index.
 *
 *  LOGARITHMIC INDEX SCALE
 *  ───────────────────────
 *  Linear scales over-penalise small surges and under-penalise large ones.
 *  A logarithmic scale gives operationally meaningful resolution:
 *
 *    surgeRatio  │ percentageChange │ surgeIndex (MAX=5)
 *    ────────────┼──────────────────┼──────────────────
 *       0.8      │         −20 %    │   0   (NONE)
 *       1.0      │           0 %    │   0   (NONE)
 *       1.5      │         +50 %    │  24   (LOW)
 *       2.0      │        +100 %    │  43   (MODERATE)
 *       3.0      │        +200 %    │  68   (HIGH)
 *       4.0      │        +300 %    │  86   (CRITICAL)
 *       5.0      │        +400 %    │ 100   (CRITICAL)
 *
 *  LOW-VOLUME GUARD
 *  ────────────────
 *  When previousCount < MIN_BASELINE (3 reports), the ratio-based formula
 *  would produce artefactual surges (e.g., 0→1 looks like "infinite surge").
 *  In that regime the service instead uses an absolute-count index:
 *
 *    surgeIndex = clamp( currentCount / MAX_ABS_CURRENT × 50, 0, 50 )
 *
 *  The cap at 50 prevents a cold-start scope (no history yet) from ever
 *  triggering a CRITICAL alert.
 *
 *  NOISE EXCLUSION
 *  ───────────────
 *  REJECTED and DUPLICATE reports are excluded from both windows.
 *  These statuses indicate false alarms and data-entry errors, not genuine
 *  citizen signal.  Including them would dampen legitimate surges (more
 *  rejections dilute the count) and create ghost surges (a batch rejection
 *  of old duplicates would look like a previous-window spike).
 *
 *  BATCH API
 *  ─────────
 *  computeSurgeMulti(scopes) runs all scopes concurrently via Promise.all,
 *  returning a map of scopeId → result.  Designed for the cron job that
 *  refreshes risk scores for all active blocks in parallel.
 *
 *  USAGE EXAMPLE
 *  ─────────────
 *
 *    const svc = require('./reportSurge.service');
 *
 *    // Single scope
 *    const result = await svc.computeSurge('BLOCK', 'Danapur');
 *    console.log(result.surgeIndex);   // 0–100
 *    console.log(result.surgeLevel);   // 'NONE' | 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL'
 *
 *    // Multiple scopes concurrently
 *    const map = await svc.computeSurgeMulti([
 *      { scope: 'BLOCK', scopeId: 'Danapur'  },
 *      { scope: 'BLOCK', scopeId: 'Maner'    },
 *      { scope: 'DISTRICT', scopeId: 'Patna' },
 *    ]);
 *    map['Danapur'].surgeIndex;
 *
 *  OUTPUT CONTRACT
 *  ───────────────
 *  {
 *    scope             : 'BLOCK' | 'DISTRICT',
 *    scopeId           : string,
 *    window: {
 *      current  : { from: Date, to: Date, count: number },
 *      previous : { from: Date, to: Date, count: number },
 *    },
 *    percentageChange  : number | null,   // null when previousCount = 0
 *    surgeRatio        : number | null,   // null when previousCount = 0
 *    surgeIndex        : number,          // [0–100], integer
 *    surgeLevel        : string,          // NONE | LOW | MODERATE | HIGH | CRITICAL
 *    isLowVolume       : boolean,         // true when previousCount < MIN_BASELINE
 *    computedAt        : Date,
 *  }
 */

const Report = require('../models/Report.model');
const logger = require('../utils/logger');

// ─────────────────────────────────────────────────────────────────────────────
//  CONFIGURATION CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────

/** Size of each comparison window in milliseconds. */
const WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Saturation point for the logarithmic index scale.
 *
 * A surgeRatio of MAX_SURGE_RATIO maps to surgeIndex = 100.
 * Choose a value that reflects the worst operationally credible spike:
 *   5× = 400% increase in reports over 24 hours → index saturates at 100.
 *
 * Using 5 instead of 10 gives better resolution in the 1.5×–4× range,
 * which covers the vast majority of real surge events.
 */
const MAX_SURGE_RATIO = 5;

/**
 * Minimum previous-window count needed before the ratio-based formula fires.
 *
 * Below this threshold the absolute-count formula is used instead.
 * A value of 3 means: if fewer than 3 reports arrived in the prior 24h,
 * the scope is considered "cold" and receives the low-volume treatment.
 */
const MIN_BASELINE = 3;

/**
 * Denominator in the low-volume absolute-count formula.
 *
 * currentCount / MAX_ABS_CURRENT × 50 = surgeIndex (capped at 50).
 * 50 reports in 24h from a cold scope → index = 50 (HIGH boundary).
 */
const MAX_ABS_CURRENT = 50;

/**
 * Report statuses that represent noise, not genuine citizen signal.
 * Excluded from BOTH windows.
 */
const EXCLUDED_STATUSES = Object.freeze(['REJECTED', 'DUPLICATE']);

const VALID_SCOPES = Object.freeze(['BLOCK', 'DISTRICT']);

/**
 * Alert-level thresholds for surgeIndex (ascending, first match wins).
 *
 * Boundary values:
 *   0        → NONE      (no surge or decrease)
 *   1–24     → LOW       (minor uptick, worth watching)
 *   25–49    → MODERATE  (~50%–100% increase)
 *   50–74    → HIGH      (~100%–300% increase)
 *   75–100   → CRITICAL  (≥ 300% increase)
 */
const SURGE_THRESHOLDS = Object.freeze([
  { max: 0,   level: 'NONE'     },
  { max: 24,  level: 'LOW'      },
  { max: 49,  level: 'MODERATE' },
  { max: 74,  level: 'HIGH'     },
  { max: 100, level: 'CRITICAL' },
]);

// ─────────────────────────────────────────────────────────────────────────────
//  PURE HELPERS  (exported for unit testing)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Map a surgeIndex value to a human-readable surge level.
 *
 * @param   {number} index  Integer [0–100].
 * @returns {string}
 */
function resolveSurgeLevel(index) {
  for (const { max, level } of SURGE_THRESHOLDS) {
    if (index <= max) return level;
  }
  return 'CRITICAL';
}

/**
 * Convert a ratio (currentCount / previousCount) to a 0–100 integer index
 * using a logarithmic scale.
 *
 * Formula:
 *   surgeIndex = clamp( ln(ratio) / ln(MAX_SURGE_RATIO) × 100, 0, 100 )
 *
 * Properties:
 *   • ratio < 1     → 0    (decrease, no surge)
 *   • ratio = 1     → 0    (stable, no change)
 *   • ratio = 2     → 43   (doubling / +100%)
 *   • ratio = 3     → 68   (+200%)
 *   • ratio ≥ MAX   → 100  (saturated)
 *
 * @param   {number} ratio  currentCount / previousCount, must be > 0.
 * @returns {number}         Integer [0–100].
 */
function ratioToIndex(ratio) {
  if (ratio <= 1) return 0;
  const raw = (Math.log(ratio) / Math.log(MAX_SURGE_RATIO)) * 100;
  return Math.min(100, Math.max(0, Math.round(raw)));
}

/**
 * Compute a surge index when the previous window had too few reports
 * for ratio-based arithmetic to be meaningful.
 *
 * Uses the absolute current count, capped at 50 (half of the max index)
 * to prevent cold-start scopes from generating false CRITICAL alerts.
 *
 * @param   {number} currentCount  Reports in the current 24h window.
 * @returns {number}               Integer [0–50].
 */
function absoluteCountIndex(currentCount) {
  if (currentCount <= 0) return 0;
  return Math.min(50, Math.round((currentCount / MAX_ABS_CURRENT) * 50));
}

// ─────────────────────────────────────────────────────────────────────────────
//  INPUT VALIDATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @throws {TypeError}
 */
function validateInputs(scope, scopeId) {
  if (!VALID_SCOPES.includes(scope)) {
    throw new TypeError(
      `computeSurge: scope must be "BLOCK" or "DISTRICT", received "${scope}"`
    );
  }
  if (!scopeId || typeof scopeId !== 'string' || !scopeId.trim()) {
    throw new TypeError('computeSurge: scopeId must be a non-empty string');
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  AGGREGATION PIPELINE
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build the MongoDB aggregation pipeline for surge detection.
 *
 * Single round-trip design:
 *
 *   Stage 1 — $match
 *     Restricts the collection scan to documents within the last 48 hours
 *     for the given scope, excluding noise statuses.  This stage uses the
 *     compound index (block|district, createdAt) — see Report.model.js.
 *
 *   Stage 2 — $addFields
 *     Tags each surviving document as 'current' (≥ 24h ago) or 'previous'
 *     (< 24h ago) using a $cond expression.  Single document pass; no extra
 *     collection scan.
 *
 *   Stage 3 — $group
 *     Counts documents per window tag.  At most two output documents.
 *
 *   Stage 4 — $project
 *     Cleans the grouping key into a readable field name.
 *
 * @param {'BLOCK'|'DISTRICT'} scope
 * @param {string} scopeId
 * @param {Date}   windowStart   48 h ago — outer boundary of "previous" window
 * @param {Date}   periodStart   24 h ago — boundary between windows
 * @param {Date}   now
 * @returns {Array}  Aggregation pipeline array
 */
function buildPipeline(scope, scopeId, windowStart, periodStart, now) {
  const scopeFilter = scope === 'BLOCK'
    ? { block:    scopeId.trim() }
    : { district: scopeId.trim() };

  return [
    // ── Stage 1: Narrow the scan to 48h window + scope + valid statuses ──
    // Uses compound index: idx_block_createdAt_surge / idx_district_createdAt_surge
    // Equality prefix (block|district) → range scan on createdAt within scope.
    {
      $match: {
        ...scopeFilter,
        createdAt: { $gte: windowStart, $lte: now },
        status:    { $nin: [...EXCLUDED_STATUSES] },
      },
    },

    // ── Stage 2: Tag each document with its window bucket ─────────────────
    // $addFields + $cond is a single projection pass — no second scan.
    {
      $addFields: {
        _surgeWindow: {
          $cond: {
            if:   { $gte: ['$createdAt', periodStart] },
            then: 'current',
            else: 'previous',
          },
        },
      },
    },

    // ── Stage 3: Count by window ──────────────────────────────────────────
    {
      $group: {
        _id:   '$_surgeWindow',
        count: { $sum: 1 },
      },
    },

    // ── Stage 4: Clean projection ─────────────────────────────────────────
    {
      $project: {
        _id:    0,
        window: '$_id',
        count:  1,
      },
    },
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
//  PUBLIC API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Detect citizen report surge for a single geographic scope.
 *
 * Compares report counts in the last 24 hours against the preceding 24 hours
 * and returns a 0–100 surgeIndex suitable for feeding into the weighted
 * risk-scoring formula as `citizenReportSurge`.
 *
 * @param {'BLOCK'|'DISTRICT'} scope     Geographic granularity.
 * @param {string}             scopeId   Block name or district name string.
 * @param {object}             [opts]
 * @param {Date}               [opts.referenceTime]  Override "now" (for testing
 *                                       / backfill). Defaults to new Date().
 *
 * @returns {Promise<object>}  See OUTPUT CONTRACT at the top of this file.
 * @throws  {TypeError}        For invalid scope or scopeId.
 *
 * @example
 * const result = await computeSurge('BLOCK', 'Danapur');
 * // result.surgeIndex  → e.g. 43
 * // result.surgeLevel  → 'MODERATE'
 * // result.window.current.count   → 28
 * // result.window.previous.count  → 13
 * // result.percentageChange       → 115.38
 */
async function computeSurge(scope, scopeId, opts = {}) {
  validateInputs(scope, scopeId);

  const now         = opts.referenceTime instanceof Date ? opts.referenceTime : new Date();
  const periodStart = new Date(now.getTime() - WINDOW_MS);       // 24 h ago
  const windowStart = new Date(now.getTime() - WINDOW_MS * 2);   // 48 h ago

  const startMs  = Date.now();
  const pipeline = buildPipeline(scope, scopeId, windowStart, periodStart, now);
  const rows     = await Report.aggregate(pipeline).exec();
  logger.debug(
    `[ReportSurge] ${scope}:${scopeId.trim()} — aggregation ${Date.now() - startMs}ms`
  );

  // ── Extract counts from aggregation result ─────────────────────────────
  let currentCount  = 0;
  let previousCount = 0;
  for (const row of rows) {
    if (row.window === 'current')  currentCount  = row.count;
    if (row.window === 'previous') previousCount = row.count;
  }

  // ── Compute index ──────────────────────────────────────────────────────
  const isLowVolume = previousCount < MIN_BASELINE;
  let surgeIndex       = 0;
  let surgeRatio       = null;
  let percentageChange = null;

  if (isLowVolume) {
    // Not enough history to trust the ratio — use absolute-count formula.
    // percentageChange and surgeRatio are still computed when possible for
    // diagnostic purposes, but DO NOT influence surgeIndex.
    surgeIndex = absoluteCountIndex(currentCount);

    if (previousCount > 0) {
      surgeRatio       = +(currentCount / previousCount).toFixed(4);
      percentageChange = +((surgeRatio - 1) * 100).toFixed(2);
    }
    // If previousCount === 0, both remain null (ratio is undefined).

  } else {
    // Normal path: ratio-based logarithmic index.
    surgeRatio       = +(currentCount / previousCount).toFixed(4);
    percentageChange = +((surgeRatio - 1) * 100).toFixed(2);
    surgeIndex       = ratioToIndex(surgeRatio);
  }

  const result = {
    scope,
    scopeId:  scopeId.trim(),
    window: {
      current:  { from: periodStart, to: now,         count: currentCount  },
      previous: { from: windowStart, to: periodStart, count: previousCount },
    },
    percentageChange,
    surgeRatio,
    surgeIndex,
    surgeLevel:  resolveSurgeLevel(surgeIndex),
    isLowVolume,
    computedAt:  now,
  };

  logger.info(
    `[ReportSurge] ${scope}:${scopeId.trim()} → ` +
    `prev=${previousCount} curr=${currentCount} ` +
    `idx=${surgeIndex} lvl=${result.surgeLevel}` +
    (isLowVolume ? ' [low-volume]' : '')
  );

  return result;
}

/**
 * Compute surge for multiple scopes concurrently.
 *
 * All scopes are processed in parallel via Promise.all — ideal for the
 * cron job that refreshes risk scores for all active blocks simultaneously.
 *
 * Individual scope failures are caught and returned as error objects rather
 * than rejecting the whole batch, so one bad scopeId doesn't abort others.
 *
 * @param {Array<{ scope: string, scopeId: string }>} scopes
 * @param {object} [opts]  Shared options passed to each computeSurge call.
 * @returns {Promise<Record<string, object>>}
 *   A map of scopeId → result object (or error object on failure).
 *
 * @example
 * const map = await computeSurgeMulti([
 *   { scope: 'BLOCK',    scopeId: 'Danapur'   },
 *   { scope: 'BLOCK',    scopeId: 'Maner'     },
 *   { scope: 'DISTRICT', scopeId: 'Patna'     },
 * ]);
 * const danRes = map['Danapur'];   // standard result object
 * if (danRes.error) console.error(danRes.error);
 * else console.log(danRes.surgeIndex);
 */
async function computeSurgeMulti(scopes, opts = {}) {
  if (!Array.isArray(scopes) || scopes.length === 0) {
    throw new TypeError('computeSurgeMulti: scopes must be a non-empty array');
  }

  const results = await Promise.all(
    scopes.map(async ({ scope, scopeId }) => {
      try {
        const result = await computeSurge(scope, scopeId, opts);
        return { scopeId: scopeId.trim(), result };
      } catch (err) {
        logger.warn(`[ReportSurge] Batch failure for ${scope}:${scopeId} — ${err.message}`);
        return {
          scopeId: typeof scopeId === 'string' ? scopeId.trim() : String(scopeId),
          result: { error: err.message, surgeIndex: 0, surgeLevel: 'NONE' },
        };
      }
    })
  );

  return Object.fromEntries(results.map(({ scopeId, result }) => [scopeId, result]));
}

// ─────────────────────────────────────────────────────────────────────────────
//  EXPORTS
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  /* Primary API */
  computeSurge,
  computeSurgeMulti,

  /* Exposed for unit testing */
  buildPipeline,
  ratioToIndex,
  absoluteCountIndex,
  resolveSurgeLevel,
  validateInputs,

  /* Constants (for tests and consumers) */
  WINDOW_MS,
  MAX_SURGE_RATIO,
  MIN_BASELINE,
  MAX_ABS_CURRENT,
  EXCLUDED_STATUSES,
  SURGE_THRESHOLDS,
};
