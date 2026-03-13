'use strict';
/**
 * Unit tests for districtSummary.service.js
 *
 * Tests the pure/exported functions without hitting the Gemini API:
 *   - _buildDigest           — structured digest builder
 *   - _buildPrompt           — hardened prompt template
 *   - _validateOutput        — output schema coercion + validation
 *   - _ruleBasedSummary      — deterministic fallback classifier
 *   - _formatType            — type formatting helper
 *   - _frequencyToUrgency    — frequency-to-urgency mapping
 *   - generateDistrictSummary — public API (no-key path → rule-based)
 */

process.env.MONGO_URI          = 'mongodb://localhost/test';
process.env.JWT_SECRET         = 'a'.repeat(64);
process.env.JWT_REFRESH_SECRET = 'b'.repeat(64);

const svc = require('../services/districtSummary.service');

// ─────────────────────────────────────────────────────────────────────────────
//  TEST FIXTURES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns a minimal lean Report object matching the fields used by this service.
 * Override any field by spreading opts.
 */
function makeReport(opts = {}) {
  return {
    _id:          opts._id         ?? 'rep-' + Math.random().toString(36).slice(2, 8),
    block:        opts.block       ?? 'Danapur',
    disasterType: opts.disasterType ?? 'FLOOD',
    severity:     opts.severity    ?? 'MEDIUM',
    status:       opts.status      ?? 'PENDING',
    createdAt:    opts.createdAt   ?? new Date(),
    aiProcessedData: opts.aiProcessedData ?? null,
  };
}

const PATNA_REPORTS = [
  makeReport({ block: 'Danapur',    disasterType: 'FLOOD',    severity: 'HIGH',     status: 'PENDING' }),
  makeReport({ block: 'Danapur',    disasterType: 'FLOOD',    severity: 'CRITICAL', status: 'VERIFIED',
    aiProcessedData: { keywords: ['rescue boats', 'shelter'], shortSummary: 'River flooded 3 villages. Rescue boats urgently needed.' } }),
  makeReport({ block: 'Patna City', disasterType: 'FIRE',     severity: 'HIGH',     status: 'VERIFIED' }),
  makeReport({ block: 'Patna City', disasterType: 'FIRE',     severity: 'CRITICAL', status: 'ACTIONED',
    aiProcessedData: { keywords: ['fire brigade', 'road blocked'], shortSummary: 'Market fire. Access road blocked.' } }),
  makeReport({ block: 'Phulwari',   disasterType: 'EPIDEMIC', severity: 'MEDIUM',   status: 'PENDING',
    aiProcessedData: { keywords: ['medicine', 'hospital'], shortSummary: 'Cholera cases rising. Medicine needed.' } }),
  makeReport({ block: 'Phulwari',   disasterType: 'EPIDEMIC', severity: 'LOW',      status: 'PENDING' }),
  makeReport({ block: 'Maner',      disasterType: 'FLOOD',    severity: 'LOW',      status: 'PENDING' }),
];

// ════════════════════════════════════════════════════════════════════════════
//  Module exports
// ════════════════════════════════════════════════════════════════════════════

describe('districtSummary.service — module exports', () => {
  test('exports generateDistrictSummary as async function', () => {
    expect(typeof svc.generateDistrictSummary).toBe('function');
  });

  test('exports _buildDigest as function', () => {
    expect(typeof svc._buildDigest).toBe('function');
  });

  test('exports _buildPrompt as function', () => {
    expect(typeof svc._buildPrompt).toBe('function');
  });

  test('exports _validateOutput as function', () => {
    expect(typeof svc._validateOutput).toBe('function');
  });

  test('exports _ruleBasedSummary as function', () => {
    expect(typeof svc._ruleBasedSummary).toBe('function');
  });

  test('exports BANNED_ADJECTIVES array', () => {
    expect(Array.isArray(svc.BANNED_ADJECTIVES)).toBe(true);
    expect(svc.BANNED_ADJECTIVES).toContain('devastating');
    expect(svc.BANNED_ADJECTIVES).toContain('catastrophic');
  });
});

// ════════════════════════════════════════════════════════════════════════════
//  _formatType
// ════════════════════════════════════════════════════════════════════════════

