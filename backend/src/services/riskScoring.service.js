'use strict';

// ─────────────────────────────────────────────────────────────────────────────
//  Risk Scoring Service  —  Pure / Stateless
//  Bihar Disaster Intelligence & Response System (BDIRS)
//
//  NO database calls.  NO side-effects.  Fully synchronous.
//
//  Input contract
//  ─────────────────────────────────────────────────────────────────────────
//  All four factor values are expected in the range [0, 100].
//  Out-of-range values are silently clamped, not rejected, so callers can
//  pass raw sensor readings without pre-processing.
//
//  Formula
//  ─────────────────────────────────────────────────────────────────────────
//  riskScore = Σ ( factorValue[i] × weight[i] )
//
//  Because every factor ∈ [0,100] and weights sum to 1.0 the result is
//  naturally in [0,100] — no secondary normalisation is required.
// ─────────────────────────────────────────────────────────────────────────────

/** Canonical ordered list of expected factor keys. */
const FACTOR_KEYS = Object.freeze([
  'rainfallIndex',
  'citizenReportSurge',
  'resourceShortageLevel',
  'historicalFloodFactor',
]);

/**
 * Default weight for each factor (must sum to 1.0 ± 0.001).
 *
 * Rationale
 * ──────────────────────────────────────────────────────────────────────────
 *  rainfallIndex        40 %  Primary hydro-meteorological hazard driver.
 *  citizenReportSurge   30 %  Real-time ground-truth demand signal.
 *  resourceShortage     20 %  Response-capacity constraint.
 *  historicalFlood      10 %  Long-run vulnerability / recurrence baseline.
 *
 * Formula
 * ──────────────────────────────────────────────────────────────────────────
 *  riskScore = (0.40 × rainfallIndex)
 *            + (0.30 × citizenReportSurge)
 *            + (0.20 × resourceShortageLevel)
 *            + (0.10 × historicalFloodFactor)
 *
 * Override via `options.weights` in computeRiskScore() or createScorer().
 */
const DEFAULT_WEIGHTS = Object.freeze({
  rainfallIndex:         0.40,
  citizenReportSurge:    0.30,
  resourceShortageLevel: 0.20,
  historicalFloodFactor: 0.10,
});

/**
 * Default alert-level thresholds.
 * Brackets are evaluated in ascending order; the first bracket whose
 * `max >= riskScore` wins.
 *
 * Override via `options.thresholds` — never mutate this constant.
 *
 * @type {ReadonlyArray<{ max: number, level: string }>}
 */
const DEFAULT_THRESHOLDS = Object.freeze([
  { max: 24,  level: 'Low'      },
  { max: 49,  level: 'Moderate' },
  { max: 74,  level: 'High'     },
  { max: 100, level: 'Critical' },
]);

/** Floating-point tolerance used when validating weight sums. */
const WEIGHT_SUM_EPSILON = 0.001;

// ── Private helpers ───────────────────────────────────────────────────────────

/** Clamp `val` to the closed interval [lo, hi]. */
const clamp = (val, lo, hi) => Math.min(hi, Math.max(lo, val));

/**
 * Walk the threshold table (must be ascending by `max`) and return the
 * `level` string of the first bracket that covers `score`.
 *
 * @param {number}                                score
 * @param {Array<{ max: number, level: string }>} thresholds
 * @returns {string}
 */
const resolveAlertLevel = (score, thresholds) => {
  for (const bracket of thresholds) {
    if (score <= bracket.max) return bracket.level;
  }
  return thresholds[thresholds.length - 1].level;   // defensive fallback
};

// ── Validation helpers (throw on invalid args) ────────────────────────────────

/**
 * Ensure each FACTOR_KEY is present, finite, and in range.
 * Returns a new object with all values clamped to [0, 100].
 *
 * @param {Record<string, unknown>} inputs
 * @returns {Record<string, number>}
 * @throws {TypeError}
 */
const validateAndClamp = (inputs) => {
  if (inputs === null || typeof inputs !== 'object') {
    throw new TypeError('computeRiskScore: `inputs` must be a plain object.');
  }

  const out = {};
  for (const key of FACTOR_KEYS) {
    const val = inputs[key];
    if (val === undefined || val === null) {
      throw new TypeError(`computeRiskScore: missing required field "${key}".`);
    }
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new TypeError(
        `computeRiskScore: "${key}" must be a finite number (got ${JSON.stringify(val)}).`
      );
    }
    out[key] = clamp(val, 0, 100);
  }
  return out;
};

/**
 * Ensure every FACTOR_KEY has a non-negative finite weight and that the
 * weights sum to 1.0 within WEIGHT_SUM_EPSILON.
 *
 * @param {Record<string, number>} weights
 * @throws {TypeError | RangeError}
 */
const validateWeights = (weights) => {
  let total = 0;
  for (const key of FACTOR_KEYS) {
    const w = weights[key];
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) {
      throw new TypeError(
        `computeRiskScore: weight for "${key}" must be a non-negative finite number.`
      );
    }
    total += w;
  }
  if (Math.abs(total - 1.0) > WEIGHT_SUM_EPSILON) {
    throw new RangeError(
      `computeRiskScore: weights must sum to 1.0 (±${WEIGHT_SUM_EPSILON}), got ${total.toFixed(6)}.`
    );
  }
};

