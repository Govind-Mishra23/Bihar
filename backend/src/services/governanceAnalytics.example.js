'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  governanceAnalytics.example.js
 *
 *  Demonstrates the Governance Performance Analytics Service.
 *
 *  CONTENTS
 *  ────────
 *  1. Call patterns for each of the 5 KPI functions
 *  2. Full raw aggregation pipelines (copy-paste into mongosh / Compass)
 *  3. Expected output shapes with representative values
 *  4. Recommended index DDL (run once on deployment)
 *  5. Performance optimisation tips
 *
 *  NOTE: This file does NOT connect to MongoDB.  It is a reference document.
 *        To run the service in your application, require the service module
 *        inside an async route handler or background job.
 * ════════════════════════════════════════════════════════════════════════════
 */

// ─────────────────────────────────────────────────────────────────────────────
//  HOW TO USE IN YOUR APPLICATION
// ─────────────────────────────────────────────────────────────────────────────

/*
const {
  getAvgVerificationTime,
  getAvgTimeToAction,
  getCampOvercrowdingIncidents,
  getResourceShortageFrequency,
  getAlertEscalationFrequency,
  getGovernanceDashboard,
} = require('./governanceAnalytics.service');

// ── 1. Overall metrics for the full state, current month ────────────────────

const dashboard = await getGovernanceDashboard({
  from:    '2026-03-01',
  to:      '2026-03-05',
  groupBy: 'overall',
});
console.log(JSON.stringify(dashboard, null, 2));


// ── 2. Single-district scope — Patna ────────────────────────────────────────

const patna = await getGovernanceDashboard({
  district: 'Patna',
  from:     '2026-01-01',
  groupBy:  'overall',
});


// ── 3. Per-district breakdown — compare all districts ───────────────────────

const allDistricts = await getGovernanceDashboard({
  from:    '2026-01-01',
  to:      '2026-03-05',
  groupBy: 'district',
});


// ── 4. Individual KPI — verification time for Muzaffarpur ───────────────────

const verif = await getAvgVerificationTime({
  district: 'Muzaffarpur',
  from:     '2026-02-01',
  to:       '2026-02-28',
  groupBy:  'overall',
});
// { sampleCount: 47, avgMs: 14400000, avgFormatted: '4.0 hrs', minMs: 180000, maxMs: 86400000 }


// ── 5. Camp overcrowding — historical incidents this flood season ────────────

const crowding = await getCampOvercrowdingIncidents({
  from:    '2026-01-01',
  groupBy: 'district',
});
// { historical: [ { district: 'Darbhanga', totalIncidents: 12, affectedCampCount: 4, ... } ],
//   liveSnapshot: [ { district: 'Darbhanga', fullCamps: 3, overallOccupancyPct: 92.4, ... } ] }
*/

// ─────────────────────────────────────────────────────────────────────────────
//  SECTION 2 — RAW AGGREGATION PIPELINES
//  (Copy-paste into mongosh or Compass to inspect query plans)
// ─────────────────────────────────────────────────────────────────────────────

const PIPELINES = {};

/*
 * ── 2a. Average Verification Time ───────────────────────────────────────────
 *
 * Collection : disasterReports
 * Covers     : idx_district_status  { district: 1, status: 1 }
 *
 * mongosh usage:
 *   db.disasterReports.aggregate(PIPELINES.avgVerificationTime)
 */