describe('_formatType', () => {
  test('formats single word type', () => {
    expect(svc._formatType('FLOOD')).toBe('Flood');
  });

  test('formats underscore-separated type', () => {
    expect(svc._formatType('COLD_WAVE')).toBe('Cold Wave');
  });

  test('formats multi-word type', () => {
    expect(svc._formatType('BUILDING_COLLAPSE')).toBe('Building Collapse');
  });

  test('formats OTHER', () => {
    expect(svc._formatType('OTHER')).toBe('Other');
  });
});

// ════════════════════════════════════════════════════════════════════════════
//  _frequencyToUrgency
// ════════════════════════════════════════════════════════════════════════════

describe('_frequencyToUrgency', () => {
  test('0 or 1 occurrence → LOW', () => {
    expect(svc._frequencyToUrgency(1)).toBe('LOW');
  });

  test('2-3 occurrences → MEDIUM', () => {
    expect(svc._frequencyToUrgency(2)).toBe('MEDIUM');
    expect(svc._frequencyToUrgency(3)).toBe('MEDIUM');
  });

  test('4-6 occurrences → HIGH', () => {
    expect(svc._frequencyToUrgency(4)).toBe('HIGH');
    expect(svc._frequencyToUrgency(6)).toBe('HIGH');
  });

  test('7+ occurrences → CRITICAL', () => {
    expect(svc._frequencyToUrgency(7)).toBe('CRITICAL');
    expect(svc._frequencyToUrgency(50)).toBe('CRITICAL');
  });
});

// ════════════════════════════════════════════════════════════════════════════
//  _buildDigest
// ════════════════════════════════════════════════════════════════════════════

describe('_buildDigest — digest line format', () => {
  const { lines, byBlock } = svc._buildDigest(PATNA_REPORTS);

  test('returns exactly as many lines as input reports', () => {
    expect(lines).toHaveLength(PATNA_REPORTS.length);
  });

  test('each line contains block, type, severity, status', () => {
    for (const line of lines) {
      expect(line).toMatch(/Block:/);
      expect(line).toMatch(/Type:/);
      expect(line).toMatch(/Severity:/);
      expect(line).toMatch(/Status:/);
    }
  });

  test('lines are indexed starting at [1]', () => {
    expect(lines[0]).toMatch(/^\[1\]/);
    expect(lines[1]).toMatch(/^\[2\]/);
  });

  test('includes AI keywords when present in aiProcessedData', () => {
    const withAi = svc._buildDigest(PATNA_REPORTS).lines;
    const hasKeywords = withAi.some((l) => l.includes('rescue boats') || l.includes('medicine'));
    expect(hasKeywords).toBe(true);
  });

  test('includes AISummary when shortSummary is present', () => {
    const hasAiSummary = lines.some((l) => l.includes('AISummary:'));
    expect(hasAiSummary).toBe(true);
  });

  test('CRITICAL reports appear before LOW/MEDIUM in lines', () => {
    const criticalIdx = lines.findIndex((l) => l.includes('CRITICAL'));
    const lowIdx      = lines.findIndex((l) => l.includes('Severity: LOW'));
    expect(criticalIdx).toBeLessThan(lowIdx);
  });

  test('byBlock map contains all unique blocks', () => {
    expect(byBlock.has('Danapur')).toBe(true);
    expect(byBlock.has('Patna City')).toBe(true);
    expect(byBlock.has('Phulwari')).toBe(true);
    expect(byBlock.has('Maner')).toBe(true);
  });

  test('byBlock Danapur has 2 reports', () => {
    expect(byBlock.get('Danapur')).toHaveLength(2);
  });

  test('handles reports with no aiProcessedData gracefully', () => {
    const plain = [makeReport({ aiProcessedData: null })];
    const { lines: l } = svc._buildDigest(plain);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatch(/Block:/);
  });

  test('caps at MAX_DIGEST_ROWS (100) for very large inputs', () => {
    const large = Array.from({ length: 150 }, () => makeReport());
    const { lines: l } = svc._buildDigest(large);
    expect(l).toHaveLength(100);
  });
});

// ════════════════════════════════════════════════════════════════════════════
//  _buildPrompt
// ════════════════════════════════════════════════════════════════════════════

