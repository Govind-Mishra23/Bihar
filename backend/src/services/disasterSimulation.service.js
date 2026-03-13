'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — Disaster Impact Simulation Service
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  PURPOSE
 *  ───────
 *  Answer "what-if" policy questions against a known district baseline:
 *
 *    "If rainfall increases by 20 index points and we lose 15% of rescue
 *     capacity, what would the risk score become — and would the alert level
 *     change?"
 *
 *  This service is a PURE LOGIC LAYER.  It contains:
 *    • No database reads or writes
 *    • No network I/O
 *    • No global mutable state
 *    • No hardcoded district names
 *
 *  It delegates all scoring arithmetic to `riskScoring.service.js`, so if
 *  the weights or thresholds in that engine change, simulations automatically
 *  reflect the updated formula without any changes here.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *  ALGORITHM OVERVIEW
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  For a single simulation run:
 *
 *    1. BASELINE  — score the unmodified district inputs.
 *    2. APPLY CHANGES — transform each factor by its change descriptor:
 *         delta      →  newValue = base  + delta
 *         multiplier →  newValue = base  × multiplier
 *         absolute   →  newValue = absolute (direct override)
 *         (unspecified factors are left at their baseline values)
 *       All results are clamped to [0, 100] before scoring (handled by
 *       computeRiskScore internally — deltas that push a factor beyond
 *       the natural range are allowed as simulation inputs and will be
 *       clamped, which is noted in the explanation).
 *    3. SIMULATED SCORE — run computeRiskScore with breakdown on the
 *       transformed inputs.
 *    4. FACTOR TABLE — for every factor, record:
 *         baseValue, simulatedValue, rawDelta, clampedDelta,
 *         contributionDelta (change in weighted contribution)
 *    5. EXPLANATION — generate a plain-English narrative that mentions:
 *         • Which factors changed and by how much
 *         • Whether any change was clamped
 *         • The baseline vs simulated riskScore and alertLevel
 *         • A one-line policy recommendation
 *
 *  For multi-scenario comparison (simulateMultiple):
 *    • Each named scenario is run independently through the single-run path.
 *    • Results are returned as an array sorted by simulated riskScore DESC,
 *      so the most dangerous scenario always appears first.
 *    • A comparison table is appended showing the ranking.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *  INPUT CONTRACT  (single run)
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  simulateImpact({
 *    // Required — snapshot of the four risk-scoring factor values [0–100]
 *    baseInputs: {
 *      rainfallIndex:         number,
 *      citizenReportSurge:    number,
 *      resourceShortageLevel: number,
 *      historicalFloodFactor: number,
 *    },
 *
 *    // Required — at least one factor change must be specified
 *    // Each factor accepts ONE of: delta | multiplier | absolute
 *    changes: {
 *      rainfallIndex?:         ChangeDescriptor,
 *      citizenReportSurge?:    ChangeDescriptor,
 *      resourceShortageLevel?: ChangeDescriptor,
 *      historicalFloodFactor?: ChangeDescriptor,
 *    },
 *
 *    // Optional
 *    scenarioName?: string,     // label for output (default: "Unnamed Scenario")
 *    weights?:      object,     // custom scoring weights (forwarded to computeRiskScore)
 *    thresholds?:   Array,      // custom alert thresholds (forwarded)
 *  })
 *
 *  ChangeDescriptor (exactly one key):
 *    { delta:      number }   — add this to the base value
 *    { multiplier: number }   — multiply the base value by this factor
 *    { absolute:   number }   — replace the base value entirely
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *  OUTPUT CONTRACT  (single run)
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  {
 *    scenarioName: string,
 *
 *    baseline: {
 *      inputs:     Record<string, number>,   // original base values
 *      riskScore:  number,
 *      alertLevel: string,
 *      breakdown:  Record<string, { raw, clamped, weight, contribution }>,
 *    },
 *
 *    simulated: {
 *      inputs:     Record<string, number>,   // post-change values (before clamping)
 *      riskScore:  number,
 *      alertLevel: string,
 *      breakdown:  Record<string, { raw, clamped, weight, contribution }>,
 *    },
 *
 *    delta: {
 *      riskScore:          number,   // simulated − baseline (positive = more dangerous)
 *      riskScorePct:       number,   // delta as % of baseline score (null if baseline=0)
 *      alertLevelChanged:  boolean,
 *      direction:          'INCREASE' | 'DECREASE' | 'UNCHANGED',
 *      severity:           'negligible' | 'minor' | 'moderate' | 'major' | 'severe',
 *    },
 *
 *    factorChanges: [
 *      {
 *        factor:            string,
 *        changeType:        'delta' | 'multiplier' | 'absolute' | 'unchanged',
 *        baseValue:         number,
 *        simulatedRaw:      number,   // requested value before clamping
 *        simulatedClamped:  number,   // value actually used in scoring
 *        wasClamped:        boolean,
 *        contributionDelta: number,   // change in weighted contribution to riskScore
 *      },
 *    ],
 *
 *    explanation:  string,   // plain-English narrative
 *    computedAt:   string,   // ISO 8601
 *  }
 */