PIPELINES.avgVerificationTime = [
  {
    $match: {
      status:    { $in: ['VERIFIED', 'ACTIONED', 'CLOSED'] },
      district:  'Patna',                          // remove for state-wide
      createdAt: { $gte: new Date('2026-01-01') },
    },
  },
  {
    // Extract the timestamp of the first VERIFIED log entry
    $addFields: {
      _verifiedEntry: {
        $arrayElemAt: [
          {
            $filter: {
              input: '$verificationLog',
              as:    'entry',
              cond:  { $eq: ['$$entry.action', 'VERIFIED'] },
            },
          },
          0,
        ],
      },
    },
  },
  { $match: { _verifiedEntry: { $ne: null } } },
  {
    $addFields: {
      _verificationMs: { $subtract: ['$_verifiedEntry.timestamp', '$createdAt'] },
    },
  },
  { $match: { _verificationMs: { $gt: 0 } } },
  {
    $group: {
      _id:   null,
      avgMs: { $avg: '$_verificationMs' },
      minMs: { $min: '$_verificationMs' },
      maxMs: { $max: '$_verificationMs' },
      count: { $sum: 1 },
    },
  },
  {
    $project: {
      _id:         0,
      sampleCount: '$count',
      avgMs:       { $round: ['$avgMs', 0] },
      minMs:       { $round: ['$minMs', 0] },
      maxMs:       { $round: ['$maxMs', 0] },
    },
  },
];

/*
 * ── 2b. Average Time to Action ──────────────────────────────────────────────
 *
 * Collection : disasterReports
 * New index  : { district: 1, status: 1, promotedAt: 1 }
 */
PIPELINES.avgTimeToAction = [
  {
    $match: {
      status:     'ACTIONED',
      promotedAt: { $ne: null },
      createdAt:  { $gte: new Date('2026-01-01') },
    },
  },
  {
    $addFields: {
      _actionMs: { $subtract: ['$promotedAt', '$createdAt'] },
    },
  },
  { $match: { _actionMs: { $gt: 0 } } },
  {
    $group: {
      _id:   '$district',             // remove '$district' for state-wide
      avgMs: { $avg: '$_actionMs' },
      minMs: { $min: '$_actionMs' },
      maxMs: { $max: '$_actionMs' },
      count: { $sum: 1 },
    },
  },
  {
    $project: {
      _id:         0,
      district:    '$_id',
      sampleCount: '$count',
      avgMs:       { $round: ['$avgMs', 0] },
    },
  },
  { $sort: { avgMs: 1 } },
];

/*
 * ── 2c. Camp Overcrowding (historical) ──────────────────────────────────────
 *
 * Collection : reliefCamps
 * New index  : { district: 1, 'statusHistory.to': 1, 'statusHistory.changedAt': -1 }
 */
PIPELINES.campOvercrowdingHistorical = [
  { $match: { district: 'Darbhanga' } },             // omit for state-wide
  {
    $addFields: {
      _fullTransitions: {
        $filter: {
          input: '$statusHistory',
          as:    'entry',
          cond:  {
            $and: [
              { $eq:  ['$$entry.to', 'FULL'] },
              { $gte: ['$$entry.changedAt', new Date('2026-01-01')] },
            ],
          },
        },
      },
      _occupancyPct: {
        $cond: [
          { $gt: ['$totalCapacity', 0] },
          { $round: [{ $multiply: [{ $divide: ['$currentOccupancy', '$totalCapacity'] }, 100] }, 1] },
          null,
        ],
      },
    },
  },
  { $match: { $expr: { $gt: [{ $size: '$_fullTransitions' }, 0] } } },
  {
    $group: {
      _id:               '$district',
      totalIncidents:    { $sum: { $size: '$_fullTransitions' } },
      affectedCampCount: { $sum: 1 },
      maxOccupancyPct:   { $max: '$_occupancyPct' },
      avgOccupancyPct:   { $avg: '$_occupancyPct' },
    },
  },
  {
    $project: {
      _id:               0,
      district:          '$_id',
      totalIncidents:    1,
      affectedCampCount: 1,
      avgOccupancyPct:   { $round: ['$avgOccupancyPct', 1] },
      maxOccupancyPct:   1,
    },
  },
  { $sort: { totalIncidents: -1 } },
];

/*
 * ── 2d. Resource Shortage Frequency ─────────────────────────────────────────
 *
 * Collection : resources
 * New index  : { district: 1, 'thresholdAlert.alertLevel': 1, status: 1 }
 *
 * KEY INSIGHT: alertLevel is computed and STORED by the pre-save hook on every
 * write — this query does no math at all, just an indexed equality check.
 */
