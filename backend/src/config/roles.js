'use strict';

// ─────────────────────────────────────────────────────────────────────────────
//  BDIRS Governance Role Hierarchy
//
//  Privilege ladder (index = weight, 0 = lowest):
//
//    PUBLIC(0) → VOLUNTEER(1) → CAMP_MANAGER(2) → FIELD_OFFICER(3)
//      → BLOCK_OFFICER(4) → DISTRICT_OFFICER(5) → STATE_ADMIN(6)
//
//  Design invariants
//  ─────────────────────────────────────────────────────────────────────────
//  • Every ROLES value has a matching ROLE_WEIGHT entry.  If a weight is
//    missing for an unknown role, helpers treat it as -1 (below all roles)
//    so unknown actors never gain silent access.
//  • All exported objects are frozen — runtime mutation is prevented.
// ─────────────────────────────────────────────────────────────────────────────

const ROLES = Object.freeze({
  PUBLIC:           'PUBLIC',
  VOLUNTEER:        'VOLUNTEER',
  CAMP_MANAGER:     'CAMP_MANAGER',
  FIELD_OFFICER:    'FIELD_OFFICER',
  BLOCK_OFFICER:    'BLOCK_OFFICER',
  DISTRICT_OFFICER: 'DISTRICT_OFFICER',
  STATE_ADMIN:      'STATE_ADMIN',
});

/**
 * Numeric weight assigned to each role.
 *
 * Used for ≥ comparisons (minimum-role gates) and strict > comparisons
 * (privilege-escalation prevention).
 *
 * IMPORTANT: When adding a new role, insert it at the correct ordinal and
 * update every dependent map in this file (ROLE_JURISDICTION, etc.) atomically.
 */
const ROLE_WEIGHT = Object.freeze({
  [ROLES.PUBLIC]:           0,
  [ROLES.VOLUNTEER]:        1,
  [ROLES.CAMP_MANAGER]:     2,
  [ROLES.FIELD_OFFICER]:    3,
  [ROLES.BLOCK_OFFICER]:    4,
  [ROLES.DISTRICT_OFFICER]: 5,
  [ROLES.STATE_ADMIN]:      6,
});

/**
 * Returns true if `actorRole` meets or exceeds the required privilege level.
 *
 * Unknown roles resolve to weight -1 so they never satisfy any requirement.
 * Unknown requirements resolve to Infinity so they are never satisfiable,
 * ensuring access is denied on misconfiguration rather than silently granted.
 *
 * @param {string} actorRole
 * @param {string} requiredRole
 * @returns {boolean}
 */
const hasMinimumRole = (actorRole, requiredRole) =>
  (ROLE_WEIGHT[actorRole] ?? -1) >= (ROLE_WEIGHT[requiredRole] ?? Infinity);

/**
 * Returns true if `actorRole` is STRICTLY higher than `targetRole`.
 *
 * Used exclusively for privilege-escalation prevention:
 *   – An actor may only assign / modify roles they are strictly above.
 *   – An actor may not touch a peer (same role) or a superior.
 *
 * Example: DISTRICT_OFFICER(5) vs BLOCK_OFFICER(4) → true  (safe to modify)
 *          DISTRICT_OFFICER(5) vs STATE_ADMIN(6)   → false (would escalate)
 *          DISTRICT_OFFICER(5) vs DISTRICT_OFFICER(5) → false (peer)
 *
 * @param {string} actorRole
 * @param {string} targetRole
 * @returns {boolean}
 */
const isSuperiorRole = (actorRole, targetRole) =>
  (ROLE_WEIGHT[actorRole] ?? -1) > (ROLE_WEIGHT[targetRole] ?? Infinity);

// ── Geographic jurisdiction ───────────────────────────────────────────────────

/**
 * Named jurisdiction scopes, ordered from narrowest to widest.
 */
const JURISDICTION = Object.freeze({
  BLOCK:    'BLOCK',
  DISTRICT: 'DISTRICT',
  STATE:    'STATE',
  NATIONAL: 'NATIONAL',
});

/**
 * Maps each role to the geographic scope it can act within.
 *
 * null  → no geographic jurisdiction (PUBLIC cannot act on scoped resources).
 * STATE → unbound within the state (STATE_ADMIN passes all scope checks).
 */
const ROLE_JURISDICTION = Object.freeze({
  [ROLES.PUBLIC]:           null,
  [ROLES.VOLUNTEER]:        JURISDICTION.BLOCK,
  [ROLES.CAMP_MANAGER]:     JURISDICTION.BLOCK,
  [ROLES.FIELD_OFFICER]:    JURISDICTION.BLOCK,
  [ROLES.BLOCK_OFFICER]:    JURISDICTION.BLOCK,
  [ROLES.DISTRICT_OFFICER]: JURISDICTION.DISTRICT,
  [ROLES.STATE_ADMIN]:      JURISDICTION.STATE,
});

/**
 * Maps a jurisdiction scope level to the field name that appears on both
 * the User document and resource documents to identify the geographic scope.
 *
 * Used by requireJurisdiction() to auto-derive which field to compare without
 * requiring route authors to hard-code field names.
 *
 * STATE and NATIONAL are intentionally absent — those scopes have no single
 * bounding field; access is unrestricted at that level.
 */
const JURISDICTION_FIELD = Object.freeze({
  [JURISDICTION.BLOCK]:    'blockId',
  [JURISDICTION.DISTRICT]: 'districtId',
});

module.exports = {
  ROLES,
  ROLE_WEIGHT,
  ROLE_JURISDICTION,
  JURISDICTION,
  JURISDICTION_FIELD,
  hasMinimumRole,
  isSuperiorRole,
};