const {
  computeRiskScore,
  DEFAULT_WEIGHTS,
  DEFAULT_THRESHOLDS,
  FACTOR_KEYS,
} = require('./riskScoring.service');

// ─────────────────────────────────────────────────────────────────────────────
//  CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────

/** Magnitude thresholds for delta severity classification (absolute riskScore diff). */
const DELTA_SEVERITY = Object.freeze([
  { max: 2,   label: 'negligible' },
  { max: 5,   label: 'minor'      },
  { max: 15,  label: 'moderate'   },
  { max: 30,  label: 'major'      },
  { max: Infinity, label: 'severe' },
]);

/** Human-readable labels for change types used in explanation text. */
const CHANGE_TYPE_LABEL = Object.freeze({
  delta:      'shifted by',
  multiplier: 'multiplied by',
  absolute:   'set to',
  unchanged:  '(unchanged)',
});

/** Factor key → friendly display label for explanation text. */
const FACTOR_LABELS = Object.freeze({
  rainfallIndex:         'rainfall index',
  citizenReportSurge:    'citizen report surge',
  resourceShortageLevel: 'resource shortage level',
  historicalFloodFactor: 'historical flood factor',
});

// ─────────────────────────────────────────────────────────────────────────────
//  PURE HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Round to N decimal places.
 * @param {number} v
 * @param {number} [dp=2]
 */
function round(v, dp = 2) {
  const f = Math.pow(10, dp);
  return Math.round(v * f) / f;
}

/**
 * Clamp a value to [0, 100].
 * @param {number} v
 */
function clamp100(v) {
  return Math.min(100, Math.max(0, v));
}

/**
 * Resolve a severity label from the DELTA_SEVERITY table.
 * @param {number} absDelta  Absolute value of the riskScore change.
 */
function resolveDeltaSeverity(absDelta) {
  for (const tier of DELTA_SEVERITY) {
    if (absDelta <= tier.max) return tier.label;
  }
  return 'severe';
}

/**
 * Apply a ChangeDescriptor to a base value and return the raw (pre-clamp)
 * simulated value.
 *
 * @param {number} base
 * @param {{ delta?: number, multiplier?: number, absolute?: number }} descriptor
 * @returns {number}  Raw (may be outside [0,100]).
 */
function applyChange(base, descriptor) {
  if (Object.prototype.hasOwnProperty.call(descriptor, 'delta')) {
    return base + descriptor.delta;
  }
  if (Object.prototype.hasOwnProperty.call(descriptor, 'multiplier')) {
    return base * descriptor.multiplier;
  }
  if (Object.prototype.hasOwnProperty.call(descriptor, 'absolute')) {
    return descriptor.absolute;
  }
  // Should not reach here if validation passed.
  return base;
}

/**
 * Determine the ChangeDescriptor type key.
 * @param {object} descriptor
 * @returns {'delta'|'multiplier'|'absolute'|'unchanged'}
 */
function changeType(descriptor) {
  if (!descriptor) return 'unchanged';
  if (Object.prototype.hasOwnProperty.call(descriptor, 'delta'))      return 'delta';
  if (Object.prototype.hasOwnProperty.call(descriptor, 'multiplier')) return 'multiplier';
  if (Object.prototype.hasOwnProperty.call(descriptor, 'absolute'))   return 'absolute';
  return 'unchanged';
}

// ─────────────────────────────────────────────────────────────────────────────
//  INPUT VALIDATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Validate `baseInputs` — all four FACTOR_KEYS must be present and finite.
 * (computeRiskScore will do its own clamping and deeper checks.)
 *
 * @throws {TypeError | RangeError}
 */