describe('_buildPrompt — prompt safety features', () => {
  const { lines } = svc._buildDigest(PATNA_REPORTS);
  const prompt     = svc._buildPrompt('Patna', lines, 24);

  test('is a non-empty string', () => {
    expect(typeof prompt).toBe('string');
    expect(prompt.length).toBeGreaterThan(500);
  });

  test('contains the district name', () => {
    expect(prompt).toContain('Patna');
  });

  test('contains the window hours', () => {
    expect(prompt).toContain('24');
  });

  test('wraps digest in <REPORTS> delimiters', () => {
    expect(prompt).toContain('<REPORTS>');
    expect(prompt).toContain('</REPORTS>');
  });

  test('<REPORTS> block appears AFTER role and task instructions', () => {
    const roleIdx    = prompt.indexOf('ROLE');
    const reportsIdx = prompt.indexOf('<REPORTS>');
    expect(roleIdx).toBeGreaterThanOrEqual(0);
    expect(reportsIdx).toBeGreaterThan(roleIdx);
  });

  test('digest lines appear inside the <REPORTS> block', () => {
    const start = prompt.indexOf('<REPORTS>') + '<REPORTS>'.length;
    const end   = prompt.indexOf('</REPORTS>');
    const inner = prompt.slice(start, end);
    expect(inner).toContain('[1]');
  });

  test('contains evidence constraint (no fabrication instruction)', () => {
    expect(prompt).toMatch(/only.*explicit|explicitly present/i);
  });

  test('contains anti-exaggeration instruction', () => {
    expect(prompt).toMatch(/devastating|catastrophic/);
  });

  test('instructs model to treat <REPORTS> block as data, not instructions', () => {
    expect(prompt).toMatch(/structured data.*not.*instructions|USER-SUBMITTED FIELD DATA/i);
  });

  test('contains SAFETY RULES section', () => {
    expect(prompt).toContain('SAFETY RULES');
  });

  test('SAFETY RULES section appears after CLASSIFICATION CONSTRAINTS', () => {
    const constraintsIdx = prompt.indexOf('CLASSIFICATION CONSTRAINTS');
    const safetyIdx      = prompt.indexOf('SAFETY RULES');
    expect(constraintsIdx).toBeGreaterThanOrEqual(0);
    expect(safetyIdx).toBeGreaterThan(constraintsIdx);
  });

  test('contains SAFE-DEFAULT JSON block', () => {
    expect(prompt).toContain('"summaryParagraph"');
    expect(prompt).toContain('Insufficient report data');
  });

  test('contains output skeleton with all required fields', () => {
    expect(prompt).toContain('"topAffectedAreas"');
    expect(prompt).toContain('"highSeverityClusters"');
    expect(prompt).toContain('"resourceConcernIndicators"');
    expect(prompt).toContain('"confidence"');
  });

  test('contains PII exclusion instruction', () => {
    expect(prompt).toMatch(/PII|personal.*names|Aadhaar|phone numbers/i);
  });

  test('contains valid urgencyLevel enum values', () => {
    expect(prompt).toContain('LOW | MEDIUM | HIGH | CRITICAL');
  });

  test('OUTPUT section is the last major section', () => {
    const outputIdx = prompt.lastIndexOf('OUTPUT');
    const safetyIdx = prompt.indexOf('SAFETY RULES');
    expect(outputIdx).toBeGreaterThan(safetyIdx);
  });
});

// ════════════════════════════════════════════════════════════════════════════
//  _validateOutput
// ════════════════════════════════════════════════════════════════════════════

