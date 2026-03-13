'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  reportSurge.service.test.js  — unit tests for the Report Surge Detection
 *  Service (reportSurge.service.js)
 *
 *  Coverage: 7 suites / ~90 test cases
 *
 *  Strategy
 *  ────────
 *  • Report.aggregate is mocked — no real MongoDB connection required.
 *  • All date arithmetic uses a fixed `referenceTime` so tests are
 *    deterministic regardless of when they run.
 *  • Pure helper functions (ratioToIndex, resolveSurgeLevel, etc.) are
 *    tested as black-box functions with boundary values.
 *  • computeSurge is tested end-to-end with controlled aggregate responses.
 *  • computeSurgeMulti is tested for concurrency, error isolation, and
 *    edge cases (empty scopes, single scope, duplicate keys).
 *
 *  Mocking architecture
 *  ────────────────────
 *  jest.mock('../models/Report.model') replaces the entire module with a
 *  jest.fn stub:
 *
 *    Report.aggregate = jest.fn().mockReturnValue({ exec: jest.fn() })
 *
 *  This matches the service's `Report.aggregate(pipeline).exec()` call chain.
 * ════════════════════════════════════════════════════════════════════════════
 */

// ── Stub env vars before any require loads config/env.js ────────────────────
process.env.MONGO_URI          = 'mongodb://localhost/test';
process.env.JWT_SECRET         = 'a'.repeat(64);
process.env.JWT_REFRESH_SECRET = 'b'.repeat(64);

// ── Silence the logger so test output stays clean ────────────────────────────
jest.mock('../utils/logger', () => ({
  info:  jest.fn(),
  debug: jest.fn(),
  warn:  jest.fn(),
  error: jest.fn(),
}));

jest.mock('../models/Report.model', () => ({
  aggregate: jest.fn(),
}));

const Report = require('../models/Report.model');

const {
  computeSurge,
  computeSurgeMulti,
  buildPipeline,
  ratioToIndex,
  absoluteCountIndex,
  resolveSurgeLevel,
  validateInputs,
  /* constants */
  WINDOW_MS,
  MAX_SURGE_RATIO,
  MIN_BASELINE,
  MAX_ABS_CURRENT,
  EXCLUDED_STATUSES,
  SURGE_THRESHOLDS,
} = require('../services/reportSurge.service');

// ─────────────────────────────────────────────────────────────────────────────
//  TEST FIXTURES
// ─────────────────────────────────────────────────────────────────────────────

/** Fixed reference point — 2024-06-15 12:00:00 UTC */
const REF_DATE = new Date('2024-06-15T12:00:00.000Z');
const REF_MS   = REF_DATE.getTime();

/** Helper: configure Report.aggregate() to return a specific row array. */
function mockAggregate(rows) {
  Report.aggregate.mockReturnValue({ exec: jest.fn().mockResolvedValue(rows) });
}

/** Helper: configure Report.aggregate() to reject with an error. */
function mockAggregateError(msg = 'DB error') {
  Report.aggregate.mockReturnValue({
    exec: jest.fn().mockRejectedValue(new Error(msg)),
  });
}

beforeEach(() => {
  Report.aggregate.mockClear();
});

// ─────────────────────────────────────────────────────────────────────────────
//  SUITE 1: Module exports
// ─────────────────────────────────────────────────────────────────────────────

