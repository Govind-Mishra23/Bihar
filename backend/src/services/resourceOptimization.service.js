'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — Resource Optimization Suggestion Service
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  PURPOSE
 *  ───────
 *  Given a snapshot of district risk scores, population sizes, and currently
 *  available resources, compute a ranked list of recommended resource
 *  movements — "move N units of X from district A to district B" — along
 *  with priority scores and plain-English explanations.
 *
 *  This is a PURE LOGIC LAYER.  It has no database calls, no network I/O,
 *  no hardcoded district names, and no side-effects.  All state is passed in
 *  and returned.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *  ALGORITHM  (five phases)
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  PHASE 1 — DEMAND SCORING
 *  ─────────────────────────
 *  Not every district deserves an equal share of resources.  Districts with
 *  higher risk and larger populations should receive proportionally more.
 *
 *    normalizedPop_i  = (pop_i − min_pop) / (max_pop − min_pop) × 100
 *
 *    demandIndex_i    = (riskWeight   × riskScore_i)
 *                     + (popWeight    × normalizedPop_i)
 *
 *  Default weights: riskWeight = 0.60, populationWeight = 0.40
 *  Both demandIndex and riskScore live on [0, 100].
 *
 *  PHASE 2 — FAIR-SHARE CALCULATION
 *  ─────────────────────────────────
 *  For each resource type, compute what each district *should* have if
 *  resources were distributed proportionally to demand:
 *
 *    demandShare_i    = demandIndex_i / Σ demandIndex_j
 *    fairShare_i      = totalResources × demandShare_i
 *
 *  PHASE 3 — GAP ANALYSIS
 *  ───────────────────────
 *    gap_i  = currentResources_i − fairShare_i
 *      > 0 → district has a SURPLUS  (candidate donor)
 *      < 0 → district has a DEFICIT  (candidate recipient)
 *
 *  Districts are classified per resource type:
 *    DONOR     — gap > +surplusThreshold
 *    RECIPIENT — gap < -deficitThreshold
 *    BALANCED  — gap within thresholds (no action needed)
 *
 *  PHASE 4 — URGENCY SCORING & GREEDY MATCHING
 *  ─────────────────────────────────────────────
 *  Urgency quantifies how critical a deficit is, factoring in the district's
 *  risk exposure:
 *
 *    normalizedDeficit_i   = |gap_i| / fairShare_i × 100   (% below fair share)
 *    urgencyScore_i        = normalizedDeficit_i × (riskScore_i / 100)
 *
 *  Matching (greedy, per resource type):
 *    1. Sort RECIPIENT districts by urgencyScore DESC (most urgent first).
 *    2. For each recipient, iterate donors sorted by:
 *         • distance ASC  (if a distance matrix is supplied)
 *         • surplus DESC  (fallback — closest available, most surplus)
 *    3. Assign quantity = min(donor_movable_surplus, recipient_remaining_deficit)
 *       where  donor_movable_surplus = donor_surplus × maxMovementRatio
 *    4. Deduct the assigned quantity from the donor's remaining surplus
 *       and from the recipient's remaining deficit before moving to the next pair.
 *
 *  Movements whose quantity falls below minMovementQty are discarded.
 *
 *  PHASE 5 — NET-BENEFIT RANKING
 *  ──────────────────────────────
 *  Each movement receives a net-benefit score that balances urgency against
 *  the cost of transporting resources over a given distance:
 *
 *    distanceCost_m = distancePenaltyFactor × distance_from_to
 *    netBenefit_m   = urgencyScore_recipient − distanceCost_m
 *
 *  Movements are sorted by netBenefit DESC and assigned priority ranks
 *  (rank 1 = highest net benefit).  Ties are broken by recipient riskScore.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *  INPUT CONTRACT
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  {
 *    districts: [
 *      {
 *        id:         string,           // unique identifier
 *        name:       string,           // display name
 *        riskScore:  number,           // 0–100
 *        population: number,           // any positive integer
 *        resources: {
 *          [resourceType]: number,     // non-negative, e.g. medical_kits: 120
 *        },
 *      },
 *      // ... more districts
 *    ],
 *
 *    distanceMatrix?: {                // OPTIONAL
 *      [fromId]: {
 *        [toId]: number,               // distance in any consistent unit (km, hr, etc.)
 *      },
 *    },
 *
 *    config?: {                        // OPTIONAL — overrides DEFAULT_CONFIG
 *      riskWeight?:             number,   // default 0.60
 *      populationWeight?:       number,   // default 0.40  (riskWeight + popWeight = 1)
 *      maxMovementRatio?:       number,   // default 0.80  (max fraction of surplus to move)
 *      minMovementQty?:         number,   // default 1
 *      surplusThreshold?:       number,   // default 0.5   (below this → BALANCED)
 *      deficitThreshold?:       number,   // default 0.5
 *      distancePenaltyFactor?:  number,   // default 0.05  per unit distance
 *    },
 *  }
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *  OUTPUT CONTRACT
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  {
 *    movements: [
 *      {
 *        id:            string,   // "move-1", "move-2", …
 *        from:          { id, name },
 *        to:            { id, name },
 *        resourceType:  string,
 *        quantity:      number,   // rounded integer
 *        urgencyScore:  number,   // recipient's urgency [0–100]
 *        distanceCost:  number | null,
 *        netBenefit:    number,
 *        priority:      number,   // 1 = highest priority
 *        explanation:   string,
 *      },
 *    ],
 *
 *    districtSummary: [
 *      {
 *        id:         string,
 *        name:       string,
 *        riskScore:  number,
 *        population: number,
 *        demandIndex:   number,
 *        demandSharePct: number,  // percentage of total demand this district holds
 *        resources: {             // current (input) resources
 *          [resourceType]: number,
 *        },
 *        fairShare: {             // deserved resources according to demand score
 *          [resourceType]: number,
 *        },
 *        gap: {                   // current − fairShare (+ surplus, − deficit)
 *          [resourceType]: number,
 *        },
 *        role: {                  // DONOR | RECIPIENT | BALANCED, per resource type
 *          [resourceType]: string,
 *        },
 *        urgency: {               // urgencyScore per resource type (recipients only)
 *          [resourceType]: number,
 *        },
 *      },
 *    ],
 *
 *    metadata: {
 *      totalDistricts:    number,
 *      donorCount:        number,
 *      recipientCount:    number,
 *      totalMovements:    number,
 *      resourceTypes:     string[],
 *      distanceUsed:      boolean,
 *      algorithVersion:   string,
 *      computedAt:        string,   // ISO 8601
 *    },
 *  }
 */