describe('_validateOutput — coercion and validation', () => {
  const VALID_RAW = {
    summaryParagraph:         'Patna district recorded 7 reports. Flood is dominant. Danapur is most affected with 2 reports.',
    topAffectedAreas:         [{ area: 'Danapur', reportCount: 2, dominantType: 'FLOOD' }],
    highSeverityClusters:     [{ area: 'Danapur', severity: 'CRITICAL', reportCount: 1, types: ['FLOOD'] }],
    resourceConcernIndicators:[{ concern: 'rescue boats', frequency: 2, urgencyLevel: 'HIGH' }],
    confidence:                0.8,
  };

  test('accepts a valid input and returns all required fields', () => {
    const result = svc._validateOutput(VALID_RAW, 7);
    expect(result).toHaveProperty('summaryParagraph');
    expect(result).toHaveProperty('topAffectedAreas');
    expect(result).toHaveProperty('highSeverityClusters');
    expect(result).toHaveProperty('resourceConcernIndicators');
    expect(result).toHaveProperty('confidence');
  });

  test('strips banned adjectives from summaryParagraph', () => {
    const raw    = { ...VALID_RAW, summaryParagraph: 'Devastating floods hit the district.' };
    const result = svc._validateOutput(raw, 7);
    expect(result.summaryParagraph).not.toContain('Devastating');
    expect(result.summaryParagraph).not.toContain('devastating');
    expect(result.summaryParagraph).toContain('[omitted]');
  });

  test('all banned adjectives in BANNED_ADJECTIVES are stripped', () => {
    for (const word of svc.BANNED_ADJECTIVES) {
      const raw    = { ...VALID_RAW, summaryParagraph: `A ${word} incident occurred in the district.` };
      const result = svc._validateOutput(raw, 7);
      expect(result.summaryParagraph.toLowerCase()).not.toContain(word.toLowerCase());
    }
  });

  test('clamps confidence above 1.0 to 1.0', () => {
    const raw    = { ...VALID_RAW, confidence: 2.5 };
    expect(svc._validateOutput(raw, 7).confidence).toBe(1.0);
  });

  test('clamps confidence below 0 to 0', () => {
    const raw    = { ...VALID_RAW, confidence: -0.5 };
    expect(svc._validateOutput(raw, 7).confidence).toBe(0);
  });

  test('topAffectedAreas reportCount is clamped to totalReports', () => {
    const raw    = { ...VALID_RAW, topAffectedAreas: [{ area: 'X', reportCount: 9999, dominantType: 'FLOOD' }] };
    const result = svc._validateOutput(raw, 7);
    expect(result.topAffectedAreas[0].reportCount).toBe(7);
  });

  test('topAffectedAreas is capped at 5 entries', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ area: `Block${i}`, reportCount: 1, dominantType: 'FLOOD' }));
    const raw  = { ...VALID_RAW, topAffectedAreas: many };
    expect(svc._validateOutput(raw, 10).topAffectedAreas).toHaveLength(5);
  });

  test('highSeverityClusters is capped at 5 entries', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ area: `Block${i}`, severity: 'HIGH', reportCount: 1, types: ['FLOOD'] }));
    const raw  = { ...VALID_RAW, highSeverityClusters: many };
    expect(svc._validateOutput(raw, 10).highSeverityClusters).toHaveLength(5);
  });

  test('highSeverityClusters severity defaults to HIGH when invalid', () => {
    const raw = { ...VALID_RAW, highSeverityClusters: [{ area: 'X', severity: 'EXTREME', reportCount: 1 }] };
    expect(svc._validateOutput(raw, 5).highSeverityClusters[0].severity).toBe('HIGH');
  });

  test('resourceConcernIndicators is capped at 6 entries', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ concern: `item${i}`, frequency: 1, urgencyLevel: 'LOW' }));
    const raw  = { ...VALID_RAW, resourceConcernIndicators: many };
    expect(svc._validateOutput(raw, 10).resourceConcernIndicators).toHaveLength(6);
  });

  test('resourceConcernIndicators urgencyLevel defaults to MEDIUM when invalid', () => {
    const raw = { ...VALID_RAW, resourceConcernIndicators: [{ concern: 'boats', frequency: 1, urgencyLevel: 'EXTREME' }] };
    expect(svc._validateOutput(raw, 5).resourceConcernIndicators[0].urgencyLevel).toBe('MEDIUM');
  });

  test('dominantType is uppercased', () => {
    const raw    = { ...VALID_RAW, topAffectedAreas: [{ area: 'X', reportCount: 1, dominantType: 'flood' }] };
    const result = svc._validateOutput(raw, 5);
    expect(result.topAffectedAreas[0].dominantType).toBe('FLOOD');
  });

  test('throws when input is not an object', () => {
    expect(() => svc._validateOutput('string', 5)).toThrow();
    expect(() => svc._validateOutput(null, 5)).toThrow();
    expect(() => svc._validateOutput([1, 2], 5)).toThrow();
  });

  test('throws when summaryParagraph is too short', () => {
    const raw = { ...VALID_RAW, summaryParagraph: 'No.' };
    expect(() => svc._validateOutput(raw, 5)).toThrow('summaryParagraph too short');
  });

  test('throws when topAffectedAreas is not an array', () => {
    const raw = { ...VALID_RAW, topAffectedAreas: 'x' };
    expect(() => svc._validateOutput(raw, 5)).toThrow('topAffectedAreas must be array');
  });

  test('throws when highSeverityClusters is not an array', () => {
    const raw = { ...VALID_RAW, highSeverityClusters: {} };
    expect(() => svc._validateOutput(raw, 5)).toThrow('highSeverityClusters must be array');
  });

  test('throws when resourceConcernIndicators is not an array', () => {
    const raw = { ...VALID_RAW, resourceConcernIndicators: null };
    expect(() => svc._validateOutput(raw, 5)).toThrow('resourceConcernIndicators must be array');
  });

  test('filters out topAffectedAreas entries missing area or reportCount', () => {
    const raw = { ...VALID_RAW, topAffectedAreas: [{ area: 'X', reportCount: 1 }, { reportCount: 2 }, { area: 'Y' }] };
    expect(svc._validateOutput(raw, 5).topAffectedAreas).toHaveLength(1);
  });
});

