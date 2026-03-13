'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — Governance Performance Analytics Service
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  Tracks five governance KPIs using MongoDB aggregation pipelines.
 *
 *  METRICS
 *  ───────
 *  1. avgVerificationTime     — Mean elapsed time: report submission → VERIFIED
 *  2. avgTimeToAction         — Mean elapsed time: report submission → ACTIONED
 *  3. campOvercrowdingIncidents — Historical and live relief-camp FULL events
 *  4. resourceShortageFrequency — Resources currently at WARNING / CRITICAL
 *  5. alertEscalationFrequency  — Disaster events that drove an ESCALATED transition
 *
 *  PIPELINE DESIGN PRINCIPLES
 *  ──────────────────────────
 *  • $match is ALWAYS the first stage — index coverage before any scan.
 *  • $project / $addFields added only AFTER $match to reduce document size early.
 *  • $unwind on arrays only after filtering the parent documents first.
 *  • All 5 functions run in parallel via Promise.all inside getGovernanceDashboard.
 *  • Every function returns plain objects (.lean()-equivalent), never Mongoose docs.
 *  • Durations are returned BOTH as raw milliseconds (exact, sortable) and as a
 *    human-readable formatted string (display-ready).
 *
 *  OPTIONS (accepted by all public functions)
 *  ──────────────────────────────────────────
 *  {
 *    district    : string       — scope to a single district (denormalized name)
 *    districtId  : ObjectId     — scope by district ObjectId (used for Disaster queries)
 *    from        : Date|string  — createdAt >= from
 *    to          : Date|string  — createdAt <= to
 *    groupBy     : 'district' | 'overall'  (default: 'overall')
 *  }
 *
 *  RECOMMENDED ADDITIONAL INDEXES  (see governanceAnalytics.example.js for details)
 *  ─────────────────────────────────────────────────────────────────────────────────
 *  Report:     { status: 1, promotedAt: 1 }                           → Metric 2
 *  Report:     { district: 1, status: 1, promotedAt: 1 }              → Metric 2 scoped
 *  ReliefCamp: { district: 1, 'statusHistory.to': 1,
 *                'statusHistory.changedAt': -1 }                       → Metric 3
 *  Resource:   { district: 1, 'thresholdAlert.alertLevel': 1,
 *                status: 1 }                                           → Metric 4
 *  Disaster:   { 'location.districtId': 1, createdAt: -1 }            → Metric 5
 *              { 'timeline.toStatus': 1 }                             → Metric 5
 */

const Report     = require('../models/Report.model');
const ReliefCamp = require('../models/ReliefCamp.model');
const Resource   = require('../models/Resource.model');
const Disaster   = require('../models/Disaster.model');

// ═══════════════════════════════════════════════════════════════════════════
//  INTERNAL HELPERS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Format a duration given in milliseconds into a human-readable string.
 * Returns null when input is null or NaN.
 *
 * @param   {number|null} ms
 * @returns {string|null}
 */
function fmtDuration(ms) {
  if (ms == null || isNaN(ms)) return null;
  if (ms < 60_000)             return `${Math.round(ms / 1_000)} sec`;
  if (ms < 3_600_000)          return `${Math.round(ms / 60_000)} min`;
  if (ms < 86_400_000)         return `${(ms / 3_600_000).toFixed(1)} hrs`;
  return `${(ms / 86_400_000).toFixed(1)} days`;
}

/**
 * Build the $match stage for Report-based queries.
 * Merges district + date-range + any caller-supplied extra predicates.
 *
 * @param  {object} opts
 * @param  {string}       [opts.district]
 * @param  {Date|string}  [opts.from]
 * @param  {Date|string}  [opts.to]
 * @param  {object}       [opts.extra={}]   — additional $match predicates
 * @returns {object}  MongoDB filter object
 */
function buildReportMatch({ district, from, to, extra = {} } = {}) {
  const match = { ...extra };
  if (district) match.district = district;
  if (from || to) {
    match.createdAt = {};
    if (from) match.createdAt.$gte = new Date(from);
    if (to)   match.createdAt.$lte = new Date(to);
  }
  return match;
}

