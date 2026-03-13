'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — District Officer Dashboard Service
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  PURPOSE
 *  ───────
 *  Computes all five dashboard widgets for a DISTRICT_OFFICER in a single
 *  function call.  STATE_ADMIN can pass any district name.
 *
 *  PERFORMANCE STRATEGY
 *  ────────────────────
 *  The five widgets come from three collections: Report, ReliefCamp, Resource.
 *  We make exactly FOUR MongoDB round-trips, all launched in parallel via
 *  Promise.all().  No round-trip ever waits for another.
 *
 *    Round-trip 1 — Report.aggregate()
 *      $facet with 4 branches:
 *        • byStatus       → counts per active status (PENDING / VERIFIED / ACTIONED)
 *        • bySeverity     → counts per severity level
 *        • topCritical    → latest 5 CRITICAL reports (previews for alert panel)
 *        • total          → single integer for the headline count widget
 *
 *    Round-trip 2 — ReliefCamp.aggregate()
 *      $facet with 2 branches:
 *        • summary → district-wide totals (capacity, occupancy, derived pct)
 *        • camps   → per-camp rows for the camp-list panel, sorted by occupancy
 *
 *    Round-trip 3 — Resource.aggregate()
 *      $facet with 3 branches:
 *        • alerts       → WARNING/CRITICAL resources grouped by type + alertLevel
 *        • boats        → BOAT + RESCUE_BOAT totals for the "available boats" widget
 *        • alertSummary → count of WARNING vs CRITICAL resources (headline badge)
 *
 *    Round-trip 4 — Report.aggregate() with $unionWith
 *      Streams the 10 most-recently-updated documents across Report, ReliefCamp,
 *      and Resource in ONE aggregation using $unionWith (MongoDB 4.4+).
 *      No separate queries per collection.
 *
 *  INDEXES USED (no collection scans)
 *  ───────────────────────────────────
 *  Report:
 *    idx_district_status           { district, status }
 *    idx_district_severity_status  { district, severity, status }
 *
 *  ReliefCamp:
 *    idx_district_status_occupancy { district, status, currentOccupancy }
 *
 *  Resource:
 *    idx_district_type_status_qty  { district, resourceType, status, quantityAvailable }
 *    idx_district_alertLevel       { district, thresholdAlert.alertLevel }
 *
 *  SCALABILITY NOTES
 *  ─────────────────
 *  • All $match stages appear first in every pipeline branch, ensuring the
 *    index is hit before any $group / $addFields work.
 *  • $facet materialises the full match result once and fans it out to branches.
 *    For very large districts (100k+ reports) add createdAt range filtering.
 *  • The $unionWith pipeline uses its own per-stage $match so each collection
 *    uses its own idx_district_status (or updatedAt) index independently.
 *  • Generated results are plain objects (lean/aggregate output) — no Mongoose
 *    document overhead.
 */

const Report     = require('../models/Report.model');
const ReliefCamp = require('../models/ReliefCamp.model');
const Resource   = require('../models/Resource.model');

// ─────────────────────────────────────────────────────────────────────────────
//  CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────

/** Statuses that represent an "active" (open) disaster report. */
const ACTIVE_REPORT_STATUSES = ['PENDING', 'VERIFIED', 'ACTIONED'];

/** Camp statuses that represent an occupied / near-full camp. */
const ACTIVE_CAMP_STATUSES = ['ACTIVE', 'FULL'];

/** Resource statuses excluded from all availability calculations. */
const EXCLUDED_RESOURCE_STATUSES = ['DECOMMISSIONED', 'EXPIRED'];

/** Resource types counted for the "available boats" widget. */
const BOAT_TYPES = ['BOAT', 'RESCUE_BOAT'];

/**
 * Look-back window for the "recent activities" feed.
 * Only documents updated within this window are candidates for the feed.
 * 7 days is generous — the $limit: 10 cap prevents over-fetching.
 */
const RECENT_WINDOW_DAYS = 7;

// ─────────────────────────────────────────────────────────────────────────────
//  HELPER — normalise $facet count array → plain object
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Converts [ { _id: 'PENDING', count: 3 }, ... ] into { PENDING: 3, ... }.
 * Used for byStatus / bySeverity facet branches.
 *
 * @param   {Array<{_id:string, count:number}>} arr
 * @returns {Record<string,number>}
 */