/**
 * Ensure `thresholds` is a non-empty array of `{ max, level }` objects
 * sorted in strictly ascending order.
 *
 * @param {Array<{ max: number, level: string }>} thresholds
 * @throws {TypeError | RangeError}
 */
const validateThresholds = (thresholds) => {
  if (!Array.isArray(thresholds) || thresholds.length === 0) {
    throw new TypeError('computeRiskScore: `thresholds` must be a non-empty array.');
  }
  let prev = -Infinity;
  for (let i = 0; i < thresholds.length; i++) {
    const t = thresholds[i];
    if (typeof t.max !== 'number' || !Number.isFinite(t.max) || t.max <= prev) {
      throw new RangeError(
        `computeRiskScore: thresholds[${i}].max must be a finite number greater than the previous entry.`
      );
    }
    if (typeof t.level !== 'string' || t.level.trim() === '') {
      throw new TypeError(`computeRiskScore: thresholds[${i}].level must be a non-empty string.`);
    }
    prev = t.max;
  }
};

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Compute a composite risk score for a disaster scenario.
 *
 * @param {object} inputs
 * @param {number} inputs.rainfallIndex         Rainfall intensity index   [0-100]
 * @param {number} inputs.citizenReportSurge    Citizen report surge index [0-100]
 * @param {number} inputs.resourceShortageLevel Resource shortage level    [0-100]
 * @param {number} inputs.historicalFloodFactor Historical flood risk      [0-100]
 *
 * @param {object}  [options]
 * @param {object}  [options.weights]              Custom weight map (must sum to 1.0).
 * @param {Array}   [options.thresholds]           Custom alert-level threshold table.
 * @param {boolean} [options.includeBreakdown]     Attach per-factor contribution detail.
 *
 * @returns {{
 *   riskScore:  number,
 *   alertLevel: string,
 *   breakdown?: Record<string, {
 *     raw: number, clamped: number, weight: number, contribution: number
 *   }>
 * }}
 *
 * @throws {TypeError  } for missing/non-numeric inputs or malformed config.
 * @throws {RangeError } when weights don't sum to 1 or thresholds aren't ascending.
 *
 * @example
 * const result = computeRiskScore({
 *   rainfallIndex:         82,
 *   citizenReportSurge:    67,
 *   resourceShortageLevel: 45,
 *   historicalFloodFactor: 70,
 * });
 * // → { riskScore: 68.90, alertLevel: 'High' }
 */
const computeRiskScore = (inputs, options = {}) => {
  // ── 1. Resolve configuration ─────────────────────────────────────────
  const weights          = options.weights    ? { ...options.weights }  : DEFAULT_WEIGHTS;
  const thresholds       = options.thresholds ? [...options.thresholds] : DEFAULT_THRESHOLDS;
  const includeBreakdown = options.includeBreakdown === true;

  // ── 2. Validate configuration ─────────────────────────────────────────
  validateWeights(weights);
  validateThresholds(thresholds);

  // ── 3. Validate and clamp inputs ──────────────────────────────────────
  const clamped = validateAndClamp(inputs);

  // ── 4. Weighted sum ───────────────────────────────────────────────────
  let rawScore = 0;
  const breakdown = {};

  for (const key of FACTOR_KEYS) {
    const contribution = clamped[key] * weights[key];
    rawScore += contribution;

    if (includeBreakdown) {
      breakdown[key] = {
        raw:          inputs[key],
        clamped:      clamped[key],
        weight:       weights[key],
        contribution: +contribution.toFixed(4),
      };
    }
  }

  // ── 5. Round and resolve alert level ─────────────────────────────────
  const riskScore  = +rawScore.toFixed(2);
  const alertLevel = resolveAlertLevel(riskScore, thresholds);

  const result = { riskScore, alertLevel };
  if (includeBreakdown) result.breakdown = breakdown;
  return result;
};

/**
 * Factory — returns a scorer function pre-bound to a fixed set of options
 * (weights, thresholds, etc.) so callers don't repeat config on every call.
 *
 * Per-call `callOptions` are merged on top and take precedence.
 *
 * @param {object} defaultOptions  Same shape as `options` in computeRiskScore.
 * @returns {(inputs: object, callOptions?: object) => ReturnType<computeRiskScore>}
 *
 * @example
 * // District authority uses heavier weight on historical data.
 * const districtScorer = createScorer({
 *   weights: {
 *     rainfallIndex:         0.30,
 *     citizenReportSurge:    0.25,
 *     resourceShortageLevel: 0.20,
 *     historicalFloodFactor: 0.25,
 *   },
 * });
 *
 * districtScorer({
 *   rainfallIndex: 90, citizenReportSurge: 80,
 *   resourceShortageLevel: 50, historicalFloodFactor: 70,
 * });
 * // → { riskScore: 74.50, alertLevel: 'High' }
 */
const createScorer = (defaultOptions = {}) =>
  (inputs, callOptions = {}) =>
    computeRiskScore(inputs, { ...defaultOptions, ...callOptions });

module.exports = {
  computeRiskScore,
  createScorer,
  DEFAULT_WEIGHTS,
  DEFAULT_THRESHOLDS,
  FACTOR_KEYS,
};