// ─────────────────────────────────────────────────────────────────────────────
//  CONSTANTS & CONFIGURATION
// ─────────────────────────────────────────────────────────────────────────────

const ALGORITHM_VERSION = '1.0.0';

/**
 * Default configuration.  Every value can be overridden by the caller.
 */
const DEFAULT_CONFIG = Object.freeze({
  /**
   * Weight of riskScore in the demand index.
   * Higher value → risk-heavy allocation (low-population high-risk districts
   * still receive substantial resources).
   */
  riskWeight: 0.60,

  /**
   * Weight of normalized population in the demand index.
   * riskWeight + populationWeight should equal 1.0.
   */
  populationWeight: 0.40,

  /**
   * Maximum fraction of a donor's surplus that may be suggested for movement
   * in a single optimization pass.  Prevents stripping a district completely.
   * Value in (0, 1].
   */
  maxMovementRatio: 0.80,

  /**
   * Minimum quantity for a movement to be included in the output.
   * Movements below this threshold are discarded as operationally insignificant.
   */
  minMovementQty: 1,

  /**
   * Minimum surplus (in resource units) for a district to be classified DONOR.
   */
  surplusThreshold: 0.5,

  /**
   * Minimum deficit magnitude for a district to be classified RECIPIENT.
   */
  deficitThreshold: 0.5,

  /**
   * Urgency penalty subtracted per unit of distance.
   * Tune this to reflect actual transport cost in your domain.
   * Higher value → the algorithm prefers shorter moves.
   */
  distancePenaltyFactor: 0.05,
});