function validateBaseInputs(baseInputs) {
  if (!baseInputs || typeof baseInputs !== 'object') {
    throw new TypeError('simulateImpact: baseInputs must be an object');
  }
  for (const key of FACTOR_KEYS) {
    const v = baseInputs[key];
    if (v === undefined || v === null) {
      throw new TypeError(`simulateImpact: baseInputs.${key} is required`);
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new TypeError(
        `simulateImpact: baseInputs.${key} must be a finite number (got ${JSON.stringify(v)})`
      );
    }
    if (v < 0 || v > 100) {
      throw new RangeError(
        `simulateImpact: baseInputs.${key} must be in [0, 100] (got ${v})`
      );
    }
  }
}

/**
 * Validate `changes` — each key must be a known factor, and each descriptor
 * must supply exactly one of: delta | multiplier | absolute.
 *
 * @throws {TypeError | RangeError}
 */
function validateChanges(changes) {
  if (!changes || typeof changes !== 'object') {
    throw new TypeError('simulateImpact: changes must be an object');
  }
  const keys = Object.keys(changes);
  if (keys.length === 0) {
    throw new RangeError(
      'simulateImpact: changes must specify at least one factor to modify'
    );
  }
  for (const key of keys) {
    if (!FACTOR_KEYS.includes(key)) {
      throw new TypeError(
        `simulateImpact: unknown factor key "${key}" in changes`
      );
    }
    const d = changes[key];
    if (!d || typeof d !== 'object') {
      throw new TypeError(
        `simulateImpact: changes.${key} must be a ChangeDescriptor object`
      );
    }
    const descriptorKeys = ['delta', 'multiplier', 'absolute'].filter(
      (k) => Object.prototype.hasOwnProperty.call(d, k)
    );
    if (descriptorKeys.length === 0) {
      throw new TypeError(
        `simulateImpact: changes.${key} must have one of: delta, multiplier, absolute`
      );
    }
    if (descriptorKeys.length > 1) {
      throw new TypeError(
        `simulateImpact: changes.${key} must have exactly one of: delta, multiplier, absolute ` +
        `(found ${descriptorKeys.join(', ')})`
      );
    }
    const val = d[descriptorKeys[0]];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new TypeError(
        `simulateImpact: changes.${key}.${descriptorKeys[0]} must be a finite number`
      );
    }
    if (descriptorKeys[0] === 'multiplier' && val < 0) {
      throw new RangeError(
        `simulateImpact: changes.${key}.multiplier must be ≥ 0 (got ${val})`
      );
    }
    if (descriptorKeys[0] === 'absolute' && (val < 0 || val > 100)) {
      throw new RangeError(
        `simulateImpact: changes.${key}.absolute must be in [0, 100] (got ${val})`
      );
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  EXPLANATION GENERATOR
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build a plain-English narrative for a single simulation result.
 *
 * @param {object} params
 * @param {string} params.scenarioName
 * @param {object} params.baseline
 * @param {object} params.simulated
 * @param {object} params.delta
 * @param {Array}  params.factorChanges
 * @param {object} params.changes        original change descriptors
 * @returns {string}
 */
function buildExplanation({ scenarioName, baseline, simulated, delta, factorChanges, changes }) {
  const lines = [];

  // ── Header ─────────────────────────────────────────────────────────────
  lines.push(
    `Scenario "${scenarioName}": ` +
    `Baseline risk score is ${baseline.riskScore} (${baseline.alertLevel} alert). ` +
    `After the hypothetical changes, the simulated score is ` +
    `${simulated.riskScore} (${simulated.alertLevel} alert).`
  );

  // ── Score delta sentence ────────────────────────────────────────────────
  const absD = Math.abs(delta.riskScore);
  const dir  = delta.direction === 'INCREASE' ? 'increases' : delta.direction === 'DECREASE' ? 'decreases' : 'remains unchanged';
  if (delta.direction !== 'UNCHANGED') {
    lines.push(
      `The risk score ${dir} by ${absD} points ` +
      `(${delta.riskScorePct !== null ? Math.abs(delta.riskScorePct) + '% ' : ''}` +
      `${delta.direction === 'INCREASE' ? 'higher' : 'lower'}, ` +
      `a ${delta.severity} change).`
    );
  } else {
    lines.push(`The risk score remains unchanged at ${baseline.riskScore} — the changes cancel out.`);
  }

  // ── Alert level change sentence ─────────────────────────────────────────
  if (delta.alertLevelChanged) {
    lines.push(
      `Alert level escalates from ${baseline.alertLevel} to ${simulated.alertLevel}.`
    );
  } else {
    lines.push(`Alert level remains at ${simulated.alertLevel}.`);
  }

  // ── Per-factor detail ───────────────────────────────────────────────────
  const changedFactors = factorChanges.filter((fc) => fc.changeType !== 'unchanged');
  if (changedFactors.length > 0) {
    lines.push('Factor-level breakdown:');
    for (const fc of changedFactors) {
      const label  = FACTOR_LABELS[fc.factor];
      const ctDesc = CHANGE_TYPE_LABEL[fc.changeType];
      const d      = changes[fc.factor];

      let changeStr;
      if (fc.changeType === 'delta') {
        changeStr = `${d.delta >= 0 ? '+' : ''}${d.delta}`;
      } else if (fc.changeType === 'multiplier') {
        changeStr = `${d.multiplier}×`;
      } else {
        changeStr = String(d.absolute);
      }

      let detail =
        `  • ${label} ${ctDesc} ${changeStr}: ` +
        `${fc.baseValue} → ${fc.simulatedClamped}` +
        (fc.wasClamped ? ` (clamped from ${fc.simulatedRaw})` : '') +
        `. Contribution change: ${fc.contributionDelta >= 0 ? '+' : ''}${fc.contributionDelta}.`;

      lines.push(detail);
    }
  }

  // ── Clamp warnings ──────────────────────────────────────────────────────
  const clamped = factorChanges.filter((fc) => fc.wasClamped);
  if (clamped.length > 0) {
    const names = clamped.map((fc) => FACTOR_LABELS[fc.factor]).join(', ');
    lines.push(
      `Note: ${names} hit the [0, 100] boundary and were clamped — ` +
      `the actual impact may be underestimated if the real scenario falls outside this range.`
    );
  }

  // ── Dominant driver ─────────────────────────────────────────────────────
  if (changedFactors.length > 0) {
    const dominant = [...changedFactors].sort(
      (a, b) => Math.abs(b.contributionDelta) - Math.abs(a.contributionDelta)
    )[0];
    lines.push(
      `Primary driver: ${FACTOR_LABELS[dominant.factor]} ` +
      `(contribution delta ${dominant.contributionDelta >= 0 ? '+' : ''}${dominant.contributionDelta}).`
    );
  }

  // ── Policy recommendation ───────────────────────────────────────────────
  if (delta.direction === 'INCREASE' && delta.severity !== 'negligible') {
    const highestImpactFactor = [...factorChanges]
      .filter((fc) => fc.contributionDelta > 0)
      .sort((a, b) => b.contributionDelta - a.contributionDelta)[0];

    if (highestImpactFactor) {
      lines.push(
        `Recommendation: Prioritise intervention on ${FACTOR_LABELS[highestImpactFactor.factor]} ` +
        `to prevent the ${simulated.alertLevel.toLowerCase()} alert conditions from materialising.`
      );
    }
  } else if (delta.direction === 'DECREASE' || delta.severity === 'negligible') {
    lines.push(
      `Recommendation: The scenario does not materially worsen conditions. ` +
      `Maintain current response protocols.`
    );
  }

  return lines.join(' ');
}

// ─────────────────────────────────────────────────────────────────────────────
//  CORE SINGLE-SCENARIO LOGIC
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Internal — run one simulation scenario.  Input is already validated.
 *
 * @param {object} baseInputs     Validated FACTOR_KEYS object.
 * @param {object} changes        Validated change descriptors.
 * @param {string} scenarioName
 * @param {object} scorerOptions  { weights?, thresholds? } forwarded to computeRiskScore.
 * @returns {object}              Full single-scenario result.
 */
function runScenario(baseInputs, changes, scenarioName, scorerOptions) {
  const opts = { ...scorerOptions, includeBreakdown: true };

  // ── Baseline ─────────────────────────────────────────────────────────────
  const baseline = computeRiskScore(baseInputs, opts);
  const baselineResult = {
    inputs:     { ...baseInputs },
    riskScore:  baseline.riskScore,
    alertLevel: baseline.alertLevel,
    breakdown:  baseline.breakdown,
  };

  // ── Build simulated inputs ─────────────────────────────────────────────
  const simulatedRawInputs   = {};   // pre-clamp
  const simulatedInputs      = {};   // clamped (fed to scorer)
  const factorChanges        = [];

  const weights = opts.weights || DEFAULT_WEIGHTS;

  for (const key of FACTOR_KEYS) {
    const base       = baseInputs[key];
    const descriptor = changes[key] || null;
    const ct         = changeType(descriptor);

    let rawVal;
    if (descriptor) {
      rawVal = applyChange(base, descriptor);
    } else {
      rawVal = base;
    }

    const clampedVal = round(clamp100(rawVal), 4);
    simulatedRawInputs[key] = round(rawVal, 4);
    simulatedInputs[key]    = clampedVal;

    const baseContribution      = round(base        * (weights[key] || 0), 4);
    const simulatedContribution = round(clampedVal  * (weights[key] || 0), 4);

    factorChanges.push({
      factor:            key,
      changeType:        ct,
      baseValue:         base,
      simulatedRaw:      round(rawVal, 4),
      simulatedClamped:  clampedVal,
      wasClamped:        rawVal !== clampedVal,
      contributionDelta: round(simulatedContribution - baseContribution, 4),
    });
  }

  // ── Simulated score ───────────────────────────────────────────────────
  const simulated = computeRiskScore(simulatedInputs, opts);
  const simulatedResult = {
    inputs:     simulatedRawInputs,    // expose pre-clamp for transparency
    riskScore:  simulated.riskScore,
    alertLevel: simulated.alertLevel,
    breakdown:  simulated.breakdown,
  };

  // ── Delta ─────────────────────────────────────────────────────────────
  const scoreDelta = round(simulated.riskScore - baseline.riskScore, 2);
  const direction  = scoreDelta > 0 ? 'INCREASE' : scoreDelta < 0 ? 'DECREASE' : 'UNCHANGED';
  const deltaResult = {
    riskScore:         scoreDelta,
    riskScorePct:      baseline.riskScore !== 0
      ? round((scoreDelta / baseline.riskScore) * 100, 2)
      : null,
    alertLevelChanged: simulated.alertLevel !== baseline.alertLevel,
    direction,
    severity:          resolveDeltaSeverity(Math.abs(scoreDelta)),
  };

  // ── Explanation ───────────────────────────────────────────────────────
  const explanation = buildExplanation({
    scenarioName,
    baseline:     baselineResult,
    simulated:    simulatedResult,
    delta:        deltaResult,
    factorChanges,
    changes,
  });

  return {
    scenarioName,
    baseline:     baselineResult,
    simulated:    simulatedResult,
    delta:        deltaResult,
    factorChanges,
    explanation,
    computedAt:   new Date().toISOString(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  PUBLIC API — Single scenario
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Simulate the impact of hypothetical factor changes on a district's risk score.
 *
 * This function is entirely stateless.  Calling it twice with identical
 * arguments (excluding `computedAt`) produces identical output.
 *
 * @param {object}  params
 * @param {object}  params.baseInputs     Current factor snapshot.  All four
 *                                        FACTOR_KEYS required.  Values [0–100].
 * @param {object}  params.changes        At least one ChangeDescriptor.
 * @param {string}  [params.scenarioName] Label for this simulation run.
 * @param {object}  [params.weights]      Custom scoring weights.
 * @param {Array}   [params.thresholds]   Custom alert thresholds.
 *
 * @returns {object}  See OUTPUT CONTRACT at top of file.
 * @throws  {TypeError | RangeError}
 *
 * @example
 * const result = simulateImpact({
 *   baseInputs: {
 *     rainfallIndex:         55,
 *     citizenReportSurge:    40,
 *     resourceShortageLevel: 30,
 *     historicalFloodFactor: 60,
 *   },
 *   changes: {
 *     rainfallIndex:         { delta: +25 },   // heavy rainfall event
 *     resourceShortageLevel: { delta: +20 },   // supplies depleted
 *   },
 *   scenarioName: 'Heavy Rain + Supply Shortage',
 * });
 * result.simulated.riskScore;   // → e.g. 80.00
 * result.delta.alertLevelChanged; // → true
 */
function simulateImpact(params) {
  const {
    baseInputs,
    changes,
    scenarioName   = 'Unnamed Scenario',
    weights,
    thresholds,
  } = params || {};

  validateBaseInputs(baseInputs);
  validateChanges(changes);

  const scorerOptions = {};
  if (weights)    scorerOptions.weights    = weights;
  if (thresholds) scorerOptions.thresholds = thresholds;

  return runScenario(baseInputs, changes, scenarioName, scorerOptions);
}

// ─────────────────────────────────────────────────────────────────────────────
//  PUBLIC API — Multi-scenario comparison
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Run multiple named scenarios against the same baseline and return a ranked
 * comparison.
 *
 * Scenarios that fail validation are returned as error objects rather than
 * crashing the entire batch.
 *
 * @param {object} params
 * @param {object} params.baseInputs        Shared baseline for all scenarios.
 * @param {Array}  params.scenarios         Non-empty array of scenario descriptors:
 *   [
 *     {
 *       name:    string,
 *       changes: object,   // same shape as single-run `changes`
 *     },
 *     ...
 *   ]
 * @param {object} [params.weights]         Shared custom weights.
 * @param {Array}  [params.thresholds]      Shared custom thresholds.
 *
 * @returns {{
 *   baselineRiskScore:  number,
 *   baselineAlertLevel: string,
 *   results:            Array,   // sorted by simulated riskScore DESC
 *   comparison:         Array,   // ranked summary table
 *   computedAt:         string,
 * }}
 *
 * @example
 * const { results, comparison } = simulateMultiple({
 *   baseInputs: { rainfallIndex: 55, citizenReportSurge: 40,
 *                 resourceShortageLevel: 30, historicalFloodFactor: 60 },
 *   scenarios: [
 *     { name: 'Mild Rain',  changes: { rainfallIndex: { delta: +10 } } },
 *     { name: 'Flood Risk', changes: { rainfallIndex: { delta: +40 },
 *                                      resourceShortageLevel: { delta: +25 } } },
 *   ],
 * });
 * comparison[0].scenarioName;   // → most dangerous scenario name
 */
function simulateMultiple(params) {
  const {
    baseInputs,
    scenarios,
    weights,
    thresholds,
  } = params || {};

  // Validate shared baseline
  validateBaseInputs(baseInputs);

  if (!Array.isArray(scenarios) || scenarios.length === 0) {
    throw new TypeError('simulateMultiple: scenarios must be a non-empty array');
  }

  const scorerOptions = {};
  if (weights)    scorerOptions.weights    = weights;
  if (thresholds) scorerOptions.thresholds = thresholds;

  // Run the baseline once for metadata
  const baselineScore = computeRiskScore(baseInputs, scorerOptions);

  // Run all scenarios (capture per-scenario errors)
  const results = scenarios.map(({ name, changes }) => {
    try {
      validateChanges(changes);
      return runScenario(baseInputs, changes, name || 'Unnamed', scorerOptions);
    } catch (err) {
      return {
        scenarioName: name || 'Unnamed',
        error:        err.message,
        simulated:    { riskScore: null, alertLevel: null },
        delta:        { riskScore: null, direction: 'ERROR' },
      };
    }
  });

  // Sort valid results by simulated riskScore DESC, errors go last
  results.sort((a, b) => {
    if (a.error && b.error) return 0;
    if (a.error) return  1;
    if (b.error) return -1;
    return (b.simulated.riskScore || 0) - (a.simulated.riskScore || 0);
  });

  // Build comparison table
  const comparison = results.map((r, i) => ({
    rank:           i + 1,
    scenarioName:   r.scenarioName,
    riskScore:      r.error ? null : r.simulated.riskScore,
    alertLevel:     r.error ? null : r.simulated.alertLevel,
    riskDelta:      r.error ? null : r.delta.riskScore,
    direction:      r.error ? 'ERROR' : r.delta.direction,
    severity:       r.error ? null : r.delta.severity,
    alertChanged:   r.error ? null : r.delta.alertLevelChanged,
    error:          r.error || null,
  }));

  return {
    baselineRiskScore:  baselineScore.riskScore,
    baselineAlertLevel: baselineScore.alertLevel,
    results,
    comparison,
    computedAt: new Date().toISOString(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  EXPORTS
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  /* Primary API */
  simulateImpact,
  simulateMultiple,

  /* Exposed for unit testing */
  applyChange,
  changeType,
  resolveDeltaSeverity,
  buildExplanation,
  validateBaseInputs,
  validateChanges,

  /* Constants */
  DELTA_SEVERITY,
  FACTOR_LABELS,
};