PIPELINES.resourceShortages = [
  {
    $match: {
      'thresholdAlert.isEnabled':  true,
      'thresholdAlert.alertLevel': { $ne: 'OK' },
      status: { $nin: ['DECOMMISSIONED', 'EXPIRED'] },
    },
  },
  {
    $group: {
      _id: {
        district:     '$district',
        resourceType: '$resourceType',
        alertLevel:   '$thresholdAlert.alertLevel',
      },
      count:          { $sum: 1 },
      totalAvailable: { $sum: '$quantityAvailable' },
      totalQuantity:  { $sum: '$totalQuantity' },
    },
  },
  {
    $group: {
      _id:           '$_id.district',
      breakdown:     { $push: { resourceType: '$_id.resourceType', alertLevel: '$_id.alertLevel', count: '$count' } },
      totalAffected: { $sum: '$count' },
      criticalCount: { $sum: { $cond: [{ $eq: ['$_id.alertLevel', 'CRITICAL'] }, '$count', 0] } },
      warningCount:  { $sum: { $cond: [{ $eq: ['$_id.alertLevel', 'WARNING'] }, '$count', 0] } },
    },
  },
  {
    $project: {
      _id:           0,
      district:      '$_id',
      totalAffected: 1,
      criticalCount: 1,
      warningCount:  1,
      breakdown:     1,
    },
  },
  { $sort: { criticalCount: -1, totalAffected: -1 } },
];

/*
 * ── 2e. Alert Escalation Frequency ──────────────────────────────────────────
 *
 * Collection : disasterEvents
 * New index  : { 'timeline.toStatus': 1 }
 *
 * Uses $filter on timeline — stays 1:1 with documents, avoids $unwind fan-out.
 */
PIPELINES.alertEscalations = [
  { $match: { createdAt: { $gte: new Date('2026-01-01') } } },
  {
    $addFields: {
      _escalationCount: {
        $size: {
          $filter: {
            input: { $ifNull: ['$timeline', []] },
            as:    't',
            cond:  { $eq: ['$$t.toStatus', 'ESCALATED'] },
          },
        },
      },
    },
  },
  { $match: { _escalationCount: { $gt: 0 } } },
  {
    $group: {
      _id:             '$type',
      escalationCount: { $sum: '$_escalationCount' },
      disasterCount:   { $sum: 1 },
      maxEscalations:  { $max: '$_escalationCount' },
    },
  },
  {
    $project: {
      _id:             0,
      disasterType:    '$_id',
      escalationCount: 1,
      disasterCount:   1,
      maxEscalations:  1,
    },
  },
  { $sort: { escalationCount: -1 } },
];

// ─────────────────────────────────────────────────────────────────────────────
//  SECTION 3 — EXPECTED OUTPUT SHAPES
// ─────────────────────────────────────────────────────────────────────────────

const EXPECTED_OUTPUT = {};

EXPECTED_OUTPUT.avgVerificationTime = {
  sampleCount:  142,
  avgMs:        14_400_000,
  avgFormatted: '4.0 hrs',
  minMs:        180_000,   // 3 minutes (fastest triage)
  maxMs:        86_400_000, // 24 hours (slowest triage)
};

EXPECTED_OUTPUT.avgVerificationTime_byDistrict = [
  { district: 'Patna',       sampleCount: 38, avgMs: 9_000_000,  avgFormatted: '2.5 hrs' },
  { district: 'Muzaffarpur', sampleCount: 31, avgMs: 12_600_000, avgFormatted: '3.5 hrs' },
  { district: 'Darbhanga',   sampleCount: 27, avgMs: 18_000_000, avgFormatted: '5.0 hrs' },
  { district: 'Bhagalpur',   sampleCount: 24, avgMs: 21_600_000, avgFormatted: '6.0 hrs' },
  { district: 'Sitamarhi',   sampleCount: 22, avgMs: 25_200_000, avgFormatted: '7.0 hrs' },
];