/** Urgency-label thresholds (ascending).  First match wins. */
const URGENCY_TIERS = Object.freeze([
  { max: 0,   label: 'negligible' },
  { max: 20,  label: 'low'        },
  { max: 40,  label: 'moderate'   },
  { max: 60,  label: 'elevated'   },
  { max: 80,  label: 'high'       },
  { max: 100, label: 'critical'   },
]);

/** Risk-label thresholds (ascending). */
const RISK_TIERS = Object.freeze([
  { max: 25,  label: 'low'      },
  { max: 50,  label: 'moderate' },
  { max: 75,  label: 'high'     },
  { max: 100, label: 'critical' },
]);

// ─────────────────────────────────────────────────────────────────────────────
//  PURE UTILITY HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Clamp a value to [min, max].
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Round to N decimal places.
 */
function round(value, dp = 2) {
  const factor = Math.pow(10, dp);
  return Math.round(value * factor) / factor;
}

/**
 * Look up a tier label by value (lower-bound lookup on the tiers array).
 */
function resolveTierLabel(tiers, value) {
  for (const tier of tiers) {
    if (value <= tier.max) return tier.label;
  }
  return tiers[tiers.length - 1].label;
}

/**
 * Collect the union of all resource-type keys across all districts.
 *
 * @param {Array}  districts
 * @returns {string[]}  Sorted array of resource type names.
 */
function collectResourceTypes(districts) {
  const types = new Set();
  for (const d of districts) {
    for (const key of Object.keys(d.resources || {})) {
      types.add(key);
    }
  }
  return Array.from(types).sort();
}

/**
 * Safety-read resources from a district object.
 * Returns 0 if the resource type is not present.
 */
function getResource(district, resourceType) {
  return (district.resources && district.resources[resourceType]) || 0;
}

/**
 * Look up the distance between two district IDs.
 * Returns null if no distance matrix was provided or the pair is not found.
 */
function lookupDistance(distanceMatrix, fromId, toId) {
  if (!distanceMatrix) return null;
  const row = distanceMatrix[fromId];
  if (!row) return null;
  const d = row[toId];
  return typeof d === 'number' ? d : null;
}

// ─────────────────────────────────────────────────────────────────────────────
//  PHASE 1 — DEMAND SCORING
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Min-max normalize population values across all districts to [0, 100].
 *
 * When all populations are equal (or only one district), every district
 * receives a normalized value of 50.
 *
 * @param {Array}  districts
 * @returns {Map<string, number>}  districtId → normalizedPopulation
 */
function normalizePopulation(districts) {
  const populations = districts.map((d) => d.population);
  const min = Math.min(...populations);
  const max = Math.max(...populations);
  const range = max - min;

  const result = new Map();
  for (const d of districts) {
    if (range === 0) {
      result.set(d.id, 50);
    } else {
      result.set(d.id, round(((d.population - min) / range) * 100, 4));
    }
  }
  return result;
}

/**
 * Compute a single district's demand index.
 *
 * @param {number} riskScore         [0–100]
 * @param {number} normalizedPop     [0–100]
 * @param {object} cfg               Merged config.
 * @returns {number}                 demandIndex [0–100]
 */
function computeDemandIndex(riskScore, normalizedPop, cfg) {
  return round(
    cfg.riskWeight * riskScore + cfg.populationWeight * normalizedPop,
    4
  );
}

/**
 * Build a Map of all district demand indices.
 *
 * @param {Array}             districts
 * @param {Map<string,number>} normalizedPops
 * @param {object}            cfg
 * @returns {Map<string, number>}  districtId → demandIndex
 */
