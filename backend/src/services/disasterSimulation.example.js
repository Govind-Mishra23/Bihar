'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  disasterSimulation.example.js
 *
 *  Executable demonstration of the Disaster Impact Simulation Service.
 *
 *  Run:
 *    node backend/src/services/disasterSimulation.example.js
 *
 *  Four examples are shown, escalating in complexity:
 *    1.  Single factor delta (rainfall spike)
 *    2.  Multiple factors simultaneously (compound event)
 *    3.  Resource-injection scenario (shortage improves)
 *    4.  Multi-scenario comparison (five named scenarios ranked)
 * ════════════════════════════════════════════════════════════════════════════
 */

const {
  simulateImpact,
  simulateMultiple,
} = require('./disasterSimulation.service');

// ─────────────────────────────────────────────────────────────────────────────
//  SHARED BASE DISTRICT DATA
//  Represents a mid-tier district at moderate baseline risk.
// ─────────────────────────────────────────────────────────────────────────────

const BASE_DISTRICT = {
  rainfallIndex:         55,   // slightly above normal monsoon levels
  citizenReportSurge:    40,   // moderate report volume increase
  resourceShortageLevel: 30,   // resources partially stretched
  historicalFloodFactor: 60,   // flood-prone zone, documented history
};

// Baseline:
//   riskScore = (0.40×55) + (0.30×40) + (0.20×30) + (0.10×60)
//             = 22.00 + 12.00 + 6.00 + 6.00
//             = 46.00  →  Moderate alert

const HR  = '─'.repeat(70);
const HR2 = '═'.repeat(70);

function fmt(v, dp = 2) {
  if (v === null || v === undefined) return 'n/a';
  return Number(v).toFixed(dp);
}