EXPECTED_OUTPUT.avgTimeToAction = {
  sampleCount:  89,
  avgMs:        28_800_000,
  avgFormatted: '8.0 hrs',
  minMs:        3_600_000,   // 1 hour — rapid-response ACTIONED
  maxMs:        259_200_000, // 72 hours — slow escalation
};

EXPECTED_OUTPUT.campOvercrowding = {
  historical: {
    totalIncidents:    37,
    affectedCampCount: 14,
    avgOccupancyPct:   96.3,
    maxOccupancyPct:   100,
  },
  liveSnapshot: {
    totalCamps:          28,
    fullCamps:           5,
    activeCamps:         21,
    totalCapacity:       14_200,
    totalOccupancy:      11_850,
    totalVulnerable:     2_340,
    availableSlots:      2_350,
    overallOccupancyPct: 83.5,
  },
};

EXPECTED_OUTPUT.campOvercrowding_byDistrict = {
  historical: [
    { district: 'Darbhanga',   totalIncidents: 12, affectedCampCount: 4, maxOccupancyPct: 100 },
    { district: 'Muzaffarpur', totalIncidents: 9,  affectedCampCount: 3, maxOccupancyPct: 100 },
    { district: 'Saharsa',     totalIncidents: 8,  affectedCampCount: 3, maxOccupancyPct: 100 },
  ],
  liveSnapshot: [
    { district: 'Darbhanga',   fullCamps: 3, overallOccupancyPct: 92.4, availableSlots: 145 },
    { district: 'Muzaffarpur', fullCamps: 2, overallOccupancyPct: 88.7, availableSlots: 280 },
    { district: 'Patna',       fullCamps: 0, overallOccupancyPct: 61.2, availableSlots: 1180 },
  ],
};

EXPECTED_OUTPUT.resourceShortages = {
  totals: { totalAffected: 34, criticalCount: 12, warningCount: 22 },
  byDistrict: [
    {
      district:      'Darbhanga',
      totalAffected: 11,
      criticalCount: 5,
      warningCount:  6,
      breakdown: [
        { resourceType: 'BOAT',        alertLevel: 'CRITICAL', count: 2 },
        { resourceType: 'FOOD_PACKET', alertLevel: 'CRITICAL', count: 3 },
        { resourceType: 'MEDICINE_KIT',alertLevel: 'WARNING',  count: 4 },
        { resourceType: 'TENT',        alertLevel: 'WARNING',  count: 2 },
      ],
    },
    {
      district:      'Muzaffarpur',
      totalAffected: 8,
      criticalCount: 4,
      warningCount:  4,
      breakdown: [
        { resourceType: 'RESCUE_VEHICLE', alertLevel: 'CRITICAL', count: 1 },
        { resourceType: 'AMBULANCE',      alertLevel: 'CRITICAL', count: 2 },
        { resourceType: 'GENERATOR',      alertLevel: 'CRITICAL', count: 1 },
        { resourceType: 'BLANKET',        alertLevel: 'WARNING',  count: 4 },
      ],
    },
  ],
  byType: [
    { resourceType: 'FOOD_PACKET',    totalAffected: 7, criticalCount: 4, warningCount: 3, totalAvailable: 1200  },
    { resourceType: 'MEDICINE_KIT',   totalAffected: 6, criticalCount: 2, warningCount: 4, totalAvailable: 85    },
    { resourceType: 'BOAT',           totalAffected: 5, criticalCount: 3, warningCount: 2, totalAvailable: 4     },
    { resourceType: 'AMBULANCE',      totalAffected: 4, criticalCount: 3, warningCount: 1, totalAvailable: 2     },
    { resourceType: 'RESCUE_VEHICLE', totalAffected: 4, criticalCount: 2, warningCount: 2, totalAvailable: 3     },
  ],
};