function buildDemandIndices(districts, normalizedPops, cfg) {
  const result = new Map();
  for (const d of districts) {
    result.set(
      d.id,
      computeDemandIndex(d.riskScore, normalizedPops.get(d.id), cfg)
    );
  }
  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
//  PHASE 2 — FAIR-SHARE CALCULATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Compute the deserved resource allocation for every district.
 *
 * For each resource type R:
 *   totalR      = Σ districts[i].resources[R]
 *   fairShare_i = totalR × (demandIndex_i / Σ demandIndex_j)
 *
 * When total demand is zero (all demand indices are 0), resources are
 * distributed equally — i.e., every district receives totalR / N.
 *
 * @param {Array}             districts
 * @param {Map<string,number>} demandIndices
 * @param {string[]}          resourceTypes
 * @returns {Map<string, object>}  districtId → { [resourceType]: fairShare }
 */
function computeFairShares(districts, demandIndices, resourceTypes) {
  const totalDemand = districts.reduce(
    (sum, d) => sum + demandIndices.get(d.id),
    0
  );
  const fallbackShare = 1 / districts.length;

  const result = new Map();
  for (const d of districts) {
    const demandShare =
      totalDemand > 0
        ? demandIndices.get(d.id) / totalDemand
        : fallbackShare;

    const shares = {};
    for (const rt of resourceTypes) {
      const total = districts.reduce((s, dd) => s + getResource(dd, rt), 0);
      shares[rt] = round(total * demandShare, 4);
    }
    result.set(d.id, shares);
  }
  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
//  PHASE 3 — GAP ANALYSIS & CLASSIFICATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Compute the gap (current − fairShare) per district per resource type.
 *
 * Positive gap → surplus.  Negative gap → deficit.
 *
 * @returns {Map<string, object>}  districtId → { [resourceType]: gap }
 */
function computeGaps(districts, fairShares, resourceTypes) {
  const result = new Map();
  for (const d of districts) {
    const shares = fairShares.get(d.id);
    const gaps = {};
    for (const rt of resourceTypes) {
      gaps[rt] = round(getResource(d, rt) - shares[rt], 4);
    }
    result.set(d.id, gaps);
  }
  return result;
}

/**
 * Classify each district as DONOR, RECIPIENT, or BALANCED per resource type.
 *
 * @returns {Map<string, object>}  districtId → { [resourceType]: 'DONOR'|'RECIPIENT'|'BALANCED' }
 */
function classifyDistricts(gaps, resourceTypes, cfg) {
  const result = new Map();
  for (const [id, gapMap] of gaps) {
    const roles = {};
    for (const rt of resourceTypes) {
      const g = gapMap[rt];
      if (g >=  cfg.surplusThreshold)  roles[rt] = 'DONOR';
      else if (g <= -cfg.deficitThreshold) roles[rt] = 'RECIPIENT';
      else                              roles[rt] = 'BALANCED';
    }
    result.set(id, roles);
  }
  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
//  PHASE 4 — URGENCY SCORING
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Compute urgency score per recipient district per resource type.
 *
 *    normalizedDeficit = |gap| / fairShare × 100
 *    urgencyScore      = normalizedDeficit × (riskScore / 100)
 *
 * A district that is 80% below fair share AND has riskScore=90 receives an
 * urgency of 72 — classified as "high".
 *
 * When fairShare → 0 (no resources of this type exist at all), normalizedDeficit
 * is treated as 100 so that any non-zero current resource counts as progress.
 *
 * @returns {Map<string, object>}  districtId → { [resourceType]: urgencyScore }
 */
function computeUrgencyScores(districts, gaps, fairShares, roles, resourceTypes) {
  const result = new Map();
  const districtMap = new Map(districts.map((d) => [d.id, d]));

  for (const [id, roleMap] of roles) {
    const gapMap    = gaps.get(id);
    const shareMap  = fairShares.get(id);
    const district  = districtMap.get(id);
    const urgency   = {};

    for (const rt of resourceTypes) {
      if (roleMap[rt] !== 'RECIPIENT') {
        urgency[rt] = 0;
        continue;
      }
      const deficit  = Math.abs(gapMap[rt]);          // always positive here
      const share    = shareMap[rt];
      const normDef  = share > 0
        ? clamp((deficit / share) * 100, 0, 100)
        : 100;

      urgency[rt] = round(normDef * (district.riskScore / 100), 4);
    }
    result.set(id, urgency);
  }
  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
//  PHASE 4 (cont.) — GREEDY MATCHING
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Sort donor districts for a given recipient.
 *
 * Sorting strategy:
 *   1. If distance matrix is available, prefer closer donors (ASC distance).
 *      Ties broken by surplus DESC.
 *   2. Without distance matrix, sort by surplus DESC.
 *
 * @param {Array}  donorIds          Array of donor district IDs.
 * @param {string} recipientId
 * @param {Map}    remainingSurplus  districtId → { [rt]: remaining surplus }
 * @param {string} resourceType
 * @param {object} distanceMatrix
 * @returns {string[]}  Sorted donor IDs.
 */
function sortDonorsForRecipient(donorIds, recipientId, remainingSurplus, resourceType, distanceMatrix) {
  return [...donorIds].sort((a, b) => {
    const distA = lookupDistance(distanceMatrix, a, recipientId);
    const distB = lookupDistance(distanceMatrix, b, recipientId);

    if (distA !== null && distB !== null) {
      if (distA !== distB) return distA - distB;   // closer first
    } else if (distA !== null) {
      return -1;   // a has known distance, prefer it
    } else if (distB !== null) {
      return  1;
    }
    // Fallback: largest remaining surplus first
    return (remainingSurplus.get(b)[resourceType] || 0)
         - (remainingSurplus.get(a)[resourceType] || 0);
  });
}

/**
 * Execute the greedy matching for all resource types, producing raw movement
 * records (not yet ranked).
 *
 * @param {Array}   districts
 * @param {Map}     gaps              districtId → { [rt]: gap }
 * @param {Map}     roles             districtId → { [rt]: 'DONOR'|'RECIPIENT'|'BALANCED' }
 * @param {Map}     urgencyScores     districtId → { [rt]: urgencyScore }
 * @param {string[]} resourceTypes
 * @param {object}  distanceMatrix    Can be null/undefined.
 * @param {object}  cfg
 * @returns {Array}  Raw movement objects (no priority/id assigned yet).
 */
function greedyMatch(districts, gaps, roles, urgencyScores, resourceTypes, distanceMatrix, cfg) {
  const districtMap = new Map(districts.map((d) => [d.id, d]));
  const rawMovements = [];

  // Track remaining movable surplus per donor (mutable during matching)
  const remainingSurplus = new Map();
  for (const d of districts) {
    const s = {};
    for (const rt of resourceTypes) {
      const g = gaps.get(d.id)[rt];
      s[rt] = g > 0 ? g * cfg.maxMovementRatio : 0;
    }
    remainingSurplus.set(d.id, s);
  }

  // Track remaining deficit per recipient (mutable during matching)
  const remainingDeficit = new Map();
  for (const d of districts) {
    const def = {};
    for (const rt of resourceTypes) {
      const g = gaps.get(d.id)[rt];
      def[rt] = g < 0 ? Math.abs(g) : 0;
    }
    remainingDeficit.set(d.id, def);
  }

  for (const rt of resourceTypes) {
    // Collect active donors and recipients for this resource type
    const donorIds = districts
      .filter((d) => roles.get(d.id)[rt] === 'DONOR' && remainingSurplus.get(d.id)[rt] > 0)
      .map((d) => d.id);

    const recipientIds = districts
      .filter((d) => roles.get(d.id)[rt] === 'RECIPIENT')
      .map((d) => d.id);

    // Sort recipients by urgency DESC (most urgent served first)
    recipientIds.sort(
      (a, b) => (urgencyScores.get(b)[rt] || 0) - (urgencyScores.get(a)[rt] || 0)
    );

    for (const recipientId of recipientIds) {
      let stillNeeded = remainingDeficit.get(recipientId)[rt];
      if (stillNeeded <= 0) continue;

      const sortedDonors = sortDonorsForRecipient(
        donorIds, recipientId, remainingSurplus, rt, distanceMatrix
      );

      for (const donorId of sortedDonors) {
        if (stillNeeded <= 0) break;

        const available = remainingSurplus.get(donorId)[rt];
        if (available < cfg.minMovementQty) continue;

        const qty = Math.min(available, stillNeeded);
        const roundedQty = Math.round(qty);
        if (roundedQty < cfg.minMovementQty) continue;

        // Compute distance cost and net benefit
        const dist         = lookupDistance(distanceMatrix, donorId, recipientId);
        const distanceCost = dist !== null
          ? round(cfg.distancePenaltyFactor * dist, 4)
          : null;
        const urgency      = urgencyScores.get(recipientId)[rt];
        const netBenefit   = round(
          urgency - (distanceCost !== null ? distanceCost : 0),
          4
        );

        rawMovements.push({
          from:         { id: donorId,     name: districtMap.get(donorId).name     },
          to:           { id: recipientId, name: districtMap.get(recipientId).name },
          resourceType: rt,
          quantity:     roundedQty,
          urgencyScore: round(urgency, 2),
          distanceCost: distanceCost !== null ? round(distanceCost, 2) : null,
          netBenefit,
          // Stash raw donor/recipient data for explanation generation
          _donorRiskScore:     districtMap.get(donorId).riskScore,
          _donorGap:           round(gaps.get(donorId)[rt], 2),
          _recipientRiskScore: districtMap.get(recipientId).riskScore,
          _recipientGap:       round(gaps.get(recipientId)[rt], 2),
          _distance:           dist,
        });

        // Update remaining trackers
        remainingSurplus.get(donorId)[rt]     = round(available   - qty, 4);
        remainingDeficit.get(recipientId)[rt] = round(stillNeeded - qty, 4);
        stillNeeded -= qty;
      }
    }
  }

  return rawMovements;
}

// ─────────────────────────────────────────────────────────────────────────────
//  PHASE 5 — RANKING & EXPLANATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Assign priority ranks to movements.
 *
 * Primary sort: netBenefit DESC
 * Tiebreaker:   recipient riskScore DESC → higher risk wins the tie
 *
 * @param {Array}  rawMovements
 * @returns {Array}  Same movements with `priority` and `id` fields added.
 */
function rankMovements(rawMovements) {
  const sorted = [...rawMovements].sort((a, b) => {
    if (b.netBenefit !== a.netBenefit) return b.netBenefit - a.netBenefit;
    return b._recipientRiskScore - a._recipientRiskScore;
  });

  return sorted.map((m, i) => ({ ...m, priority: i + 1, id: `move-${i + 1}` }));
}

/**
 * Generate a plain-English explanation string for a single movement.
 *
 * @param {object} m  A ranked movement record.
 * @returns {string}
 */
function generateExplanation(m) {
  const recipientRisk  = resolveTierLabel(RISK_TIERS, m._recipientRiskScore);
  const urgencyLabel   = resolveTierLabel(URGENCY_TIERS, m.urgencyScore);
  const resourceLabel  = m.resourceType.replace(/_/g, ' ');

  const deficitPct = round(
    Math.abs(m._recipientGap) > 0
      ? (Math.abs(m._recipientGap) / (Math.abs(m._recipientGap) + m.quantity)) * 100
      : 0,
    0
  );

  let base =
    `${m.to.name} has a ${urgencyLabel} urgency for ${resourceLabel} ` +
    `(${Math.abs(m._recipientGap)} units below its fair-share allocation, ` +
    `deficit ≈${deficitPct}%) against a ${recipientRisk} risk backdrop ` +
    `(riskScore ${m._recipientRiskScore}). ` +
    `${m.from.name} carries a surplus of ${m._donorGap} units. ` +
    `Moving ${m.quantity} unit${m.quantity !== 1 ? 's' : ''} reduces the deficit ` +
    `while preserving ${round(m._donorGap - m.quantity, 2)} units in reserve.`;

  if (m._distance !== null) {
    base +=
      ` Transport distance: ${m._distance} units ` +
      `(distance cost deduction: ${m.distanceCost}). ` +
      `Net benefit score: ${m.netBenefit}.`;
  } else {
    base += ` Net benefit score: ${m.netBenefit}.`;
  }

  return base;
}

// ─────────────────────────────────────────────────────────────────────────────
//  INPUT VALIDATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @throws {TypeError | RangeError}
 */
function validateInput(input) {
  if (!input || typeof input !== 'object') {
    throw new TypeError('optimizeResources: input must be an object');
  }

  const { districts } = input;

  if (!Array.isArray(districts) || districts.length === 0) {
    throw new TypeError('optimizeResources: districts must be a non-empty array');
  }

  if (districts.length < 2) {
    throw new RangeError(
      'optimizeResources: at least 2 districts are required for meaningful optimization'
    );
  }

  const ids = new Set();
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];

    if (!d.id || typeof d.id !== 'string') {
      throw new TypeError(`districts[${i}]: id must be a non-empty string`);
    }
    if (ids.has(d.id)) {
      throw new TypeError(`districts[${i}]: duplicate id "${d.id}"`);
    }
    ids.add(d.id);

    if (!d.name || typeof d.name !== 'string') {
      throw new TypeError(`districts[${i}] (${d.id}): name must be a non-empty string`);
    }
    if (typeof d.riskScore !== 'number' || d.riskScore < 0 || d.riskScore > 100) {
      throw new RangeError(
        `districts[${i}] (${d.id}): riskScore must be a number in [0, 100]`
      );
    }
    if (typeof d.population !== 'number' || d.population <= 0) {
      throw new RangeError(
        `districts[${i}] (${d.id}): population must be a positive number`
      );
    }
    if (!d.resources || typeof d.resources !== 'object') {
      throw new TypeError(
        `districts[${i}] (${d.id}): resources must be an object`
      );
    }
    for (const [key, val] of Object.entries(d.resources)) {
      if (typeof val !== 'number' || val < 0) {
        throw new RangeError(
          `districts[${i}] (${d.id}): resources.${key} must be a non-negative number`
        );
      }
    }
  }

  // Validate config overrides if provided
  if (input.config) {
    const { riskWeight: rw, populationWeight: pw } = input.config;
    if (rw !== undefined && pw !== undefined) {
      const sum = round(rw + pw, 6);
      if (Math.abs(sum - 1.0) > 0.001) {
        throw new RangeError(
          `config: riskWeight (${rw}) + populationWeight (${pw}) should equal 1.0, got ${sum}`
        );
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  DISTRICT SUMMARY BUILDER
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Assemble the per-district summary section of the output contract.
 *
 * @returns {Array}  districtSummary array, sorted by demandIndex DESC.
 */
function buildDistrictSummary(
  districts, demandIndices, fairShares, gaps, roles, urgencyScores, resourceTypes
) {
  const totalDemand = districts.reduce(
    (sum, d) => sum + demandIndices.get(d.id),
    0
  );

  return districts
    .map((d) => ({
      id:           d.id,
      name:         d.name,
      riskScore:    d.riskScore,
      population:   d.population,
      demandIndex:  round(demandIndices.get(d.id), 2),
      demandSharePct: totalDemand > 0
        ? round((demandIndices.get(d.id) / totalDemand) * 100, 2)
        : round(100 / districts.length, 2),
      resources:  { ...d.resources },
      fairShare:  Object.fromEntries(
        resourceTypes.map((rt) => [rt, round(fairShares.get(d.id)[rt], 2)])
      ),
      gap: Object.fromEntries(
        resourceTypes.map((rt) => [rt, round(gaps.get(d.id)[rt], 2)])
      ),
      role: { ...roles.get(d.id) },
      urgency: Object.fromEntries(
        resourceTypes.map((rt) => [rt, round(urgencyScores.get(d.id)[rt], 2)])
      ),
    }))
    .sort((a, b) => b.demandIndex - a.demandIndex);  // Highest demand first
}

// ─────────────────────────────────────────────────────────────────────────────
//  PUBLIC API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Compute a ranked list of resource-movement suggestions given district risk
 * scores, populations, and current resource inventories.
 *
 * This is the single public function exported by this module.  It is entirely
 * stateless — calling it twice with the same input produces the same output.
 *
 * @param {object}  input               See INPUT CONTRACT at top of file.
 * @param {Array}   input.districts     Required.
 * @param {object}  [input.distanceMatrix]  Optional.
 * @param {object}  [input.config]      Optional overrides for DEFAULT_CONFIG.
 *
 * @returns {object}   See OUTPUT CONTRACT at top of file.
 *
 * @throws {TypeError}  If input validation fails.
 * @throws {RangeError} If numeric constraints are violated.
 *
 * @example
 * const result = optimizeResources({
 *   districts: [
 *     { id: 'd1', name: 'District A', riskScore: 85, population: 500000,
 *       resources: { rescue_teams: 2, medical_kits: 150 } },
 *     { id: 'd2', name: 'District B', riskScore: 30, population: 200000,
 *       resources: { rescue_teams: 8, medical_kits: 80 } },
 *   ],
 * });
 * result.movements[0].explanation;
 * // → "District A has a critical urgency for rescue teams …"
 */
function optimizeResources(input) {
  // ── 0. Validate ───────────────────────────────────────────────────────────
  validateInput(input);

  const { districts, distanceMatrix = null } = input;
  const cfg = Object.assign({}, DEFAULT_CONFIG, input.config || {});

  // ── 1. Demand scoring ─────────────────────────────────────────────────────
  const resourceTypes    = collectResourceTypes(districts);
  const normalizedPops   = normalizePopulation(districts);
  const demandIndices    = buildDemandIndices(districts, normalizedPops, cfg);

  // ── 2. Fair-share calculation ─────────────────────────────────────────────
  const fairShares = computeFairShares(districts, demandIndices, resourceTypes);

  // ── 3. Gap analysis ───────────────────────────────────────────────────────
  const gaps  = computeGaps(districts, fairShares, resourceTypes);
  const roles = classifyDistricts(gaps, resourceTypes, cfg);

  // ── 4. Urgency & greedy matching ──────────────────────────────────────────
  const urgencyScores = computeUrgencyScores(
    districts, gaps, fairShares, roles, resourceTypes
  );

  const rawMovements = greedyMatch(
    districts, gaps, roles, urgencyScores,
    resourceTypes, distanceMatrix, cfg
  );

  // ── 5. Rank & explain ─────────────────────────────────────────────────────
  const rankedMovements = rankMovements(rawMovements);
  const movements = rankedMovements.map((m) => {
    // Strip internal bookkeeping fields before returning
    const { _donorRiskScore, _donorGap, _recipientRiskScore, _recipientGap, _distance, ...pub } = m;
    return { ...pub, explanation: generateExplanation(m) };
  });

  // ── Summary ───────────────────────────────────────────────────────────────
  const districtSummary = buildDistrictSummary(
    districts, demandIndices, fairShares, gaps, roles, urgencyScores, resourceTypes
  );

  const donorSet     = new Set();
  const recipientSet = new Set();
  for (const m of movements) {
    donorSet.add(m.from.id);
    recipientSet.add(m.to.id);
  }

  return {
    movements,
    districtSummary,
    metadata: {
      totalDistricts:  districts.length,
      donorCount:      donorSet.size,
      recipientCount:  recipientSet.size,
      totalMovements:  movements.length,
      resourceTypes,
      distanceUsed:    distanceMatrix !== null,
      algorithmVersion: ALGORITHM_VERSION,
      computedAt:      new Date().toISOString(),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  EXPORTS
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  /* Public API */
  optimizeResources,

  /* Exposed for unit testing */
  normalizePopulation,
  computeDemandIndex,
  buildDemandIndices,
  computeFairShares,
  computeGaps,
  classifyDistricts,
  computeUrgencyScores,
  greedyMatch,
  rankMovements,
  generateExplanation,
  validateInput,

  /* Constants */
  DEFAULT_CONFIG,
  URGENCY_TIERS,
  RISK_TIERS,
  ALGORITHM_VERSION,
};
