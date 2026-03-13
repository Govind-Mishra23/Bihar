'use strict';

// ─────────────────────────────────────────────────────────────────────────────
//  Unit tests — riskScoring.service.js
//
//  Run:  npx jest riskScoring.service --verbose
//
//  Coverage areas:
//    ✓ Happy path — default weights, all four alert levels
//    ✓ Boundary values (exact threshold edges)
//    ✓ Input clamping (values < 0, values > 100)
//    ✓ Breakdown detail object
//    ✓ Custom weights
//    ✓ Custom thresholds
//    ✓ createScorer() factory
//    ✓ Input validation errors
//    ✓ Weight validation errors
//    ✓ Threshold validation errors
// ─────────────────────────────────────────────────────────────────────────────

const {
  computeRiskScore,
  createScorer,
  DEFAULT_WEIGHTS,
  DEFAULT_THRESHOLDS,
  FACTOR_KEYS,
} = require('../services/riskScoring.service');

// ── Fixtures ──────────────────────────────────────────────────────────────────

/** All factors at 0  → riskScore = 0 (Low) */
const ALL_ZERO = {
  rainfallIndex:         0,
  citizenReportSurge:    0,
  resourceShortageLevel: 0,
  historicalFloodFactor: 0,
};

/** All factors at 100 → riskScore = 100 (Critical) */
const ALL_MAX = {
  rainfallIndex:         100,
  citizenReportSurge:    100,
  resourceShortageLevel: 100,
  historicalFloodFactor: 100,
};

/**
 * Build an inputs object that yields exactly `targetScore` under DEFAULT_WEIGHTS
 * by setting all four factors to the same value `x` such that:
 *   x × (0.40 + 0.30 + 0.20 + 0.10) = x × 1.0 = x
 * So `x = targetScore`.
 */
const makeUniformInputs = (x) => ({
  rainfallIndex:         x,
  citizenReportSurge:    x,
  resourceShortageLevel: x,
  historicalFloodFactor: x,
});

// ── Test suite ────────────────────────────────────────────────────────────────