EXPECTED_OUTPUT.alertEscalations = {
  totals: { totalEscalations: 17, totalDisasters: 11 },
  byType: [
    { disasterType: 'FLOOD',      escalationCount: 9,  disasterCount: 6, maxEscalations: 3 },
    { disasterType: 'CYCLONE',    escalationCount: 4,  disasterCount: 3, maxEscalations: 2 },
    { disasterType: 'EARTHQUAKE', escalationCount: 3,  disasterCount: 2, maxEscalations: 2 },
    { disasterType: 'FIRE',       escalationCount: 1,  disasterCount: 1, maxEscalations: 1 },
  ],
};

EXPECTED_OUTPUT.dashboard = {
  period: {
    from:        '2026-01-01T00:00:00.000Z',
    to:          '2026-03-05T00:00:00.000Z',
    generatedAt: '2026-03-05T12:00:00.000Z',
  },
  scope: { district: 'Patna', groupBy: 'overall' },
  metrics: {
    avgVerificationTime: EXPECTED_OUTPUT.avgVerificationTime,
    avgTimeToAction:     EXPECTED_OUTPUT.avgTimeToAction,
    campOvercrowding:    EXPECTED_OUTPUT.campOvercrowding,
    resourceShortages:   EXPECTED_OUTPUT.resourceShortages,
    alertEscalations:    EXPECTED_OUTPUT.alertEscalations,
  },
};

// ─────────────────────────────────────────────────────────────────────────────
//  SECTION 4 — RECOMMENDED INDEX DDL
//  Run these once during deployment (idempotent — createIndex is a no-op
//  if the index already exists with the same key pattern and options).
// ─────────────────────────────────────────────────────────────────────────────

const INDEX_DDL = `
/* ═══════════════════════════════════════════════════════
   Run in mongosh against your BDIRS database
   ═══════════════════════════════════════════════════════ */

use bdirs;

// ── REPORT: Metric 2 — time to action query
// Covers: { status: 'ACTIONED', promotedAt: { $ne: null }, district }
// Without this index, Mongo falls back to idx_district_status then filters promotedAt post-scan.
db.disasterReports.createIndex(
  { district: 1, status: 1, promotedAt: 1 },
  { name: 'idx_district_status_promotedAt', background: true }
);

// ── REPORT: Metrics 1 & 2 — date-range filtered verification queries
// Extends the existing idx_district_status to cover createdAt range predicates.
db.disasterReports.createIndex(
  { district: 1, status: 1, createdAt: -1 },
  { name: 'idx_district_status_createdAt', background: true }
);

// ── RELIEFCAMP: Metric 3 — historical overcrowding pipeline stage 1
// statusHistory is a sub-document array; a compound include on .to enables
// MongoDB to skip documents where statusHistory never has to='FULL'.
// NOTE: sub-document field indexes help $match on the array element level,
// but $filter still scans the array in-document after the index narrow.
db.reliefCamps.createIndex(
  { district: 1, 'statusHistory.to': 1, 'statusHistory.changedAt': -1 },
  { name: 'idx_camp_district_statusHistory', background: true }
);

// ── RESOURCE: Metric 4 — shortage snapshot
// alertLevel is stored (not computed at query time) — this index makes
// the full $match Stage 1 a single B-tree lookup, covering all three fields.
db.resources.createIndex(
  { district: 1, 'thresholdAlert.alertLevel': 1, status: 1 },
  { name: 'idx_resource_district_alertLevel_status', background: true }
);

// ── DISASTER: Metric 5 — escalation frequency
// timeline is an array of sub-documents; an index on .toStatus lets Mongo
// narrow candidate disasters before scanning the array with $filter.
db.disasterEvents.createIndex(
  { 'timeline.toStatus': 1, createdAt: -1 },
  { name: 'idx_disaster_timeline_toStatus_createdAt', background: true }
);
`;