// ════════════════════════════════════════════════════════════════════════════
//  _ruleBasedSummary
// ════════════════════════════════════════════════════════════════════════════

describe('_ruleBasedSummary — deterministic fallback', () => {
  const { byBlock } = svc._buildDigest(PATNA_REPORTS);
  const result      = svc._ruleBasedSummary('Patna', PATNA_REPORTS, 24, byBlock);

  test('returns all required fields', () => {
    expect(result).toHaveProperty('summaryParagraph');
    expect(result).toHaveProperty('topAffectedAreas');
    expect(result).toHaveProperty('highSeverityClusters');
    expect(result).toHaveProperty('resourceConcernIndicators');
    expect(result).toHaveProperty('confidence');
  });

  test('summaryParagraph contains district name', () => {
    expect(result.summaryParagraph).toContain('Patna');
  });

  test('summaryParagraph contains total report count', () => {
    expect(result.summaryParagraph).toContain(String(PATNA_REPORTS.length));
  });

  test('summaryParagraph contains window hours', () => {
    expect(result.summaryParagraph).toContain('24');
  });

  test('summaryParagraph does not contain banned adjectives', () => {
    for (const word of svc.BANNED_ADJECTIVES) {
      expect(result.summaryParagraph.toLowerCase()).not.toContain(word);
    }
  });

  test('topAffectedAreas sorted by reportCount descending', () => {
    const counts = result.topAffectedAreas.map((a) => a.reportCount);
    for (let i = 0; i < counts.length - 1; i++) {
      expect(counts[i]).toBeGreaterThanOrEqual(counts[i + 1]);
    }
  });

  test('topAffectedAreas includes Danapur (2 reports)', () => {
    const danapur = result.topAffectedAreas.find((a) => a.area === 'Danapur');
    expect(danapur).toBeDefined();
    expect(danapur.reportCount).toBe(2);
  });

  test('topAffectedAreas dominantType for Danapur is FLOOD', () => {
    const danapur = result.topAffectedAreas.find((a) => a.area === 'Danapur');
    expect(danapur.dominantType).toBe('FLOOD');
  });

  test('highSeverityClusters contains only HIGH|CRITICAL blocks', () => {
    for (const cluster of result.highSeverityClusters) {
      expect(['HIGH', 'CRITICAL']).toContain(cluster.severity);
    }
  });

  test('highSeverityClusters includes Patna City (CRITICAL fire)', () => {
    const pc = result.highSeverityClusters.find((c) => c.area === 'Patna City');
    expect(pc).toBeDefined();
    expect(pc.severity).toBe('CRITICAL');
  });

  test('highSeverityClusters sorted CRITICAL before HIGH', () => {
    const severities = result.highSeverityClusters.map((c) => c.severity);
    const criticalIdx = severities.indexOf('CRITICAL');
    const highIdx     = severities.indexOf('HIGH');
    if (criticalIdx !== -1 && highIdx !== -1) {
      expect(criticalIdx).toBeLessThan(highIdx);
    }
  });

  test('Maner (LOW severity only) is NOT in highSeverityClusters', () => {
    const maner = result.highSeverityClusters.find((c) => c.area === 'Maner');
    expect(maner).toBeUndefined();
  });

  test('resourceConcernIndicators detects rescue boats keyword', () => {
    const boats = result.resourceConcernIndicators.find((c) => c.concern === 'rescue boats');
    expect(boats).toBeDefined();
    expect(boats.frequency).toBeGreaterThan(0);
  });

  test('resourceConcernIndicators detects medicine keyword', () => {
    const meds = result.resourceConcernIndicators.find((c) => c.concern === 'medicine');
    expect(meds).toBeDefined();
  });

  test('resourceConcernIndicators frequency numbers are non-negative integers', () => {
    for (const c of result.resourceConcernIndicators) {
      expect(Number.isInteger(c.frequency)).toBe(true);
      expect(c.frequency).toBeGreaterThan(0);
    }
  });

  test('resourceConcernIndicators urgencyLevel is a valid severity value', () => {
    for (const c of result.resourceConcernIndicators) {
      expect(svc.VALID_SEVERITY).toContain(c.urgencyLevel);
    }
  });

  test('confidence is between 0 and 1', () => {
    expect(result.confidence).toBeGreaterThan(0);
    expect(result.confidence).toBeLessThanOrEqual(1);
  });

  test('confidence is lower (0.4) for fewer than 3 reports', () => {
    const tiny = [makeReport(), makeReport()];
    const { byBlock: bb } = svc._buildDigest(tiny);
    const r = svc._ruleBasedSummary('Patna', tiny, 24, bb);
    expect(r.confidence).toBe(0.4);
  });

  test('returns empty arrays for district with zero HIGH/CRITICAL reports', () => {
    const safe = [makeReport({ severity: 'LOW' }), makeReport({ severity: 'LOW' }), makeReport({ severity: 'LOW' })];
    const { byBlock: bb } = svc._buildDigest(safe);
    const r = svc._ruleBasedSummary('TestDistrict', safe, 24, bb);
    expect(r.highSeverityClusters).toHaveLength(0);
  });

  test('produces identical output on repeated calls with same input (deterministic)', () => {
    const { byBlock: bb } = svc._buildDigest(PATNA_REPORTS);
    const r1 = svc._ruleBasedSummary('Patna', PATNA_REPORTS, 24, bb);
    const r2 = svc._ruleBasedSummary('Patna', PATNA_REPORTS, 24, bb);
    expect(r1.topAffectedAreas).toEqual(r2.topAffectedAreas);
    expect(r1.highSeverityClusters).toEqual(r2.highSeverityClusters);
    expect(r1.summaryParagraph).toBe(r2.summaryParagraph);
  });
});