describe('riskScoring.service — computeRiskScore()', () => {

  // ── Module shape ───────────────────────────────────────────────────────────
  describe('module exports', () => {
    it('exports computeRiskScore as a function', () => {
      expect(typeof computeRiskScore).toBe('function');
    });

    it('exports createScorer as a function', () => {
      expect(typeof createScorer).toBe('function');
    });

    it('exports FACTOR_KEYS with exactly 4 entries', () => {
      expect(FACTOR_KEYS).toHaveLength(4);
      expect(FACTOR_KEYS).toContain('rainfallIndex');
      expect(FACTOR_KEYS).toContain('citizenReportSurge');
      expect(FACTOR_KEYS).toContain('resourceShortageLevel');
      expect(FACTOR_KEYS).toContain('historicalFloodFactor');
    });

    it('DEFAULT_WEIGHTS sum to 1.0', () => {
      const total = Object.values(DEFAULT_WEIGHTS).reduce((a, b) => a + b, 0);
      expect(total).toBeCloseTo(1.0, 3);
    });
  });

  // ── Happy path — alert levels ──────────────────────────────────────────────
  describe('alert level mapping (default weights, uniform inputs)', () => {
    it('all-zero inputs → riskScore 0, alertLevel "Low"', () => {
      const { riskScore, alertLevel } = computeRiskScore(ALL_ZERO);
      expect(riskScore).toBe(0);
      expect(alertLevel).toBe('Low');
    });

    it('all-max inputs → riskScore 100, alertLevel "Critical"', () => {
      const { riskScore, alertLevel } = computeRiskScore(ALL_MAX);
      expect(riskScore).toBe(100);
      expect(alertLevel).toBe('Critical');
    });

    it('uniform 12 → alertLevel "Low"', () => {
      const { alertLevel } = computeRiskScore(makeUniformInputs(12));
      expect(alertLevel).toBe('Low');
    });

    it('uniform 37 → alertLevel "Moderate"', () => {
      const { alertLevel } = computeRiskScore(makeUniformInputs(37));
      expect(alertLevel).toBe('Moderate');
    });

    it('uniform 62 → alertLevel "High"', () => {
      const { alertLevel } = computeRiskScore(makeUniformInputs(62));
      expect(alertLevel).toBe('High');
    });

    it('uniform 88 → alertLevel "Critical"', () => {
      const { alertLevel } = computeRiskScore(makeUniformInputs(88));
      expect(alertLevel).toBe('Critical');
    });
  });

  // ── Exact threshold boundary values ───────────────────────────────────────
  describe('boundary values (exact threshold edges)', () => {
    // With uniform inputs x the riskScore === x, so we test exact edges.
    const cases = [
      { x: 24,  expected: 'Low'      },   // top of Low
      { x: 25,  expected: 'Moderate' },   // bottom of Moderate
      { x: 49,  expected: 'Moderate' },   // top of Moderate
      { x: 50,  expected: 'High'     },   // bottom of High
      { x: 74,  expected: 'High'     },   // top of High
      { x: 75,  expected: 'Critical' },   // bottom of Critical
    ];

    test.each(cases)(
      'riskScore $x → "$expected"',
      ({ x, expected }) => {
        const { riskScore, alertLevel } = computeRiskScore(makeUniformInputs(x));
        expect(riskScore).toBe(x);
        expect(alertLevel).toBe(expected);
      }
    );
  });

  // ── Weighted sum correctness ───────────────────────────────────────────────
  describe('weighted sum arithmetic', () => {
    it('computes correct weighted sum with default weights', () => {
      // Manual:
      //   82 × 0.40 = 32.80
      //   67 × 0.30 = 20.10
      //   45 × 0.20 =  9.00
      //   70 × 0.10 =  7.00
      //   total      = 68.90
      const { riskScore, alertLevel } = computeRiskScore({
        rainfallIndex:         82,
        citizenReportSurge:    67,
        resourceShortageLevel: 45,
        historicalFloodFactor: 70,
      });
      expect(riskScore).toBe(68.90);
      expect(alertLevel).toBe('High');
    });

    it('returns riskScore rounded to 2 decimal places', () => {
      const { riskScore } = computeRiskScore({
        rainfallIndex:         33,
        citizenReportSurge:    33,
        resourceShortageLevel: 33,
        historicalFloodFactor: 33,
      });
      // 33 × 1.0 = 33.00
      expect(riskScore).toBe(33);
      expect(String(riskScore)).not.toMatch(/\.\d{3}/);
    });
  });

  // ── Input clamping ─────────────────────────────────────────────────────────
  describe('input clamping', () => {
    it('clamps values below 0 to 0', () => {
      const { riskScore } = computeRiskScore({
        rainfallIndex:         -50,
        citizenReportSurge:    0,
        resourceShortageLevel: 0,
        historicalFloodFactor: 0,
      });
      expect(riskScore).toBe(0);
    });

    it('clamps values above 100 to 100', () => {
      const { riskScore } = computeRiskScore({
        rainfallIndex:         200,
        citizenReportSurge:    100,
        resourceShortageLevel: 100,
        historicalFloodFactor: 100,
      });
      expect(riskScore).toBe(100);
    });

    it('clamped breakdown shows original raw value', () => {
      const { breakdown } = computeRiskScore(
        { rainfallIndex: 150, citizenReportSurge: 0, resourceShortageLevel: 0, historicalFloodFactor: 0 },
        { includeBreakdown: true }
      );
      expect(breakdown.rainfallIndex.raw).toBe(150);
      expect(breakdown.rainfallIndex.clamped).toBe(100);
    });
  });

  // ── Breakdown detail ───────────────────────────────────────────────────────
  describe('breakdown option', () => {
    it('is absent by default', () => {
      const result = computeRiskScore(ALL_MAX);
      expect(result).not.toHaveProperty('breakdown');
    });

    it('is included when includeBreakdown: true', () => {
      const result = computeRiskScore(ALL_MAX, { includeBreakdown: true });
      expect(result).toHaveProperty('breakdown');
    });

    it('breakdown has all 4 factor keys', () => {
      const { breakdown } = computeRiskScore(ALL_MAX, { includeBreakdown: true });
      for (const key of FACTOR_KEYS) {
        expect(breakdown).toHaveProperty(key);
      }
    });

    it('contributions sum to riskScore', () => {
      const { riskScore, breakdown } = computeRiskScore(
        { rainfallIndex: 80, citizenReportSurge: 60, resourceShortageLevel: 40, historicalFloodFactor: 20 },
        { includeBreakdown: true }
      );
      const sumOfContributions = Object.values(breakdown)
        .reduce((s, f) => s + f.contribution, 0);
      expect(sumOfContributions).toBeCloseTo(riskScore, 2);
    });
  });

  // ── Custom weights ─────────────────────────────────────────────────────────
  describe('custom weights', () => {
    const evenWeights = {
      rainfallIndex:         0.25,
      citizenReportSurge:    0.25,
      resourceShortageLevel: 0.25,
      historicalFloodFactor: 0.25,
    };

    it('applies custom weights correctly', () => {
      // 80×0.25 + 60×0.25 + 40×0.25 + 20×0.25 = 50.00
      const { riskScore } = computeRiskScore(
        { rainfallIndex: 80, citizenReportSurge: 60, resourceShortageLevel: 40, historicalFloodFactor: 20 },
        { weights: evenWeights }
      );
      expect(riskScore).toBe(50);
    });

    it('heavy rainfall weight raises score for high rainfall input', () => {
      const heavyRain = {
        rainfallIndex:         0.70,
        citizenReportSurge:    0.10,
        resourceShortageLevel: 0.10,
        historicalFloodFactor: 0.10,
      };
      const inputs = { rainfallIndex: 100, citizenReportSurge: 0, resourceShortageLevel: 0, historicalFloodFactor: 0 };

      const defaultResult = computeRiskScore(inputs);
      const heavyResult   = computeRiskScore(inputs, { weights: heavyRain });

      expect(heavyResult.riskScore).toBeGreaterThan(defaultResult.riskScore);
    });
  });

  // ── Custom thresholds ──────────────────────────────────────────────────────
  describe('custom thresholds', () => {
    const strictThresholds = [
      { max: 10, level: 'Low'      },
      { max: 30, level: 'Moderate' },
      { max: 60, level: 'High'     },
      { max: 100, level: 'Critical' },
    ];

    it('applies custom thresholds', () => {
      const { alertLevel } = computeRiskScore(
        makeUniformInputs(25),
        { thresholds: strictThresholds }
      );
      // default: Moderate (25 ≤ 49) — strict: High (25 > 10, 25 ≤ 30)
      expect(alertLevel).toBe('Moderate');
    });

    it('score 11 is "Moderate" under strict thresholds', () => {
      const { alertLevel } = computeRiskScore(
        makeUniformInputs(11),
        { thresholds: strictThresholds }
      );
      expect(alertLevel).toBe('Moderate');
    });
  });

  // ── createScorer factory ───────────────────────────────────────────────────
  describe('createScorer()', () => {
    it('returns a function', () => {
      expect(typeof createScorer()).toBe('function');
    });

    it('bound scorer uses pre-configured options', () => {
      const evenScorer = createScorer({
        weights: {
          rainfallIndex: 0.25, citizenReportSurge: 0.25,
          resourceShortageLevel: 0.25, historicalFloodFactor: 0.25,
        },
      });
      // 80×0.25 + 80×0.25 + 80×0.25 + 80×0.25 = 80
      const { riskScore } = evenScorer(makeUniformInputs(80));
      expect(riskScore).toBe(80);
    });

    it('call-time options override factory options', () => {
      const scorer = createScorer({ includeBreakdown: false });
      const result = scorer(ALL_MAX, { includeBreakdown: true });
      expect(result).toHaveProperty('breakdown');
    });

    it('multiple scorer instances are independent', () => {
      const scorerA = createScorer({
        weights: { rainfallIndex: 0.70, citizenReportSurge: 0.10,
                   resourceShortageLevel: 0.10, historicalFloodFactor: 0.10 },
      });
      const scorerB = createScorer({
        weights: { rainfallIndex: 0.10, citizenReportSurge: 0.10,
                   resourceShortageLevel: 0.10, historicalFloodFactor: 0.70 },
      });
      const inputs = { rainfallIndex: 100, citizenReportSurge: 0, resourceShortageLevel: 0, historicalFloodFactor: 0 };
      expect(scorerA(inputs).riskScore).toBeGreaterThan(scorerB(inputs).riskScore);
    });
  });

  // ── Input validation errors ────────────────────────────────────────────────
  describe('input validation — TypeError', () => {
    it('throws if inputs is null', () => {
      expect(() => computeRiskScore(null)).toThrow(TypeError);
    });

    it('throws if inputs is a string', () => {
      expect(() => computeRiskScore('bad')).toThrow(TypeError);
    });

    it('throws if a required field is missing', () => {
      const { historicalFloodFactor: _omit, ...partial } = ALL_ZERO;
      expect(() => computeRiskScore(partial)).toThrow(/historicalFloodFactor/);
    });

    it('throws if a field is null', () => {
      expect(() => computeRiskScore({ ...ALL_ZERO, rainfallIndex: null })).toThrow(TypeError);
    });

    it('throws if a field is a string', () => {
      expect(() => computeRiskScore({ ...ALL_ZERO, citizenReportSurge: '50' })).toThrow(TypeError);
    });

    it('throws if a field is NaN', () => {
      expect(() => computeRiskScore({ ...ALL_ZERO, resourceShortageLevel: NaN })).toThrow(TypeError);
    });

    it('throws if a field is Infinity', () => {
      expect(() => computeRiskScore({ ...ALL_ZERO, historicalFloodFactor: Infinity })).toThrow(TypeError);
    });
  });

  // ── Weight validation errors ───────────────────────────────────────────────
  describe('weight validation — TypeError / RangeError', () => {
    it('throws RangeError if weights sum to > 1 + epsilon', () => {
      expect(() =>
        computeRiskScore(ALL_ZERO, {
          weights: { rainfallIndex: 0.40, citizenReportSurge: 0.30,
                     resourceShortageLevel: 0.25, historicalFloodFactor: 0.20 },
        })
      ).toThrow(RangeError);
    });

    it('throws RangeError if weights sum to < 1 - epsilon', () => {
      expect(() =>
        computeRiskScore(ALL_ZERO, {
          weights: { rainfallIndex: 0.20, citizenReportSurge: 0.20,
                     resourceShortageLevel: 0.20, historicalFloodFactor: 0.20 },
        })
      ).toThrow(RangeError);
    });

    it('throws TypeError if a weight is negative', () => {
      expect(() =>
        computeRiskScore(ALL_ZERO, {
          weights: { rainfallIndex: -0.10, citizenReportSurge: 0.40,
                     resourceShortageLevel: 0.40, historicalFloodFactor: 0.30 },
        })
      ).toThrow(TypeError);
    });

    it('throws TypeError if a weight is a string', () => {
      expect(() =>
        computeRiskScore(ALL_ZERO, {
          weights: { rainfallIndex: '0.35', citizenReportSurge: 0.25,
                     resourceShortageLevel: 0.20, historicalFloodFactor: 0.20 },
        })
      ).toThrow(TypeError);
    });
  });

  // ── Threshold validation errors ────────────────────────────────────────────
  describe('threshold validation — TypeError / RangeError', () => {
    it('throws TypeError if thresholds is not an array', () => {
      expect(() => computeRiskScore(ALL_ZERO, { thresholds: {} })).toThrow(TypeError);
    });

    it('throws TypeError if thresholds is empty', () => {
      expect(() => computeRiskScore(ALL_ZERO, { thresholds: [] })).toThrow(TypeError);
    });

    it('throws RangeError if thresholds are not in ascending order', () => {
      expect(() =>
        computeRiskScore(ALL_ZERO, {
          thresholds: [
            { max: 50, level: 'Low'  },
            { max: 30, level: 'High' },   // descending — invalid
          ],
        })
      ).toThrow(RangeError);
    });

    it('throws TypeError if a threshold level is an empty string', () => {
      expect(() =>
        computeRiskScore(ALL_ZERO, {
          thresholds: [{ max: 50, level: '' }, { max: 100, level: 'High' }],
        })
      ).toThrow(TypeError);
    });
  });
});