function normaliseCountArray(arr) {
  return (arr ?? []).reduce((acc, { _id, count }) => {
    if (_id !== null) acc[_id] = count;
    return acc;
  }, {});
}

// ─────────────────────────────────────────────────────────────────────────────
//  PIPELINE — active disaster report stats
// ─────────────────────────────────────────────────────────────────────────────

/**
 * ONE aggregation — 4 facet branches.
 *
 * $match hits idx_district_status scanning only ACTIVE documents.
 * All four branches re-use the same scanned set (no additional collection scan).
 *
 * @param   {string} district
 * @returns {Promise<object>}
 */
async function _queryReportStats(district) {
  const [result] = await Report.aggregate([
    /*
     * Stage 1: filter to active reports in this district.
     * Uses idx_district_status — both leading fields are equality predicates.
     * Compound index prefix matches: (district) → (district, status).
     */
    {
      $match: {
        district,
        status: { $in: ACTIVE_REPORT_STATUSES },
      },
    },

    /*
     * Stage 2: fan out into four independent branches.
     * $facet materialises the matched set once and distributes it — there is
     * no second collection scan for any branch.
     */
    {
      $facet: {

        /* ── Branch A: count per active status ────────────────────────── */
        byStatus: [
          { $group: { _id: '$status', count: { $sum: 1 } } },
          { $sort:  { _id: 1 } },
        ],

        /* ── Branch B: count per severity level ───────────────────────── */
        bySeverity: [
          { $group: { _id: '$severity', count: { $sum: 1 } } },
          { $sort:  { _id: 1 } },
        ],

        /* ── Branch C: latest 5 CRITICAL reports for alert preview ──────
         * Secondary $match inside the facet re-filters the already-matched
         * set — no additional index scan required.
         */
        topCritical: [
          { $match:   { severity: 'CRITICAL' } },
          { $sort:    { createdAt: -1 } },
          { $limit:   5 },
          {
            $project: {
              _id: 1,
              disasterType: 1,
              block: 1,
              severity: 1,
              status: 1,
              createdAt: 1,
              /*
               * Exclude large embedded arrays — this is a list-row projection.
               * verificationLog, aiProcessedData, images are not needed here.
               */
              rawText: 0,
              verificationLog: 0,
              aiProcessedData: 0,
              images: 0,
            },
          },
        ],

        /* ── Branch D: single total count for the headline widget ────── */
        total: [
          { $count: 'count' },
        ],
      },
    },
  ]);

  if (!result) {
    return { total: 0, byStatus: {}, bySeverity: {}, topCritical: [] };
  }

  return {
    total:       result.total[0]?.count ?? 0,
    byStatus:    normaliseCountArray(result.byStatus),
    bySeverity:  normaliseCountArray(result.bySeverity),
    topCritical: result.topCritical,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  PIPELINE — camp occupancy summary
// ─────────────────────────────────────────────────────────────────────────────

/**
 * ONE aggregation — 2 facet branches.
 *
 * $match uses idx_district_status_occupancy (district + status leading prefix).
 *
 * @param   {string} district
 * @returns {Promise<object>}
 */
async function _queryCampStats(district) {
  const [result] = await ReliefCamp.aggregate([
    /*
     * Only ACTIVE and FULL camps contribute to occupancy metrics.
     * SETTING_UP camps have 0 occupancy and would skew the average.
     * CLOSED/INACTIVE camps are historical — irrelevant to current state.
     * Uses idx_district_status_occupancy.
     */
    {
      $match: {
        district,
        status: { $in: ACTIVE_CAMP_STATUSES },
      },
    },

    {
      $facet: {

        /* ── Branch A: district-wide occupancy summary ────────────────── */
        summary: [
          {
            $group: {
              _id:           null,
              totalCamps:    { $sum: 1 },
              totalCapacity: { $sum: '$totalCapacity'     },
              totalOccupancy:{ $sum: '$currentOccupancy'  },

              /*
               * Count camps at ≥ 90% occupancy without a second query.
               * $cond inside $group is O(n) over the already-scanned set.
               */
              nearCapacityCount: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $gt:  ['$totalCapacity',   0] },
                        { $gte: [
                          { $divide: ['$currentOccupancy', '$totalCapacity'] },
                          0.9,
                        ]},
                      ],
                    },
                    1, 0,
                  ],
                },
              },

              atCapacityCount: {
                $sum: {
                  $cond: [{ $gte: ['$currentOccupancy', '$totalCapacity'] }, 1, 0],
                },
              },

              /*
               * Pre-compute vulnerable occupancy sum for the welfare panel.
               * vulnerableOccupancy is a field on the ReliefCamp schema.
               */
              totalVulnerable: { $sum: '$vulnerableOccupancy' },
            },
          },
          {
            /*
             * Derive the district-wide occupancy percentage in the aggregation
             * pipeline rather than in application code — one fewer JS iteration.
             */
            $addFields: {
              overallOccupancyPct: {
                $cond: [
                  { $gt: ['$totalCapacity', 0] },
                  {
                    $round: [
                      { $multiply: [
                        { $divide: ['$totalOccupancy', '$totalCapacity'] },
                        100,
                      ]},
                      1,
                    ],
                  },
                  0,
                ],
              },
              availableSlots: {
                $max: [
                  { $subtract: ['$totalCapacity', '$totalOccupancy'] },
                  0,
                ],
              },
            },
          },
          { $project: { _id: 0 } },
        ],

        /* ── Branch B: per-camp rows for list panel ───────────────────── */
        camps: [
          {
            $project: {
              campName:         1,
              status:           1,
              block:            1,
              currentOccupancy: 1,
              totalCapacity:    1,
              updatedAt:        1,
            },
          },
          {
            /*
             * Per-camp occupancy percentage — needed for the progress-bar
             * widget on each camp card.
             */
            $addFields: {
              occupancyPct: {
                $cond: [
                  { $gt: ['$totalCapacity', 0] },
                  {
                    $round: [
                      { $multiply: [
                        { $divide: ['$currentOccupancy', '$totalCapacity'] },
                        100,
                      ]},
                      1,
                    ],
                  },
                  0,
                ],
              },
              availableSlots: {
                $max: [
                  { $subtract: ['$totalCapacity', '$currentOccupancy'] },
                  0,
                ],
              },
            },
          },
          /*
           * Sort by currentOccupancy DESC: near-full camps float to the top
           * of the list panel so the officer sees critical camps first.
           */
          { $sort: { currentOccupancy: -1 } },
        ],
      },
    },
  ]);

  if (!result) {
    return { summary: null, camps: [] };
  }

  return {
    summary: result.summary[0] ?? null,
    camps:   result.camps,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  PIPELINE — resource alerts + available boats
// ─────────────────────────────────────────────────────────────────────────────

/**
 * ONE aggregation — 3 facet branches.
 *
 * $match prefix hits idx_district_type_status_qty on the leading `district`
 * field, eliminating decommissioned/expired documents early.
 *
 * @param   {string} district
 * @returns {Promise<object>}
 */
async function _queryResourceStats(district) {
  const [result] = await Resource.aggregate([
    /*
     * Exclude permanently retired resources from all three branches.
     * Uses idx_district_status (district prefix).
     */
    {
      $match: {
        district,
        status: { $nin: EXCLUDED_RESOURCE_STATUSES },
      },
    },

    {
      $facet: {

        /* ── Branch A: low-stock / critical alerts ────────────────────── */
        /*
         * Groups by (resourceType, alertLevel) so the frontend can render
         * "2 CRITICAL boat alerts, 1 WARNING medicine alert" directly.
         *
         * Secondary $match inside the facet re-filters from the matched set.
         * Uses idx_district_alertLevel for the outer $match; the inner
         * $match on isEnabled + alertLevel is a post-scan filter (fast
         * because the outer $match already reduced the working set).
         */
        alerts: [
          {
            $match: {
              'thresholdAlert.isEnabled':  true,
              'thresholdAlert.alertLevel': { $ne: 'OK' },
            },
          },
          {
            $group: {
              _id: {
                resourceType: '$resourceType',
                alertLevel:   '$thresholdAlert.alertLevel',
              },
              quantityAvailable: { $sum: '$quantityAvailable' },
              totalQuantity:     { $sum: '$totalQuantity'     },
              docCount:          { $sum: 1 },
              /* Collect _ids so the frontend can link to specific resource pages */
              resourceIds: { $push: '$_id' },
            },
          },
          {
            $addFields: {
              resourceType:    '$_id.resourceType',
              alertLevel:      '$_id.alertLevel',
              availabilityPct: {
                $cond: [
                  { $gt: ['$totalQuantity', 0] },
                  {
                    $round: [
                      { $multiply: [
                        { $divide: ['$quantityAvailable', '$totalQuantity'] },
                        100,
                      ]},
                      1,
                    ],
                  },
                  0,
                ],
              },
            },
          },
          { $project: { _id: 0 } },
          /*
           * CRITICAL before WARNING; within same level sort by type name
           * for stable ordering across requests.
           */
          { $sort: { alertLevel: -1, resourceType: 1 } },
        ],

        /* ── Branch B: available boats (BOAT + RESCUE_BOAT) ──────────── */
        boats: [
          { $match: { resourceType: { $in: BOAT_TYPES } } },
          {
            $group: {
              _id:               '$resourceType',
              quantityAvailable: { $sum: '$quantityAvailable' },
              quantityInUse:     { $sum: '$quantityInUse'     },
              quantityReserved:  { $sum: '$quantityReserved'  },
              totalQuantity:     { $sum: '$totalQuantity'     },
            },
          },
          {
            $addFields: {
              resourceType:    '$_id',
              availabilityPct: {
                $cond: [
                  { $gt: ['$totalQuantity', 0] },
                  {
                    $round: [
                      { $multiply: [
                        { $divide: ['$quantityAvailable', '$totalQuantity'] },
                        100,
                      ]},
                      1,
                    ],
                  },
                  0,
                ],
              },
            },
          },
          { $project: { _id: 0 } },
          { $sort: { resourceType: 1 } },
        ],

        /* ── Branch C: alert level headline counts ──────────────────────
         * Counts how many individual resource documents are at WARNING vs
         * CRITICAL.  Used for the badge on the "Low Stock Alerts" card.
         */
        alertCounts: [
          {
            $group: {
              _id:   '$thresholdAlert.alertLevel',
              count: { $sum: 1 },
            },
          },
        ],
      },
    },
  ]);

  if (!result) {
    return { alerts: [], alertCounts: {}, boats: [] };
  }

  return {
    alerts:      result.alerts,
    boats:       result.boats,
    alertCounts: normaliseCountArray(result.alertCounts),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  PIPELINE — recent activities feed ($unionWith)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * ONE aggregation — spans THREE collections via $unionWith (MongoDB 4.4+).
 *
 * Why $unionWith instead of three separate queries?
 *   • Single round-trip to the server
 *   • The final $sort + $limit happens INSIDE MongoDB after the union,
 *     so we never over-fetch from any single collection
 *   • Each sub-pipeline runs against its own collection index independently
 *
 * Each document in the result has:
 *   entityType  : 'REPORT' | 'CAMP' | 'RESOURCE'
 *   label       : human-readable name (disasterType / campName / resource.name)
 *   status      : current status string
 *   updatedAt   : ISO timestamp (used for sort + display)
 *   + type-specific fields (severity, resourceType, block)
 *
 * @param   {string} district
 * @param   {Date}   cutoff     Only documents updated after this date
 * @returns {Promise<object[]>}
 */
async function _queryRecentActivity(district, cutoff) {
  /*
   * Base pipeline runs on the Report collection.
   * $unionWith injects matched rows from ReliefCamp and Resource.
   * The final $sort + $limit operates on the combined stream.
   */
  return Report.aggregate([
    /* Base: recent reports in this district */
    {
      $match: {
        district,
        updatedAt: { $gte: cutoff },
      },
    },
    {
      $project: {
        _id:        1,
        entityType: { $literal: 'REPORT' },
        label:      '$disasterType',
        status:     1,
        severity:   1,
        block:      1,
        updatedAt:  1,
      },
    },

    /* Inject: recent relief camp updates in same district */
    {
      $unionWith: {
        coll: 'reliefcamps',
        pipeline: [
          {
            $match: {
              district,
              updatedAt: { $gte: cutoff },
            },
          },
          {
            $project: {
              _id:        1,
              entityType: { $literal: 'CAMP' },
              label:      '$campName',
              status:     1,
              block:      1,
              updatedAt:  1,
            },
          },
        ],
      },
    },

    /* Inject: recent resource updates in same district */
    {
      $unionWith: {
        coll: 'resources',
        pipeline: [
          {
            $match: {
              district,
              updatedAt: { $gte: cutoff },
            },
          },
          {
            $project: {
              _id:          1,
              entityType:   { $literal: 'RESOURCE' },
              label:        '$name',
              resourceType: 1,
              status:       1,
              updatedAt:    1,
            },
          },
        ],
      },
    },

    /*
     * Sort the combined stream by most-recently-updated first, then
     * take the top 10.  This sort runs in memory on the merged result
     * set but the set is small (bounded by the 7-day cutoff).
     */
    { $sort:  { updatedAt: -1 } },
    { $limit: 10 },
  ]);
}

// ─────────────────────────────────────────────────────────────────────────────
//  PUBLIC API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Compute the full district officer dashboard in 4 parallel DB round-trips.
 *
 * @param   {string} district   District name string (denormalized on all models)
 * @returns {Promise<object>}   Shaped dashboard payload
 *
 * @example
 * // In a controller:
 * const data = await DashboardService.getDistrictDashboard(req.user.district);
 * return ApiResponse.ok(res, 'Dashboard data', data);
 */
async function getDistrictDashboard(district) {
  if (!district) throw new Error('district is required');

  const activityCutoff = new Date(Date.now() - RECENT_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  /*
   * Launch all four aggregations CONCURRENTLY — none depends on another.
   * Total wall-clock time ≈ slowest single query, not the sum of all four.
   */
  const [reportStats, campStats, resourceStats, recentActivities] = await Promise.all([
    _queryReportStats(district),
    _queryCampStats(district),
    _queryResourceStats(district),
    _queryRecentActivity(district, activityCutoff),
  ]);

  /*
   * Derive total available boats across all boat types — convenience field
   * for the headline widget.
   */
  const totalAvailableBoats = resourceStats.boats.reduce(
    (sum, b) => sum + (b.quantityAvailable ?? 0),
    0
  );

  return {
    /*
     * generatedAt allows the frontend to display "last refreshed at HH:MM"
     * and to invalidate stale cache entries without a full refetch.
     */
    generatedAt: new Date(),
    district,

    /* ── Widget 1: Active disaster reports ─────────────────────────── */
    reports: {
      total:       reportStats.total,
      byStatus:    reportStats.byStatus,    // { PENDING: 4, VERIFIED: 2, ACTIONED: 1 }
      bySeverity:  reportStats.bySeverity,  // { LOW: 1, MEDIUM: 3, HIGH: 2, CRITICAL: 1 }
      topCritical: reportStats.topCritical, // last 5 CRITICAL reports (list preview)
    },

    /* ── Widget 2: Camp occupancy summary ──────────────────────────── */
    camps: {
      summary: campStats.summary, // { totalCamps, totalCapacity, totalOccupancy,
                                  //   overallOccupancyPct, availableSlots,
                                  //   nearCapacityCount, atCapacityCount, totalVulnerable }
      list:    campStats.camps,   // per-camp rows w/ occupancyPct + availableSlots
    },

    /* ── Widget 3: Low resource alerts ─────────────────────────────── */
    resourceAlerts: {
      counts:    resourceStats.alertCounts, // { OK: 12, WARNING: 3, CRITICAL: 1 }
      byType:    resourceStats.alerts,      // [ { resourceType, alertLevel, quantityAvailable, ... } ]
    },

    /* ── Widget 4: Available boats ──────────────────────────────────── */
    boats: {
      totalAvailable: totalAvailableBoats,
      byType:         resourceStats.boats,  // [ { resourceType: 'BOAT', quantityAvailable: 3, ... } ]
    },

    /* ── Widget 5: Recent activity feed ─────────────────────────────── */
    recentActivities,  // last 10 updated docs across Report + Camp + Resource
  };
}

module.exports = { getDistrictDashboard };