describe('reportSurge.service — module exports', () => {
  it('exports computeSurge as a function', () => {
    expect(typeof computeSurge).toBe('function');
  });

  it('exports computeSurgeMulti as a function', () => {
    expect(typeof computeSurgeMulti).toBe('function');
  });

  it('exports buildPipeline as a function', () => {
    expect(typeof buildPipeline).toBe('function');
  });

  it('exports ratioToIndex as a function', () => {
    expect(typeof ratioToIndex).toBe('function');
  });

  it('exports absoluteCountIndex as a function', () => {
    expect(typeof absoluteCountIndex).toBe('function');
  });

  it('exports resolveSurgeLevel as a function', () => {
    expect(typeof resolveSurgeLevel).toBe('function');
  });

  it('exports validateInputs as a function', () => {
    expect(typeof validateInputs).toBe('function');
  });

  it('exports WINDOW_MS as a positive number', () => {
    expect(typeof WINDOW_MS).toBe('number');
    expect(WINDOW_MS).toBeGreaterThan(0);
  });

  it('WINDOW_MS equals 24 hours in milliseconds', () => {
    expect(WINDOW_MS).toBe(24 * 60 * 60 * 1000);
  });

  it('exports MAX_SURGE_RATIO as a number > 1', () => {
    expect(typeof MAX_SURGE_RATIO).toBe('number');
    expect(MAX_SURGE_RATIO).toBeGreaterThan(1);
  });

  it('exports EXCLUDED_STATUSES containing REJECTED and DUPLICATE', () => {
    expect(EXCLUDED_STATUSES).toContain('REJECTED');
    expect(EXCLUDED_STATUSES).toContain('DUPLICATE');
  });

  it('SURGE_THRESHOLDS is an array covering 0–100', () => {
    expect(Array.isArray(SURGE_THRESHOLDS)).toBe(true);
    const maxValues = SURGE_THRESHOLDS.map((t) => t.max);
    expect(Math.min(...maxValues)).toBe(0);
    expect(Math.max(...maxValues)).toBe(100);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  SUITE 2: validateInputs
// ─────────────────────────────────────────────────────────────────────────────

describe('validateInputs', () => {
  it('does not throw for BLOCK with a valid scopeId', () => {
    expect(() => validateInputs('BLOCK', 'Danapur')).not.toThrow();
  });

  it('does not throw for DISTRICT with a valid scopeId', () => {
    expect(() => validateInputs('DISTRICT', 'Patna')).not.toThrow();
  });

  it('throws TypeError for an invalid scope string', () => {
    expect(() => validateInputs('STATE', 'Bihar')).toThrow(TypeError);
  });

  it('throws TypeError for a numeric scope', () => {
    expect(() => validateInputs(42, 'Danapur')).toThrow(TypeError);
  });

  it('throws TypeError for an empty-string scope', () => {
    expect(() => validateInputs('', 'Danapur')).toThrow(TypeError);
  });

  it('throws TypeError for a null scopeId', () => {
    expect(() => validateInputs('BLOCK', null)).toThrow(TypeError);
  });

  it('throws TypeError for undefined scopeId', () => {
    expect(() => validateInputs('BLOCK', undefined)).toThrow(TypeError);
  });

  it('throws TypeError for an empty-string scopeId', () => {
    expect(() => validateInputs('BLOCK', '')).toThrow(TypeError);
  });

  it('throws TypeError for a whitespace-only scopeId', () => {
    expect(() => validateInputs('DISTRICT', '   ')).toThrow(TypeError);
  });

  it('error message for invalid scope mentions the bad value', () => {
    try {
      validateInputs('REGION', 'Patna');
    } catch (err) {
      expect(err.message).toContain('REGION');
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  SUITE 3: ratioToIndex (logarithmic scale)
// ─────────────────────────────────────────────────────────────────────────────

describe('ratioToIndex', () => {
  it('returns 0 for ratio = 0 (no reports at all)', () => {
    expect(ratioToIndex(0)).toBe(0);
  });

  it('returns 0 for ratio = 1 (stable — no change)', () => {
    expect(ratioToIndex(1)).toBe(0);
  });

  it('returns 0 for a decline (ratio < 1)', () => {
    expect(ratioToIndex(0.5)).toBe(0);
  });

  it('returns 0 for a very slight increase (ratio = 1.001)', () => {
    expect(ratioToIndex(1.001)).toBeGreaterThanOrEqual(0);
    expect(ratioToIndex(1.001)).toBeLessThan(5);
  });

  it('returns 100 for ratio = MAX_SURGE_RATIO', () => {
    expect(ratioToIndex(MAX_SURGE_RATIO)).toBe(100);
  });

  it('returns 100 for ratio > MAX_SURGE_RATIO (saturates)', () => {
    expect(ratioToIndex(MAX_SURGE_RATIO + 10)).toBe(100);
  });

  it('returns value in [1,99] for ratio strictly between 1 and MAX_SURGE_RATIO', () => {
    const mid = (1 + MAX_SURGE_RATIO) / 2;
    const idx = ratioToIndex(mid);
    expect(idx).toBeGreaterThan(0);
    expect(idx).toBeLessThan(100);
  });

  it('returns an integer', () => {
    expect(Number.isInteger(ratioToIndex(2.5))).toBe(true);
  });

  it('is monotonically non-decreasing', () => {
    const ratios = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
    const indices = ratios.map(ratioToIndex);
    for (let i = 1; i < indices.length; i++) {
      expect(indices[i]).toBeGreaterThanOrEqual(indices[i - 1]);
    }
  });

  it('doubling reports (ratio=2) gives roughly 40–50 range', () => {
    const idx = ratioToIndex(2);
    expect(idx).toBeGreaterThanOrEqual(35);
    expect(idx).toBeLessThanOrEqual(55);
  });

  it('tripling reports (ratio=3) gives roughly 60–75 range', () => {
    const idx = ratioToIndex(3);
    expect(idx).toBeGreaterThanOrEqual(55);
    expect(idx).toBeLessThanOrEqual(80);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  SUITE 4: absoluteCountIndex (low-volume guard)
// ─────────────────────────────────────────────────────────────────────────────

describe('absoluteCountIndex', () => {
  it('returns 0 for currentCount = 0', () => {
    expect(absoluteCountIndex(0)).toBe(0);
  });

  it('returns 0 for negative input', () => {
    expect(absoluteCountIndex(-5)).toBe(0);
  });

  it('returns > 0 for currentCount = 1', () => {
    expect(absoluteCountIndex(1)).toBeGreaterThan(0);
  });

  it('returns 50 for currentCount = MAX_ABS_CURRENT', () => {
    expect(absoluteCountIndex(MAX_ABS_CURRENT)).toBe(50);
  });

  it('caps at 50 even for very large currentCount', () => {
    expect(absoluteCountIndex(MAX_ABS_CURRENT * 100)).toBe(50);
  });

  it('never exceeds 50', () => {
    [1, 10, 25, 50, 100, 1000].forEach((n) => {
      expect(absoluteCountIndex(n)).toBeLessThanOrEqual(50);
    });
  });

  it('returns an integer', () => {
    expect(Number.isInteger(absoluteCountIndex(17))).toBe(true);
  });

  it('is monotonically non-decreasing up to MAX_ABS_CURRENT', () => {
    const counts = [0, 5, 10, 20, 30, 40, 50];
    const indices = counts.map(absoluteCountIndex);
    for (let i = 1; i < indices.length; i++) {
      expect(indices[i]).toBeGreaterThanOrEqual(indices[i - 1]);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  SUITE 5: resolveSurgeLevel
// ─────────────────────────────────────────────────────────────────────────────

describe('resolveSurgeLevel', () => {
  it('returns "NONE" for index = 0', () => {
    expect(resolveSurgeLevel(0)).toBe('NONE');
  });

  it('returns "LOW" for index = 1', () => {
    expect(resolveSurgeLevel(1)).toBe('LOW');
  });

  it('returns "LOW" for index = 24', () => {
    expect(resolveSurgeLevel(24)).toBe('LOW');
  });

  it('returns "MODERATE" for index = 25', () => {
    expect(resolveSurgeLevel(25)).toBe('MODERATE');
  });

  it('returns "MODERATE" for index = 49', () => {
    expect(resolveSurgeLevel(49)).toBe('MODERATE');
  });

  it('returns "HIGH" for index = 50', () => {
    expect(resolveSurgeLevel(50)).toBe('HIGH');
  });

  it('returns "HIGH" for index = 74', () => {
    expect(resolveSurgeLevel(74)).toBe('HIGH');
  });

  it('returns "CRITICAL" for index = 75', () => {
    expect(resolveSurgeLevel(75)).toBe('CRITICAL');
  });

  it('returns "CRITICAL" for index = 100', () => {
    expect(resolveSurgeLevel(100)).toBe('CRITICAL');
  });

  it('returns a non-empty string for any integer input [0,100]', () => {
    [0, 10, 25, 50, 75, 100].forEach((idx) => {
      expect(typeof resolveSurgeLevel(idx)).toBe('string');
      expect(resolveSurgeLevel(idx).length).toBeGreaterThan(0);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  SUITE 6: buildPipeline
// ─────────────────────────────────────────────────────────────────────────────

describe('buildPipeline', () => {
  const periodStart = new Date(REF_MS - WINDOW_MS);     // 24h ago
  const windowStart = new Date(REF_MS - WINDOW_MS * 2); // 48h ago

  describe('stage 1 — $match', () => {
    it('returns an array with 4 stages', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(Array.isArray(p)).toBe(true);
      expect(p).toHaveLength(4);
    });

    it('first stage is a $match', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[0]).toHaveProperty('$match');
    });

    it('$match includes createdAt $gte with windowStart', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[0].$match.createdAt.$gte).toEqual(windowStart);
    });

    it('$match includes createdAt $lte with now', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[0].$match.createdAt.$lte).toEqual(REF_DATE);
    });

    it('$match excludes REJECTED via $nin', () => {
      const p = buildPipeline('DISTRICT', 'Patna', windowStart, periodStart, REF_DATE);
      expect(p[0].$match.status.$nin).toContain('REJECTED');
    });

    it('$match excludes DUPLICATE via $nin', () => {
      const p = buildPipeline('DISTRICT', 'Patna', windowStart, periodStart, REF_DATE);
      expect(p[0].$match.status.$nin).toContain('DUPLICATE');
    });

    it('uses "block" field for BLOCK scope', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[0].$match).toHaveProperty('block', 'Danapur');
      expect(p[0].$match).not.toHaveProperty('district');
    });

    it('uses "district" field for DISTRICT scope', () => {
      const p = buildPipeline('DISTRICT', 'Patna', windowStart, periodStart, REF_DATE);
      expect(p[0].$match).toHaveProperty('district', 'Patna');
      expect(p[0].$match).not.toHaveProperty('block');
    });

    it('trims whitespace from scopeId in the $match', () => {
      const p = buildPipeline('BLOCK', '  Danapur  ', windowStart, periodStart, REF_DATE);
      expect(p[0].$match.block).toBe('Danapur');
    });
  });

  describe('stage 2 — $addFields', () => {
    it('second stage is $addFields', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[1]).toHaveProperty('$addFields');
    });

    it('adds _surgeWindow field', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[1].$addFields).toHaveProperty('_surgeWindow');
    });

    it('_surgeWindow uses $cond expression', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[1].$addFields._surgeWindow).toHaveProperty('$cond');
    });
  });

  describe('stage 3 — $group', () => {
    it('third stage is $group', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[2]).toHaveProperty('$group');
    });

    it('groups by _surgeWindow field', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[2].$group._id).toBe('$_surgeWindow');
    });

    it('counts via $sum: 1', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[2].$group.count).toEqual({ $sum: 1 });
    });
  });

  describe('stage 4 — $project', () => {
    it('fourth stage is $project', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[3]).toHaveProperty('$project');
    });

    it('suppresses _id in the projection', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[3].$project._id).toBe(0);
    });

    it('projects window field from _id', () => {
      const p = buildPipeline('BLOCK', 'Danapur', windowStart, periodStart, REF_DATE);
      expect(p[3].$project.window).toBe('$_id');
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  SUITE 7: computeSurge — end-to-end with mocked aggregate
// ─────────────────────────────────────────────────────────────────────────────

describe('computeSurge', () => {
  describe('input validation', () => {
    it('throws TypeError for invalid scope', async () => {
      await expect(computeSurge('VILLAGE', 'Danapur')).rejects.toThrow(TypeError);
    });

    it('throws TypeError for null scopeId', async () => {
      await expect(computeSurge('BLOCK', null)).rejects.toThrow(TypeError);
    });

    it('throws TypeError for empty string scopeId', async () => {
      await expect(computeSurge('BLOCK', '')).rejects.toThrow(TypeError);
    });

    it('does not call aggregate when scope is invalid', async () => {
      await expect(computeSurge('REGION', 'X')).rejects.toThrow();
      expect(Report.aggregate).not.toHaveBeenCalled();
    });
  });

  describe('output contract — normal volume', () => {
    beforeEach(() => {
      // previous=13, current=28 → ratio = 28/13 ≈ 2.154
      mockAggregate([
        { window: 'previous', count: 13 },
        { window: 'current',  count: 28 },
      ]);
    });

    it('returns an object with the correct top-level keys', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      const keys = ['scope', 'scopeId', 'window', 'percentageChange', 'surgeRatio',
                    'surgeIndex', 'surgeLevel', 'isLowVolume', 'computedAt'];
      keys.forEach((k) => expect(r).toHaveProperty(k));
    });

    it('echoes scope and scopeId', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      expect(r.scope).toBe('BLOCK');
      expect(r.scopeId).toBe('Danapur');
    });

    it('trims whitespace from scopeId in the output', async () => {
      const r = await computeSurge('BLOCK', '  Danapur  ', { referenceTime: REF_DATE });
      expect(r.scopeId).toBe('Danapur');
    });

    it('sets window.current.count and window.previous.count', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      expect(r.window.current.count).toBe(28);
      expect(r.window.previous.count).toBe(13);
    });

    it('window.current goes from 24h ago to now', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      const expected24hAgo = new Date(REF_MS - WINDOW_MS);
      expect(r.window.current.from).toEqual(expected24hAgo);
      expect(r.window.current.to).toEqual(REF_DATE);
    });

    it('window.previous goes from 48h ago to 24h ago', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      const expected48hAgo = new Date(REF_MS - WINDOW_MS * 2);
      const expected24hAgo = new Date(REF_MS - WINDOW_MS);
      expect(r.window.previous.from).toEqual(expected48hAgo);
      expect(r.window.previous.to).toEqual(expected24hAgo);
    });

    it('computes percentageChange as a number (not null)', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      expect(r.percentageChange).not.toBeNull();
      expect(typeof r.percentageChange).toBe('number');
    });

    it('percentageChange is positive when current > previous', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      expect(r.percentageChange).toBeGreaterThan(0);
    });

    it('surgeRatio = currentCount / previousCount rounded to 4dp', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      const expected = parseFloat((28 / 13).toFixed(4));
      expect(r.surgeRatio).toBeCloseTo(expected, 3);
    });

    it('surgeIndex is an integer [0–100]', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      expect(Number.isInteger(r.surgeIndex)).toBe(true);
      expect(r.surgeIndex).toBeGreaterThanOrEqual(0);
      expect(r.surgeIndex).toBeLessThanOrEqual(100);
    });

    it('surgeLevel is a non-empty string', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      expect(typeof r.surgeLevel).toBe('string');
      expect(r.surgeLevel.length).toBeGreaterThan(0);
    });

    it('isLowVolume is false when previousCount >= MIN_BASELINE', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      expect(r.isLowVolume).toBe(false);
    });

    it('computedAt matches the referenceTime passed in', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      expect(r.computedAt).toEqual(REF_DATE);
    });

    it('calls Report.aggregate exactly once', async () => {
      await computeSurge('BLOCK', 'Danapur', { referenceTime: REF_DATE });
      expect(Report.aggregate).toHaveBeenCalledTimes(1);
    });
  });

  describe('edge case — both windows empty', () => {
    beforeEach(() => mockAggregate([]));

    it('returns surgeIndex = 0', async () => {
      const r = await computeSurge('DISTRICT', 'Patna', { referenceTime: REF_DATE });
      expect(r.surgeIndex).toBe(0);
    });

    it('returns surgeLevel = "NONE"', async () => {
      const r = await computeSurge('DISTRICT', 'Patna', { referenceTime: REF_DATE });
      expect(r.surgeLevel).toBe('NONE');
    });

    it('returns isLowVolume = true (previousCount = 0 < MIN_BASELINE)', async () => {
      const r = await computeSurge('DISTRICT', 'Patna', { referenceTime: REF_DATE });
      expect(r.isLowVolume).toBe(true);
    });

    it('returns window counts of 0 for both windows', async () => {
      const r = await computeSurge('DISTRICT', 'Patna', { referenceTime: REF_DATE });
      expect(r.window.current.count).toBe(0);
      expect(r.window.previous.count).toBe(0);
    });

    it('percentageChange is null when previousCount = 0', async () => {
      const r = await computeSurge('DISTRICT', 'Patna', { referenceTime: REF_DATE });
      expect(r.percentageChange).toBeNull();
    });

    it('surgeRatio is null when previousCount = 0', async () => {
      const r = await computeSurge('DISTRICT', 'Patna', { referenceTime: REF_DATE });
      expect(r.surgeRatio).toBeNull();
    });
  });

  describe('edge case — previous = 0, current > 0 (cold-start first reports)', () => {
    beforeEach(() => {
      mockAggregate([{ window: 'current', count: 10 }]);
    });

    it('sets isLowVolume = true', async () => {
      const r = await computeSurge('BLOCK', 'Maner', { referenceTime: REF_DATE });
      expect(r.isLowVolume).toBe(true);
    });

    it('returns surgeIndex using absoluteCountIndex formula', async () => {
      const r = await computeSurge('BLOCK', 'Maner', { referenceTime: REF_DATE });
      expect(r.surgeIndex).toBe(absoluteCountIndex(10));
    });

    it('surgeIndex is capped at 50 (can never be CRITICAL from cold start)', async () => {
      mockAggregate([{ window: 'current', count: 999 }]);
      const r = await computeSurge('BLOCK', 'Maner', { referenceTime: REF_DATE });
      expect(r.surgeIndex).toBeLessThanOrEqual(50);
    });

    it('surgeRatio is null', async () => {
      const r = await computeSurge('BLOCK', 'Maner', { referenceTime: REF_DATE });
      expect(r.surgeRatio).toBeNull();
    });

    it('percentageChange is null', async () => {
      const r = await computeSurge('BLOCK', 'Maner', { referenceTime: REF_DATE });
      expect(r.percentageChange).toBeNull();
    });
  });

  describe('edge case — previous < MIN_BASELINE (low volume but non-zero)', () => {
    beforeEach(() => {
      // previousCount = 2 (below MIN_BASELINE = 3)
      mockAggregate([
        { window: 'previous', count: 2 },
        { window: 'current',  count: 40 },
      ]);
    });

    it('sets isLowVolume = true', async () => {
      const r = await computeSurge('BLOCK', 'Arrah', { referenceTime: REF_DATE });
      expect(r.isLowVolume).toBe(true);
    });

    it('uses absoluteCountIndex for surgeIndex (not the ratio formula)', async () => {
      const r = await computeSurge('BLOCK', 'Arrah', { referenceTime: REF_DATE });
      expect(r.surgeIndex).toBe(absoluteCountIndex(40));
    });

    it('still computes percentageChange as a number (diagnostic)', async () => {
      const r = await computeSurge('BLOCK', 'Arrah', { referenceTime: REF_DATE });
      expect(typeof r.percentageChange).toBe('number');
    });

    it('still computes surgeRatio as a number (diagnostic)', async () => {
      const r = await computeSurge('BLOCK', 'Arrah', { referenceTime: REF_DATE });
      expect(typeof r.surgeRatio).toBe('number');
    });
  });

  describe('edge case — decline (current < previous)', () => {
    beforeEach(() => {
      // previous=50, current=20 → ratio=0.4 (decline)
      mockAggregate([
        { window: 'previous', count: 50 },
        { window: 'current',  count: 20 },
      ]);
    });

    it('surgeIndex = 0 on decline', async () => {
      const r = await computeSurge('BLOCK', 'Barh', { referenceTime: REF_DATE });
      expect(r.surgeIndex).toBe(0);
    });

    it('surgeLevel = "NONE" on decline', async () => {
      const r = await computeSurge('BLOCK', 'Barh', { referenceTime: REF_DATE });
      expect(r.surgeLevel).toBe('NONE');
    });

    it('percentageChange is negative', async () => {
      const r = await computeSurge('BLOCK', 'Barh', { referenceTime: REF_DATE });
      expect(r.percentageChange).toBeLessThan(0);
    });

    it('isLowVolume = false (previous = 50 >= MIN_BASELINE)', async () => {
      const r = await computeSurge('BLOCK', 'Barh', { referenceTime: REF_DATE });
      expect(r.isLowVolume).toBe(false);
    });
  });

  describe('edge case — stable (current = previous)', () => {
    beforeEach(() => {
      mockAggregate([
        { window: 'previous', count: 20 },
        { window: 'current',  count: 20 },
      ]);
    });

    it('surgeIndex = 0', async () => {
      const r = await computeSurge('DISTRICT', 'Nalanda', { referenceTime: REF_DATE });
      expect(r.surgeIndex).toBe(0);
    });

    it('surgeLevel = "NONE"', async () => {
      const r = await computeSurge('DISTRICT', 'Nalanda', { referenceTime: REF_DATE });
      expect(r.surgeLevel).toBe('NONE');
    });

    it('percentageChange = 0', async () => {
      const r = await computeSurge('DISTRICT', 'Nalanda', { referenceTime: REF_DATE });
      expect(r.percentageChange).toBe(0);
    });
  });

  describe('CRITICAL surge (current >> previous)', () => {
    beforeEach(() => {
      // previous=10, current=80 → ratio=8 → surgeIndex = ratioToIndex(8) = 100 (capped)
      mockAggregate([
        { window: 'previous', count: 10 },
        { window: 'current',  count: 80 },
      ]);
    });

    it('surgeIndex = 100 when ratio >= MAX_SURGE_RATIO', async () => {
      const r = await computeSurge('DISTRICT', 'Bhagalpur', { referenceTime: REF_DATE });
      expect(r.surgeIndex).toBe(100);
    });

    it('surgeLevel = "CRITICAL"', async () => {
      const r = await computeSurge('DISTRICT', 'Bhagalpur', { referenceTime: REF_DATE });
      expect(r.surgeLevel).toBe('CRITICAL');
    });
  });

  describe('referenceTime override', () => {
    beforeEach(() => {
      mockAggregate([
        { window: 'previous', count: 5 },
        { window: 'current',  count: 5 },
      ]);
    });

    it('uses referenceTime as computedAt', async () => {
      const ref = new Date('2023-01-01T00:00:00.000Z');
      const r   = await computeSurge('BLOCK', 'Danapur', { referenceTime: ref });
      expect(r.computedAt).toEqual(ref);
    });

    it('sets window boundaries relative to referenceTime', async () => {
      const ref         = new Date('2023-01-01T00:00:00.000Z');
      const refMs       = ref.getTime();
      const r           = await computeSurge('BLOCK', 'Danapur', { referenceTime: ref });
      const expected24h = new Date(refMs - WINDOW_MS);
      const expected48h = new Date(refMs - WINDOW_MS * 2);
      expect(r.window.current.from).toEqual(expected24h);
      expect(r.window.previous.from).toEqual(expected48h);
    });

    it('falls back to a real date when referenceTime is not a Date', async () => {
      const r = await computeSurge('BLOCK', 'Danapur', { referenceTime: 'not-a-date' });
      expect(r.computedAt).toBeInstanceOf(Date);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
//  SUITE 8: computeSurgeMulti
// ─────────────────────────────────────────────────────────────────────────────

describe('computeSurgeMulti', () => {
  describe('input validation', () => {
    it('throws TypeError for non-array scopes', async () => {
      await expect(computeSurgeMulti('not-an-array')).rejects.toThrow(TypeError);
    });

    it('throws TypeError for an empty scopes array', async () => {
      await expect(computeSurgeMulti([])).rejects.toThrow(TypeError);
    });
  });

  describe('normal operation', () => {
    beforeEach(() => {
      mockAggregate([
        { window: 'previous', count: 10 },
        { window: 'current',  count: 20 },
      ]);
    });

    it('returns an object keyed by scopeId', async () => {
      const map = await computeSurgeMulti(
        [{ scope: 'BLOCK', scopeId: 'Danapur' }],
        { referenceTime: REF_DATE }
      );
      expect(typeof map).toBe('object');
      expect(map).toHaveProperty('Danapur');
    });

    it('calls aggregate once per scope', async () => {
      await computeSurgeMulti(
        [
          { scope: 'BLOCK',    scopeId: 'Danapur' },
          { scope: 'DISTRICT', scopeId: 'Patna'   },
        ],
        { referenceTime: REF_DATE }
      );
      expect(Report.aggregate).toHaveBeenCalledTimes(2);
    });

    it('includes all requestd scopes in the result map', async () => {
      const map = await computeSurgeMulti(
        [
          { scope: 'BLOCK',    scopeId: 'Danapur' },
          { scope: 'BLOCK',    scopeId: 'Maner'   },
          { scope: 'DISTRICT', scopeId: 'Patna'   },
        ],
        { referenceTime: REF_DATE }
      );
      expect(map).toHaveProperty('Danapur');
      expect(map).toHaveProperty('Maner');
      expect(map).toHaveProperty('Patna');
    });

    it('each result has surgeIndex', async () => {
      const map = await computeSurgeMulti(
        [{ scope: 'BLOCK', scopeId: 'Danapur' }],
        { referenceTime: REF_DATE }
      );
      expect(map['Danapur']).toHaveProperty('surgeIndex');
    });
  });

  describe('error isolation', () => {
    it('returns error object for failing scope without rejecting others', async () => {
      // First call: valid data | second call: DB error
      Report.aggregate
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue([
          { window: 'previous', count: 10 },
          { window: 'current',  count: 20 },
        ]) })
        .mockReturnValueOnce({ exec: jest.fn().mockRejectedValue(new Error('Timeout')) });

      const map = await computeSurgeMulti(
        [
          { scope: 'BLOCK', scopeId: 'Danapur' },
          { scope: 'BLOCK', scopeId: 'Maner'   },
        ],
        { referenceTime: REF_DATE }
      );

      // Danapur succeeded
      expect(map['Danapur']).not.toHaveProperty('error');
      expect(map['Danapur'].surgeIndex).toBeGreaterThanOrEqual(0);

      // Maner failed — error is captured, not thrown
      expect(map['Maner']).toHaveProperty('error');
      expect(map['Maner'].surgeIndex).toBe(0);
      expect(map['Maner'].surgeLevel).toBe('NONE');
    });

    it('returns error for an invalid scope in the batch without crashing', async () => {
      mockAggregate([
        { window: 'previous', count: 5 },
        { window: 'current',  count: 10 },
      ]);

      const map = await computeSurgeMulti(
        [
          { scope: 'BLOCK',  scopeId: 'Danapur' },  // valid
          { scope: 'REGION', scopeId: 'X'        },  // invalid scope
        ],
        { referenceTime: REF_DATE }
      );

      expect(map['Danapur'].surgeIndex).toBeGreaterThanOrEqual(0);
      expect(map['X']).toHaveProperty('error');
    });
  });
});