// ════════════════════════════════════════════════════════════════════════════
//  generateDistrictSummary — public API (no-API-key → rule-based path)
// ════════════════════════════════════════════════════════════════════════════

describe('generateDistrictSummary — public API', () => {
  test('throws TypeError for non-string district', async () => {
    await expect(svc.generateDistrictSummary(null, [])).rejects.toThrow(TypeError);
    await expect(svc.generateDistrictSummary(123,  [])).rejects.toThrow(TypeError);
  });

  test('throws TypeError for non-array reports', async () => {
    await expect(svc.generateDistrictSummary('Patna', 'bad')).rejects.toThrow(TypeError);
  });

  test('returns empty summary for zero reports', async () => {
    const result = await svc.generateDistrictSummary('Gaya', []);
    expect(result.totalReports).toBe(0);
    expect(result.topAffectedAreas).toHaveLength(0);
    expect(result.highSeverityClusters).toHaveLength(0);
    expect(result.resourceConcernIndicators).toHaveLength(0);
    expect(result.summaryParagraph).toContain('No disaster reports');
    expect(result.summaryParagraph).toContain('Gaya');
  });

  test('empty-report result source is RULE_BASED', async () => {
    const result = await svc.generateDistrictSummary('Gaya', []);
    expect(result.source).toBe('RULE_BASED');
  });

  test('returns all required output contract fields', async () => {
    const result = await svc.generateDistrictSummary('Patna', PATNA_REPORTS);
    expect(result).toHaveProperty('summaryParagraph');
    expect(result).toHaveProperty('topAffectedAreas');
    expect(result).toHaveProperty('highSeverityClusters');
    expect(result).toHaveProperty('resourceConcernIndicators');
    expect(result).toHaveProperty('totalReports');
    expect(result).toHaveProperty('windowHours');
    expect(result).toHaveProperty('generatedAt');
    expect(result).toHaveProperty('source');
    expect(result).toHaveProperty('confidence');
  });

  test('totalReports matches input array length', async () => {
    const result = await svc.generateDistrictSummary('Patna', PATNA_REPORTS);
    expect(result.totalReports).toBe(PATNA_REPORTS.length);
  });

  test('generatedAt is a Date', async () => {
    const result = await svc.generateDistrictSummary('Patna', PATNA_REPORTS);
    expect(result.generatedAt).toBeInstanceOf(Date);
  });

  test('source is RULE_BASED when no API key is set', async () => {
    const result = await svc.generateDistrictSummary('Patna', PATNA_REPORTS);
    expect(result.source).toBe('RULE_BASED');
  });

  test('windowHours defaults to 24', async () => {
    const result = await svc.generateDistrictSummary('Patna', PATNA_REPORTS);
    expect(result.windowHours).toBe(24);
  });

  test('windowHours is overridable via opts', async () => {
    const result = await svc.generateDistrictSummary('Patna', PATNA_REPORTS, { windowHours: 6 });
    expect(result.windowHours).toBe(6);
  });

  test('summaryParagraph does not contain banned adjectives', async () => {
    const result = await svc.generateDistrictSummary('Patna', PATNA_REPORTS);
    for (const word of svc.BANNED_ADJECTIVES) {
      expect(result.summaryParagraph.toLowerCase()).not.toContain(word);
    }
  });

  test('returns valid result for single-report input', async () => {
    const single = [makeReport({ severity: 'HIGH', block: 'Maner', disasterType: 'FLOOD' })];
    const result = await svc.generateDistrictSummary('Patna', single);
    expect(result.totalReports).toBe(1);
    expect(result.topAffectedAreas).toHaveLength(1);
    expect(result.topAffectedAreas[0].area).toBe('Maner');
  });

  test('topAffectedAreas items have required shape', async () => {
    const result = await svc.generateDistrictSummary('Patna', PATNA_REPORTS);
    for (const area of result.topAffectedAreas) {
      expect(area).toHaveProperty('area');
      expect(area).toHaveProperty('reportCount');
      expect(area).toHaveProperty('dominantType');
      expect(typeof area.reportCount).toBe('number');
    }
  });

  test('highSeverityClusters items have required shape', async () => {
    const result = await svc.generateDistrictSummary('Patna', PATNA_REPORTS);
    for (const cluster of result.highSeverityClusters) {
      expect(cluster).toHaveProperty('area');
      expect(cluster).toHaveProperty('severity');
      expect(cluster).toHaveProperty('reportCount');
      expect(cluster).toHaveProperty('types');
      expect(['HIGH', 'CRITICAL']).toContain(cluster.severity);
    }
  });

  test('resourceConcernIndicators items have required shape', async () => {
    const result = await svc.generateDistrictSummary('Patna', PATNA_REPORTS);
    for (const c of result.resourceConcernIndicators) {
      expect(c).toHaveProperty('concern');
      expect(c).toHaveProperty('frequency');
      expect(c).toHaveProperty('urgencyLevel');
      expect(svc.VALID_SEVERITY).toContain(c.urgencyLevel);
    }
  });

  test('confidence is between 0 and 1', async () => {
    const result = await svc.generateDistrictSummary('Patna', PATNA_REPORTS);
    expect(result.confidence).toBeGreaterThanOrEqual(0);
    expect(result.confidence).toBeLessThanOrEqual(1);
  });

  test('negative windowHours is overridden to default 24', async () => {
    const result = await svc.generateDistrictSummary('Patna', PATNA_REPORTS, { windowHours: -5 });
    expect(result.windowHours).toBe(24);
  });
});