function printFactorTable(factorChanges) {
  console.log(
    '  Factor                   Base  →  Simulated   Clamped  ContribΔ'
  );
  console.log('  ' + '-'.repeat(65));
  for (const fc of factorChanges) {
    const label = fc.factor.padEnd(24);
    const base  = String(fc.baseValue).padEnd(6);
    const sim   = String(fc.simulatedClamped).padEnd(10);
    const clamp = fc.wasClamped ? `(raw ${fc.simulatedRaw})` : '';
    const contrib = (fc.contributionDelta >= 0 ? '+' : '') + fmt(fc.contributionDelta);
    console.log(`  ${label} ${base} → ${sim} ${clamp.padEnd(18)} ${contrib}`);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
//  EXAMPLE 1 — Single Factor Delta  (extreme rainfall event)
// ═════════════════════════════════════════════════════════════════════════════

console.log('\n' + HR2);
console.log('  EXAMPLE 1: Single Factor Delta — Extreme Rainfall (+35)');
console.log(HR2);

const ex1 = simulateImpact({
  baseInputs:   BASE_DISTRICT,
  scenarioName: 'Extreme Rainfall Spike',
  changes: {
    rainfallIndex: { delta: +35 },   // rainfall jumps from 55 → 90
  },
});

console.log(`\n  Baseline score : ${ex1.baseline.riskScore}  (${ex1.baseline.alertLevel})`);
console.log(`  Simulated score: ${ex1.simulated.riskScore}  (${ex1.simulated.alertLevel})`);
console.log(`  Score delta    : ${ex1.delta.riskScore >= 0 ? '+' : ''}${ex1.delta.riskScore}`);
console.log(`  Direction      : ${ex1.delta.direction}`);
console.log(`  Severity       : ${ex1.delta.severity}`);
console.log(`  Alert changed  : ${ex1.delta.alertLevelChanged}\n`);
printFactorTable(ex1.factorChanges);
console.log(`\n  Explanation:\n  ${ex1.explanation.replace(/\. /g, '.\n  ')}`);

// ═════════════════════════════════════════════════════════════════════════════
//  EXAMPLE 2 — Compound Event (rainfall spike + report surge + supply depletion)
// ═════════════════════════════════════════════════════════════════════════════

console.log('\n\n' + HR2);
console.log('  EXAMPLE 2: Compound Event — Rain + Surge + Supply Depletion');
console.log(HR2);

const ex2 = simulateImpact({
  baseInputs:   BASE_DISTRICT,
  scenarioName: 'Compound Flood Event',
  changes: {
    rainfallIndex:         { delta:      +30 },   // 55 → 85
    citizenReportSurge:    { multiplier:   2 },   // 40 → 80 (doubled)
    resourceShortageLevel: { delta:      +25 },   // 30 → 55
  },
});

console.log(`\n  Baseline score : ${ex2.baseline.riskScore}  (${ex2.baseline.alertLevel})`);
console.log(`  Simulated score: ${ex2.simulated.riskScore}  (${ex2.simulated.alertLevel})`);
console.log(`  Score delta    : ${ex2.delta.riskScore >= 0 ? '+' : ''}${ex2.delta.riskScore}`);
console.log(`  Direction      : ${ex2.delta.direction}`);
console.log(`  Severity       : ${ex2.delta.severity}`);
console.log(`  Alert changed  : ${ex2.delta.alertLevelChanged}\n`);
printFactorTable(ex2.factorChanges);
console.log(`\n  Explanation:\n  ${ex2.explanation.replace(/\. /g, '.\n  ')}`);

// ═════════════════════════════════════════════════════════════════════════════
//  EXAMPLE 3 — Resource Injection (shortage level improves)
//  "What if we pre-position enough resources to cut the shortage by half?"
// ═════════════════════════════════════════════════════════════════════════════

console.log('\n\n' + HR2);
console.log('  EXAMPLE 3: Resource Injection — Shortage Halved');
console.log(HR2);

const ex3 = simulateImpact({
  baseInputs:   BASE_DISTRICT,
  scenarioName: 'Pre-positioned Resource Buffer',
  changes: {
    resourceShortageLevel: { multiplier: 0.5 },   // 30 → 15 (halved)
  },
});

console.log(`\n  Baseline score : ${ex3.baseline.riskScore}  (${ex3.baseline.alertLevel})`);
console.log(`  Simulated score: ${ex3.simulated.riskScore}  (${ex3.simulated.alertLevel})`);
console.log(`  Score delta    : ${ex3.delta.riskScore >= 0 ? '+' : ''}${ex3.delta.riskScore}`);
console.log(`  Direction      : ${ex3.delta.direction}`);
console.log(`  Severity       : ${ex3.delta.severity}`);
console.log(`  Alert changed  : ${ex3.delta.alertLevelChanged}\n`);
printFactorTable(ex3.factorChanges);
console.log(`\n  Explanation:\n  ${ex3.explanation.replace(/\. /g, '.\n  ')}`);

// ═════════════════════════════════════════════════════════════════════════════
//  EXAMPLE 4 — Clamping behaviour
//  "What if rainfall is already at 90 and we add another +30?"
// ═════════════════════════════════════════════════════════════════════════════

console.log('\n\n' + HR2);
console.log('  EXAMPLE 4: Clamping — Rainfall Overflows [0,100]');
console.log(HR2);

const ex4 = simulateImpact({
  baseInputs: {
    rainfallIndex:         90,
    citizenReportSurge:    70,
    resourceShortageLevel: 50,
    historicalFloodFactor: 80,
  },
  scenarioName: 'Overflow Clamp Test',
  changes: {
    rainfallIndex: { delta: +30 },   // 90+30=120 → clamped to 100
  },
});

console.log(`\n  Baseline score : ${ex4.baseline.riskScore}  (${ex4.baseline.alertLevel})`);
console.log(`  Simulated score: ${ex4.simulated.riskScore}  (${ex4.simulated.alertLevel})`);
console.log(`  Score delta    : ${ex4.delta.riskScore >= 0 ? '+' : ''}${ex4.delta.riskScore}`);
console.log(`  rainfallIndex  : 90 + 30 = 120 → clamped to 100\n`);
printFactorTable(ex4.factorChanges);
console.log(`\n  Explanation:\n  ${ex4.explanation.replace(/\. /g, '.\n  ')}`);

// ═════════════════════════════════════════════════════════════════════════════
//  EXAMPLE 5 — Multi-Scenario Comparison (five named scenarios)
// ═════════════════════════════════════════════════════════════════════════════

console.log('\n\n' + HR2);
console.log('  EXAMPLE 5: Multi-Scenario Comparison — Five Named Scenarios');
console.log(HR2);

const multi = simulateMultiple({
  baseInputs: BASE_DISTRICT,
  scenarios: [
    {
      name: 'Mild Rain',
      changes: { rainfallIndex: { delta: +10 } },
    },
    {
      name: 'Moderate Flood',
      changes: {
        rainfallIndex:      { delta: +25 },
        citizenReportSurge: { delta: +20 },
      },
    },
    {
      name: 'Severe Flood + Supply Collapse',
      changes: {
        rainfallIndex:         { absolute: 95 },
        citizenReportSurge:    { absolute: 90 },
        resourceShortageLevel: { absolute: 80 },
      },
    },
    {
      name: 'Resource Pre-Positioned',
      changes: {
        resourceShortageLevel: { absolute: 5 },
      },
    },
    {
      name: 'Post-Flood Recovery',
      changes: {
        rainfallIndex:         { delta: -20 },
        citizenReportSurge:    { delta: -15 },
        resourceShortageLevel: { delta: -10 },
      },
    },
  ],
});

console.log(
  `\n  Baseline: riskScore=${multi.baselineRiskScore}  alertLevel=${multi.baselineAlertLevel}\n`
);
console.log(
  '  Rank  Scenario                          Score  Alert     Δ Score  Direction  Severity'
);
console.log('  ' + '-'.repeat(87));

for (const row of multi.comparison) {
  const name  = row.scenarioName.padEnd(34);
  const score = row.riskScore !== null ? fmt(row.riskScore).padEnd(7) : 'ERROR  ';
  const alert = row.alertLevel !== null ? (row.alertLevel || '').padEnd(10) : 'n/a       ';
  const delta = row.riskDelta !== null
    ? ((row.riskDelta >= 0 ? '+' : '') + fmt(row.riskDelta)).padEnd(9)
    : 'n/a      ';
  const dir   = (row.direction || '').padEnd(11);
  const sev   = row.severity || row.error || '';
  console.log(`  [${row.rank}]   ${name} ${score} ${alert} ${delta} ${dir} ${sev}`);
}

console.log(
  `\n  Most dangerous scenario: "${multi.comparison[0].scenarioName}" ` +
  `→ riskScore ${multi.comparison[0].riskScore} (${multi.comparison[0].alertLevel})`
);
console.log(
  `  Safest scenario: "${multi.comparison[multi.comparison.length - 1].scenarioName}" ` +
  `→ riskScore ${multi.comparison[multi.comparison.length - 1].riskScore}`
);

console.log('\n' + HR2 + '\n');