/**
 * Build the $match stage for ReliefCamp-based queries.
 * Supports district and an optional date range on the parent document's
 * createdAt. Date range on statusHistory.changedAt is applied in a later stage.
 *
 * @param  {object} opts
 * @returns {object}
 */
function buildCampMatch({ district, from, to, extra = {} } = {}) {
  const match = { ...extra };
  if (district) match.district = district;
  if (from || to) {
    match.createdAt = {};
    if (from) match.createdAt.$gte = new Date(from);
    if (to)   match.createdAt.$lte = new Date(to);
  }
  return match;
}

/**
 * Build a $group stage that groups by district (groupBy='district') or
 * produces a single row (groupBy='overall' / default).
 *
 * @param  {string}       groupBy      'district' | 'overall'
 * @param  {string}       districtExpr expression that yields the district name
 * @param  {object}       accumulators additional accumulator fields
 * @returns {object}  $group stage
 */
function buildGroupStage(groupBy, districtExpr, accumulators) {
  return {
    $group: {
      _id: groupBy === 'district' ? districtExpr : null,
      ...accumulators,
    },
  };
}

// ═══════════════════════════════════════════════════════════════════════════
//  METRIC 1 — Average Report Verification Time
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Compute the average time between report submission (createdAt) and the
 * moment a BLOCK_OFFICER marks it VERIFIED (the first VERIFIED entry in the
 * verificationLog array).
 *
 * PIPELINE WALKTHROUGH
 * ────────────────────
 *  Stage 1 — $match:
 *    Restricts to reports that actually reached VERIFIED, ACTIONED, or CLOSED
 *    status. These are the only documents guaranteed to have a VERIFIED log
 *    entry. REJECTED and DUPLICATE are excluded because they bypass verification.
 *    The existing compound index  idx_district_status  covers the { district, status }
 *    predicate. Adding a { createdAt } suffix to that index will also satisfy
 *    any date-range filter.
 *
 *  Stage 2 — $addFields (_verifiedEntry):
 *    Uses $filter on the verificationLog array to extract the first element
 *    whose action = 'VERIFIED'.  $arrayElemAt [result, 0] yields the entry
 *    (or null if none — shouldn't happen for these statuses, but guarded).
 *    Runs IN-DOCUMENT after $match — no extra collection scan.
 *
 *  Stage 3 — $match (guard):
 *    Drops documents where no VERIFIED log entry was found (defensive).
 *
 *  Stage 4 — $addFields (_verificationMs):
 *    $subtract produces a numeric millisecond delta. Both operands are BSON
 *    Date — MongoDB returns a Long (Number in JS driver).
 *
 *  Stage 5 — $match (positive guard):
 *    Excludes rare negative deltas caused by clock-skew in test data.
 *
 *  Stage 6 — $group:
 *    Either groups by district string or collapses to a single document.
 *    $avg, $min, $max all run in a single pass.
 *
 *  Stage 7 — $project:
 *    Rounds millisecond values, adds human-readable formatted string, removes _id.
 *
 * @param  {object}  opts
 * @param  {string}  [opts.district]
 * @param  {Date}    [opts.from]
 * @param  {Date}    [opts.to]
 * @param  {'district'|'overall'} [opts.groupBy='overall']
 * @returns {Promise<object|object[]>}
 */
async function getAvgVerificationTime(opts = {}) {
  const { groupBy = 'overall' } = opts;

  const matchStage = buildReportMatch({
    district: opts.district,
    from:     opts.from,
    to:       opts.to,
    extra:    { status: { $in: ['VERIFIED', 'ACTIONED', 'CLOSED'] } },
  });

  const pipeline = [
    // ── Stage 1: index-covered filter ───────────────────────────────────
    { $match: matchStage },

    // ── Stage 2: extract first VERIFIED log entry ────────────────────────
    {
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

    // ── Stage 3: drop documents with no VERIFIED log (defensive guard) ───
    { $match: { _verifiedEntry: { $ne: null } } },

    // ── Stage 4: compute delta in milliseconds ───────────────────────────
    {
      $addFields: {
        _verificationMs: { $subtract: ['$_verifiedEntry.timestamp', '$createdAt'] },
      },
    },

    // ── Stage 5: guard against clock-skew / bad data ─────────────────────
    { $match: { _verificationMs: { $gt: 0 } } },

    // ── Stage 6: aggregate ───────────────────────────────────────────────
    buildGroupStage(groupBy, '$district', {
      avgMs:  { $avg: '$_verificationMs' },
      minMs:  { $min: '$_verificationMs' },
      maxMs:  { $max: '$_verificationMs' },
      count:  { $sum: 1 },
    }),

    // ── Stage 7: shape returned document ────────────────────────────────
    {
      $project: {
        _id:          0,
        ...(groupBy === 'district' && { district: '$_id' }),
        sampleCount:  '$count',
        avgMs:        { $round: ['$avgMs', 0] },
        minMs:        { $round: ['$minMs', 0] },
        maxMs:        { $round: ['$maxMs', 0] },
      },
    },

    ...(groupBy === 'district' ? [{ $sort: { avgMs: 1 } }] : []),
  ];

  const rows = await Report.aggregate(pipeline);

  if (groupBy === 'district') {
    return rows.map((r) => ({ ...r, avgFormatted: fmtDuration(r.avgMs) }));
  }

  const row = rows[0] ?? { sampleCount: 0, avgMs: null, minMs: null, maxMs: null };
  return { ...row, avgFormatted: fmtDuration(row.avgMs) };
}

// ═══════════════════════════════════════════════════════════════════════════
//  METRIC 2 — Average Time to Action
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Compute the average time from report submission to the moment a
 * DisasterEvent was created (promotedAt).  Only ACTIONED reports are used
 * because they alone carry a valid promotedAt timestamp.
 *
 * PIPELINE WALKTHROUGH
 * ────────────────────
 *  Stage 1 — $match:
 *    Filters on { status: 'ACTIONED', promotedAt: { $ne: null } }.
 *    RECOMMENDED INDEX: { district: 1, status: 1, promotedAt: 1 }
 *    Without it the query falls back to idx_district_status then applies
 *    a post-index filter on promotedAt.
 *
 *  Stage 2 — $addFields:
 *    Computes (_actionMs = promotedAt − createdAt) as a millisecond Long.
 *    Both fields are indexed BSON Dates — subtraction is O(1).
 *
 *  Stage 3 — $match (positive guard): drops negative/zero deltas.
 *
 *  Stage 4–5 — $group + $project: identical pattern to Metric 1.
 *
 * @param  {object}  opts  — same shape as getAvgVerificationTime
 * @returns {Promise<object|object[]>}
 */
async function getAvgTimeToAction(opts = {}) {
  const { groupBy = 'overall' } = opts;

  const matchStage = buildReportMatch({
    district: opts.district,
    from:     opts.from,
    to:       opts.to,
    extra:    { status: 'ACTIONED', promotedAt: { $ne: null } },
  });

  const pipeline = [
    // ── Stage 1: index-covered filter ───────────────────────────────────
    { $match: matchStage },

    // ── Stage 2: compute delta ───────────────────────────────────────────
    {
      $addFields: {
        _actionMs: { $subtract: ['$promotedAt', '$createdAt'] },
      },
    },

    // ── Stage 3: positive guard ──────────────────────────────────────────
    { $match: { _actionMs: { $gt: 0 } } },

    // ── Stage 4: aggregate ───────────────────────────────────────────────
    buildGroupStage(groupBy, '$district', {
      avgMs:  { $avg: '$_actionMs' },
      minMs:  { $min: '$_actionMs' },
      maxMs:  { $max: '$_actionMs' },
      count:  { $sum: 1 },
    }),

    // ── Stage 5: project ─────────────────────────────────────────────────
    {
      $project: {
        _id:         0,
        ...(groupBy === 'district' && { district: '$_id' }),
        sampleCount: '$count',
        avgMs:       { $round: ['$avgMs', 0] },
        minMs:       { $round: ['$minMs', 0] },
        maxMs:       { $round: ['$maxMs', 0] },
      },
    },

    ...(groupBy === 'district' ? [{ $sort: { avgMs: 1 } }] : []),
  ];

  const rows = await Report.aggregate(pipeline);

  if (groupBy === 'district') {
    return rows.map((r) => ({ ...r, avgFormatted: fmtDuration(r.avgMs) }));
  }

  const row = rows[0] ?? { sampleCount: 0, avgMs: null, minMs: null, maxMs: null };
  return { ...row, avgFormatted: fmtDuration(row.avgMs) };
}

// ═══════════════════════════════════════════════════════════════════════════
//  METRIC 3 — Camp Overcrowding Incidents
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Report two complementary views of camp overcrowding:
 *
 *  (a) HISTORICAL — count of times each camp transitioned to FULL status
 *      (i.e., length of the statusHistory array filtered to entries where
 *      to = 'FULL'). Optionally filtered by the transition date.
 *
 *  (b) LIVE SNAPSHOT — count of camps currently at each status, their
 *      combined totalCapacity, and combined currentOccupancy.
 *
 * PIPELINE WALKTHROUGH (historical branch)
 * ─────────────────────────────────────────
 *  Stage 1 — $match:
 *    Filters by district (optional).  The 2dsphere index on geoLocation is
 *    not suitable here — the { district: 1, status: 1 } compound index on
 *    the camp schema covers equality on district.
 *    RECOMMENDED INDEX: { district: 1, 'statusHistory.to': 1 }
 *
 *  Stage 2 — $addFields (_fullTransitions):
 *    Uses $filter to keep only statusHistory entries where `to === 'FULL'`.
 *    Optionally further constrained by date range with $and on changedAt.
 *    This is more index-efficient than $unwind because we stay within the
 *    same document and avoid creating N rows in the pipeline for each entry.
 *
 *  Stage 3 — $match:
 *    Drops camps that never went FULL (size = 0).
 *
 *  Stage 4 — $group:
 *    Accumulates per-district: total incidents, distinct camp IDs, worst
 *    occupancy rate seen across the camp snapshot.
 *
 * @param  {object}  opts
 * @param  {string}  [opts.district]
 * @param  {Date}    [opts.from]        — filter statusHistory.changedAt >= from
 * @param  {Date}    [opts.to]          — filter statusHistory.changedAt <= to
 * @param  {'district'|'overall'} [opts.groupBy='overall']
 * @returns {Promise<{ historical: object|object[], liveSnapshot: object|object[] }>}
 */
async function getCampOvercrowdingIncidents(opts = {}) {
  const { groupBy = 'overall' } = opts;
  const campMatchBase = buildCampMatch({ district: opts.district });

  // ── (a) Historical overcrowding incidents ──────────────────────────────

  // Build the $filter condition for statusHistory entries → to=FULL + optional date range
  const historyFilterCond = (() => {
    const conditions = [{ $eq: ['$$entry.to', 'FULL'] }];
    if (opts.from) {
      conditions.push({ $gte: ['$$entry.changedAt', new Date(opts.from)] });
    }
    if (opts.to) {
      conditions.push({ $lte: ['$$entry.changedAt', new Date(opts.to)] });
    }
    return conditions.length === 1 ? conditions[0] : { $and: conditions };
  })();

  const historicalPipeline = [
    // Stage 1: narrow to target district (uses compound camp index)
    { $match: campMatchBase },

    // Stage 2: extract FULL transitions (in-document, no extra scan)
    {
      $addFields: {
        _fullTransitions: {
          $filter: {
            input: '$statusHistory',
            as:    'entry',
            cond:  historyFilterCond,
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

    // Stage 3: only camps that had at least one FULL transition
    { $match: { $expr: { $gt: [{ $size: '$_fullTransitions' }, 0] } } },

    // Stage 4: aggregate
    buildGroupStage(groupBy, '$district', {
      totalIncidents:    { $sum: { $size: '$_fullTransitions' } },
      affectedCampCount: { $sum: 1 },
      campIds:           { $push: '$_id' },
      avgOccupancyPct:   { $avg: '$_occupancyPct' },
      maxOccupancyPct:   { $max: '$_occupancyPct' },
    }),

    {
      $project: {
        _id:               0,
        ...(groupBy === 'district' && { district: '$_id' }),
        totalIncidents:    1,
        affectedCampCount: 1,
        avgOccupancyPct:   { $round: ['$avgOccupancyPct', 1] },
        maxOccupancyPct:   1,
      },
    },

    ...(groupBy === 'district' ? [{ $sort: { totalIncidents: -1 } }] : []),
  ];

  // ── (b) Live capacity snapshot ─────────────────────────────────────────
  const snapshotPipeline = [
    { $match: { ...campMatchBase, status: { $in: ['ACTIVE', 'FULL', 'SETTING_UP'] } } },
    buildGroupStage(groupBy, '$district', {
      totalCamps:      { $sum: 1 },
      fullCamps:       { $sum: { $cond: [{ $eq: ['$status', 'FULL'] }, 1, 0] } },
      activeCamps:     { $sum: { $cond: [{ $eq: ['$status', 'ACTIVE'] }, 1, 0] } },
      totalCapacity:   { $sum: '$totalCapacity' },
      totalOccupancy:  { $sum: '$currentOccupancy' },
      totalVulnerable: { $sum: '$vulnerableOccupancy' },
    }),
    {
      $addFields: {
        overallOccupancyPct: {
          $cond: [
            { $gt: ['$totalCapacity', 0] },
            { $round: [{ $multiply: [{ $divide: ['$totalOccupancy', '$totalCapacity'] }, 100] }, 1] },
            null,
          ],
        },
        availableSlots: { $subtract: ['$totalCapacity', '$totalOccupancy'] },
      },
    },
    {
      $project: {
        _id:                 0,
        ...(groupBy === 'district' && { district: '$_id' }),
        totalCamps:          1,
        fullCamps:           1,
        activeCamps:         1,
        totalCapacity:       1,
        totalOccupancy:      1,
        totalVulnerable:     1,
        availableSlots:      1,
        overallOccupancyPct: 1,
      },
    },
    ...(groupBy === 'district' ? [{ $sort: { overallOccupancyPct: -1 } }] : []),
  ];

  const [historicalRows, snapshotRows] = await Promise.all([
    ReliefCamp.aggregate(historicalPipeline),
    ReliefCamp.aggregate(snapshotPipeline),
  ]);

  const flatten = (rows, fallback) =>
    groupBy === 'district' ? rows : (rows[0] ?? fallback);

  return {
    historical: flatten(historicalRows, {
      totalIncidents: 0, affectedCampCount: 0, avgOccupancyPct: null, maxOccupancyPct: null,
    }),
    liveSnapshot: flatten(snapshotRows, {
      totalCamps: 0, fullCamps: 0, activeCamps: 0, totalCapacity: 0,
      totalOccupancy: 0, totalVulnerable: 0, availableSlots: 0, overallOccupancyPct: null,
    }),
  };
}

// ═══════════════════════════════════════════════════════════════════════════
//  METRIC 4 — Resource Shortage Frequency
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Compute a real-time snapshot of resources below their configured thresholds.
 *
 * PIPELINE WALKTHROUGH
 * ─────────────────────
 *  Stage 1 — $match:
 *    Filters on `thresholdAlert.isEnabled = true` and alertLevel ≠ 'OK'.
 *    Excludes DECOMMISSIONED and EXPIRED resources (they no longer matter).
 *    RECOMMENDED INDEX: { district: 1, 'thresholdAlert.alertLevel': 1, status: 1 }
 *    alertLevel is computed and STORED by the pre-save hook on every write, so
 *    this filter requires no aggregation math — pure indexed equality.
 *
 *  Stage 2 — $group (type+district+level):
 *    Builds a 3-key breakdown: how many of each type × alertLevel per district.
 *
 *  Stage 3 — $group (district):
 *    Reshapes per-district: embeds the type breakdown as a sub-array, computes
 *    criticalCount and warningCount using $reduce.
 *
 *  Stage 4 — $project: sort inner breakdown by severity (CRITICAL first).
 *
 * Returns BOTH a by-district breakdown and a flat by-resourceType summary.
 *
 * @param  {object}  opts
 * @param  {string}  [opts.district]
 * @param  {'district'|'overall'} [opts.groupBy='overall']
 * @returns {Promise<{ byDistrict: object[], byType: object[], totals: object }>}
 */
async function getResourceShortageFrequency(opts = {}) {
  const { groupBy = 'overall' } = opts;

  const baseMatch = {
    'thresholdAlert.isEnabled':  true,
    'thresholdAlert.alertLevel': { $ne: 'OK' },
    status: { $nin: ['DECOMMISSIONED', 'EXPIRED'] },
  };
  if (opts.district) baseMatch.district = opts.district;

  // ── Pipeline A: grouped breakdown ────────────────────────────────────────
  const detailPipeline = [
    // Stage 1: index-covered filter (see RECOMMENDED INDEX above)
    { $match: baseMatch },

    // Stage 2: group by district + resourceType + alertLevel
    {
      $group: {
        _id: {
          district:     '$district',
          resourceType: '$resourceType',
          alertLevel:   '$thresholdAlert.alertLevel',
        },
        count:           { $sum: 1 },
        totalAvailable:  { $sum: '$quantityAvailable' },
        totalQuantity:   { $sum: '$totalQuantity' },
      },
    },

    // Stage 3: re-group by district to build per-district type breakdown
    {
      $group: {
        _id: '$_id.district',
        breakdown: {
          $push: {
            resourceType:  '$_id.resourceType',
            alertLevel:    '$_id.alertLevel',
            count:         '$count',
            totalAvailable:'$totalAvailable',
            totalQuantity: '$totalQuantity',
          },
        },
        totalAffected: { $sum: '$count' },
        criticalCount: {
          $sum: { $cond: [{ $eq: ['$_id.alertLevel', 'CRITICAL'] }, '$count', 0] },
        },
        warningCount: {
          $sum: { $cond: [{ $eq: ['$_id.alertLevel', 'WARNING'] }, '$count', 0] },
        },
      },
    },

    // Stage 4: shape and sort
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

  // ── Pipeline B: flat by-resourceType totals ───────────────────────────────
  const byTypePipeline = [
    { $match: baseMatch },
    {
      $group: {
        _id:             '$resourceType',
        totalAffected:   { $sum: 1 },
        criticalCount:   { $sum: { $cond: [{ $eq: ['$thresholdAlert.alertLevel', 'CRITICAL'] }, 1, 0] } },
        warningCount:    { $sum: { $cond: [{ $eq: ['$thresholdAlert.alertLevel', 'WARNING'] }, 1, 0] } },
        totalAvailable:  { $sum: '$quantityAvailable' },
      },
    },
    {
      $project: {
        _id:           0,
        resourceType:  '$_id',
        totalAffected: 1,
        criticalCount: 1,
        warningCount:  1,
        totalAvailable: 1,
      },
    },
    { $sort: { criticalCount: -1, totalAffected: -1 } },
  ];

  const [byDistrict, byType] = await Promise.all([
    Resource.aggregate(detailPipeline),
    Resource.aggregate(byTypePipeline),
  ]);

  // Compute overall totals in-memory (tiny array from aggregation)
  const totals = byDistrict.reduce(
    (acc, d) => {
      acc.totalAffected += d.totalAffected;
      acc.criticalCount  += d.criticalCount;
      acc.warningCount   += d.warningCount;
      return acc;
    },
    { totalAffected: 0, criticalCount: 0, warningCount: 0 }
  );

  return { byDistrict, byType, totals };
}

// ═══════════════════════════════════════════════════════════════════════════
//  METRIC 5 — Alert Escalation Frequency
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Count how many disaster events triggered an ESCALATED status transition,
 * broken down by disaster type and optional groupBy district.
 *
 * APPROACH
 * ────────
 * The Disaster model's timeline array stores every status change as an entry
 * with { event:'STATUS_CHANGED', fromStatus, toStatus, timestamp }.  We use
 * $addFields + $filter to count the number of ESCALATED transitions per
 * document — this stays within the document boundary (no $unwind required),
 * keeping stage fan-out at 1:1.
 *
 * PIPELINE WALKTHROUGH
 * ─────────────────────
 *  Stage 1 — $match:
 *    Optional districtId + optional date range on createdAt.
 *    Uses the existing index: { 'location.districtId': 1, status: 1 }
 *    For no-districtId queries, { createdAt: -1 } is the fallback.
 *
 *  Stage 2 — $addFields (_escalationCount):
 *    $filter the timeline array for entries whose toStatus = 'ESCALATED',
 *    then $size the result.  Runs per-document after Stage 1.
 *
 *  Stage 3 — $match:
 *    Keeps only disasters that experienced at least one escalation.
 *    IMPORTANT: this avoids sending non-escalated documents to the $group,
 *    massively reducing the working set for the accumulate stage.
 *
 *  Stage 4 — $group:
 *    Aggregates by disasterType (and optionally districtId).
 *    $sum on _escalationCount gives total escalations (a disaster can
 *    de-escalate and re-escalate multiple times).
 *
 *  Stage 5 — $project / $sort: shape and rank.
 *
 * RECOMMENDED INDEX:
 *    { 'timeline.toStatus': 1 }  — allows a sparse index scan on timeline elements
 *    Use a partial index if only escalated disasters are frequently queried.
 *
 * @param  {object}           opts
 * @param  {string|ObjectId}  [opts.districtId]  filter by location.districtId
 * @param  {Date}             [opts.from]
 * @param  {Date}             [opts.to]
 * @param  {'district'|'overall'} [opts.groupBy='overall']
 * @returns {Promise<{ byType: object[], totals: object }>}
 */
async function getAlertEscalationFrequency(opts = {}) {
  const { groupBy = 'overall' } = opts;

  const baseMatch = {};
  if (opts.districtId) {
    baseMatch['location.districtId'] = typeof opts.districtId === 'string'
      ? opts.districtId        // let MongoDB coerce ObjectId-like strings
      : opts.districtId;       // ObjectId already
  }
  if (opts.from || opts.to) {
    baseMatch.createdAt = {};
    if (opts.from) baseMatch.createdAt.$gte = new Date(opts.from);
    if (opts.to)   baseMatch.createdAt.$lte = new Date(opts.to);
  }

  // ── Pipeline: by type (+ optional by district) ──────────────────────────
  const pipeline = [
    // Stage 1: index-covered scan
    { $match: Object.keys(baseMatch).length ? baseMatch : {} },

    // Stage 2: count ESCALATED timeline entries per disaster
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

    // Stage 3: keep only disasters with ≥1 escalation (reduces group input)
    { $match: { _escalationCount: { $gt: 0 } } },

    // Stage 4: group
    {
      $group: {
        _id: {
          type:       '$type',
          ...(groupBy === 'district' && { districtId: '$location.districtId' }),
        },
        escalationCount:  { $sum: '$_escalationCount' },
        disasterCount:    { $sum: 1 },
        maxEscalations:   { $max: '$_escalationCount' },
        severities:       { $addToSet: '$severity' },
      },
    },

    // Stage 5: shape
    {
      $project: {
        _id:             0,
        disasterType:    '$_id.type',
        ...(groupBy === 'district' && { districtId: '$_id.districtId' }),
        escalationCount: 1,
        disasterCount:   1,
        maxEscalations:  1,
        severities:      1,
      },
    },
    { $sort: { escalationCount: -1 } },
  ];

  const byType = await Disaster.aggregate(pipeline);

  const totals = byType.reduce(
    (acc, r) => {
      acc.totalEscalations += r.escalationCount;
      acc.totalDisasters   += r.disasterCount;
      return acc;
    },
    { totalEscalations: 0, totalDisasters: 0 }
  );

  return { byType, totals };
}

// ═══════════════════════════════════════════════════════════════════════════
//  COMBINED DASHBOARD — runs all 5 KPIs in parallel
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Fetch all five governance KPIs in a single call using Promise.all.
 *
 * Each metric function is independent — no result depends on another — so
 * all five aggregation pipelines execute concurrently against the same
 * MongoDB replica-set.  Total latency ≈ max(individual latencies), not the sum.
 *
 * OUTPUT CONTRACT
 * ───────────────
 * {
 *   period:  { from, to, generatedAt }
 *   scope:   { district?, districtId?, groupBy }
 *   metrics: {
 *     avgVerificationTime:     { sampleCount, avgMs, avgFormatted, minMs, maxMs }
 *                              | [{ district, sampleCount, ... }]   (groupBy=district)
 *
 *     avgTimeToAction:         { sampleCount, avgMs, avgFormatted, minMs, maxMs }
 *                              | [{ district, sampleCount, ... }]
 *
 *     campOvercrowding: {
 *       historical:    { totalIncidents, affectedCampCount, avgOccupancyPct, maxOccupancyPct }
 *                      | [{ district, ... }]
 *       liveSnapshot:  { totalCamps, fullCamps, activeCamps, totalCapacity, totalOccupancy,
 *                        totalVulnerable, availableSlots, overallOccupancyPct }
 *                      | [{ district, ... }]
 *     }
 *
 *     resourceShortages: {
 *       totals:      { totalAffected, criticalCount, warningCount }
 *       byDistrict:  [{ district, totalAffected, criticalCount, warningCount, breakdown[] }]
 *       byType:      [{ resourceType, totalAffected, criticalCount, warningCount, totalAvailable }]
 *     }
 *
 *     alertEscalations: {
 *       totals:  { totalEscalations, totalDisasters }
 *       byType:  [{ disasterType, escalationCount, disasterCount, maxEscalations, severities[] }]
 *     }
 *   }
 * }
 *
 * @param  {object}  opts
 * @param  {string}  [opts.district]
 * @param  {string|ObjectId} [opts.districtId]
 * @param  {Date}    [opts.from]
 * @param  {Date}    [opts.to]
 * @param  {'district'|'overall'} [opts.groupBy='overall']
 * @returns {Promise<object>}
 */
async function getGovernanceDashboard(opts = {}) {
  const { groupBy = 'overall', district, districtId, from, to } = opts;

  const [
    avgVerificationTime,
    avgTimeToAction,
    campOvercrowding,
    resourceShortages,
    alertEscalations,
  ] = await Promise.all([
    getAvgVerificationTime({ district, from, to, groupBy }),
    getAvgTimeToAction({ district, from, to, groupBy }),
    getCampOvercrowdingIncidents({ district, from, to, groupBy }),
    getResourceShortageFrequency({ district, groupBy }),
    getAlertEscalationFrequency({ districtId, from, to, groupBy }),
  ]);

  return {
    period: {
      from:        from  ? new Date(from).toISOString()  : null,
      to:          to    ? new Date(to).toISOString()    : null,
      generatedAt: new Date().toISOString(),
    },
    scope: {
      ...(district   && { district }),
      ...(districtId && { districtId: districtId.toString() }),
      groupBy,
    },
    metrics: {
      avgVerificationTime,
      avgTimeToAction,
      campOvercrowding,
      resourceShortages,
      alertEscalations,
    },
  };
}

// ═══════════════════════════════════════════════════════════════════════════
//  EXPORTS
// ═══════════════════════════════════════════════════════════════════════════

module.exports = {
  // KPI functions (exported individually for unit testing and targeted use)
  getAvgVerificationTime,
  getAvgTimeToAction,
  getCampOvercrowdingIncidents,
  getResourceShortageFrequency,
  getAlertEscalationFrequency,

  // Combined dashboard
  getGovernanceDashboard,

  // Internal helpers exported for unit testing
  fmtDuration,
  buildReportMatch,
  buildCampMatch,
  buildGroupStage,
};