// ─────────────────────────────────────────────────────────────────────────────
//  SECTION 5 — PERFORMANCE OPTIMISATION TIPS
// ─────────────────────────────────────────────────────────────────────────────

const OPTIMISATION_TIPS = `
╔══════════════════════════════════════════════════════════════════════════════╗
║              GOVERNANCE ANALYTICS — PERFORMANCE OPTIMISATION TIPS          ║
╚══════════════════════════════════════════════════════════════════════════════╝

───────────────────────────────────────────────────────────────────────────────
TIP 1 — ALWAYS $match first, $unwind / $addFields after
───────────────────────────────────────────────────────────────────────────────
An $addFields or $unwind applied before $match forces Mongo to process EVERY
document in the collection.  All 5 pipelines in this service put the tightest
$match in Stage 1, so the index can skip 90%+ of documents before any
in-memory work begins.

 BAD  → $unwind: '$verificationLog'  then  $match: { action: 'VERIFIED' }
 GOOD → $match first  then  $addFields with $filter (stays 1:1)

───────────────────────────────────────────────────────────────────────────────
TIP 2 — Use $filter + $size over $unwind for array subsets
───────────────────────────────────────────────────────────────────────────────
$unwind turns 1 document with an N-element array into N documents.
$filter preserves 1:1 document ratio and can be combined with $size or
$arrayElemAt.  For Metrics 1, 3, and 5 this avoids up to 50× fan-out in
heavy documents (verificationLog can have 10+ entries; timeline can have 20+).

───────────────────────────────────────────────────────────────────────────────
TIP 3 — getGovernanceDashboard uses Promise.all (all 5 queries run in parallel)
───────────────────────────────────────────────────────────────────────────────
Total dashboard latency ≈ max(individual latency) not sum.
On a well-indexed replica-set, all 5 aggregations complete in <50 ms each.
Typical dashboard wall-clock time: ~60 ms.

───────────────────────────────────────────────────────────────────────────────
TIP 4 — Cache the dashboard for state-level non-realtime displays
───────────────────────────────────────────────────────────────────────────────
The dashboard is called on every page-load of the admin panel.  Cache the
response in Redis with a 5-minute TTL unless district-level scoping is needed.

  const CACHE_KEY = \`govDashboard:\${district ?? 'all'}:\${from}:\${to}\`;
  const cached = await redis.get(CACHE_KEY);
  if (cached) return JSON.parse(cached);

  const data = await getGovernanceDashboard(opts);
  await redis.set(CACHE_KEY, JSON.stringify(data), 'EX', 300);   // 5 min TTL
  return data;

───────────────────────────────────────────────────────────────────────────────
TIP 5 — Use $allowDiskUse for state-wide queries exceeding 100 MB sort limit
───────────────────────────────────────────────────────────────────────────────
On large deployments (100 k+ reports), Metric 1's $group stage may exceed the
default 100 MB in-memory sort/aggregate limit.  Pass allowDiskUse: true:

  const rows = await Report.aggregate(pipeline, { allowDiskUse: true });

───────────────────────────────────────────────────────────────────────────────
TIP 6 — Materialised views for SLA reporting
───────────────────────────────────────────────────────────────────────────────
For daily SLA reports (board-level governance), pre-compute Metrics 1 & 2
nightly into a GovernanceSnapshot collection via a cron job.  Serve dashboards
from the snapshot — zero aggregation cost on read.

  // Cron: daily at 01:00 IST
  const snap = await getGovernanceDashboard({ from: yesterday, to: today });
  await GovernanceSnapshot.create({ date: today, ...snap });

───────────────────────────────────────────────────────────────────────────────
TIP 7 — Partial index on thresholdAlert.alertLevel (Resource)
───────────────────────────────────────────────────────────────────────────────
Only ~10–20% of resources are ever at WARNING/CRITICAL.  A partial index
covers ONLY those documents, saving index storage and write overhead:

  db.resources.createIndex(
    { district: 1, 'thresholdAlert.alertLevel': 1, status: 1 },
    {
      name:             'idx_resource_alerts_partial',
      partialFilterExpression: { 'thresholdAlert.alertLevel': { $ne: 'OK' } },
      background: true,
    }
  );

This is ~5-10× smaller than a covering index on all resources.

───────────────────────────────────────────────────────────────────────────────
TIP 8 — Use explain() to verify index coverage before deploying
───────────────────────────────────────────────────────────────────────────────
  db.disasterReports.explain('executionStats').aggregate(
    PIPELINES.avgVerificationTime
  );
  // Look for: IXSCAN (not COLLSCAN) and nDocsExamined << nReturned ratio

───────────────────────────────────────────────────────────────────────────────
`;

// ─────────────────────────────────────────────────────────────────────────────
//  PRINT EVERYTHING
// ─────────────────────────────────────────────────────────────────────────────

console.log('══════════════════════════════════════════════════════════════');
console.log('   GOVERNANCE ANALYTICS SERVICE — Reference & Example Output');
console.log('══════════════════════════════════════════════════════════════\n');

console.log('── SECTION 1: Example Call Signatures ───────────────────────');
console.log(`
  // Overall dashboard (state-wide, this week)
  getGovernanceDashboard({ from: '2026-03-01', to: '2026-03-05', groupBy: 'overall' })

  // District-scoped dashboard
  getGovernanceDashboard({ district: 'Darbhanga', groupBy: 'overall' })

  // Per-district breakdown
  getGovernanceDashboard({ from: '2026-01-01', groupBy: 'district' })

  // Single KPI — verification time
  getAvgVerificationTime({ district: 'Muzaffarpur', from: '2026-02-01', groupBy: 'overall' })

  // Single KPI — resource shortages (no date range — always returns current state)
  getResourceShortageFrequency({ groupBy: 'district' })
`);

console.log('\n── SECTION 2: Raw Pipelines (Keys Only) ────────────────────');
for (const [name, pipe] of Object.entries(PIPELINES)) {
  console.log(`\n  ${name} — ${pipe.length} stages:`);
  pipe.forEach((stage, i) => {
    const key = Object.keys(stage)[0];
    console.log(`    Stage ${i + 1}: ${key}`);
  });
}

console.log('\n\n── SECTION 3: Expected Output Shapes ────────────────────────');

console.log('\n  [Metric 1] avgVerificationTime (overall):');
console.log(' ', JSON.stringify(EXPECTED_OUTPUT.avgVerificationTime, null, 4));

console.log('\n  [Metric 1] avgVerificationTime (by district, top 3):');
console.log(' ', JSON.stringify(EXPECTED_OUTPUT.avgVerificationTime_byDistrict.slice(0, 3), null, 4));

console.log('\n  [Metric 2] avgTimeToAction (overall):');
console.log(' ', JSON.stringify(EXPECTED_OUTPUT.avgTimeToAction, null, 4));

console.log('\n  [Metric 3] campOvercrowding (overall):');
console.log(' ', JSON.stringify(EXPECTED_OUTPUT.campOvercrowding, null, 4));

console.log('\n  [Metric 4] resourceShortages (overall totals):');
console.log(' ', JSON.stringify(EXPECTED_OUTPUT.resourceShortages.totals, null, 4));

console.log('\n  [Metric 4] top 2 shortage districts:');
console.log(' ', JSON.stringify(EXPECTED_OUTPUT.resourceShortages.byDistrict.slice(0, 2), null, 4));

console.log('\n  [Metric 5] alertEscalations:');
console.log(' ', JSON.stringify(EXPECTED_OUTPUT.alertEscalations, null, 4));

console.log('\n\n── SECTION 4: Index DDL ─────────────────────────────────────');
console.log(INDEX_DDL);

console.log('\n── SECTION 5: Optimisation Tips ─────────────────────────────');
console.log(OPTIMISATION_TIPS);
