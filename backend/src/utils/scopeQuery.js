'use strict';

/**
 * @file scopeQuery.js
 * @description Converts a scope-context descriptor into a safe MongoDB filter fragment
 *              and merges it with any caller-supplied filter using $and.
 *
 * ─── SECURITY MODEL ───────────────────────────────────────────────────────
 *
 * WRONG — client wins if they pre-set the same key:
 *   Object.assign(callerFilter, { 'location.districtId': scopedId })
 *
 * RIGHT — scope constraint is always independently enforced:
 *   { $and: [callerFilter, { 'location.districtId': scopedId }] }
 *
 * With $and, even if a malicious client sends ?districtId=someOtherId, their
 * condition AND the server-enforced condition must both be true — the query
 * returns 0 results instead of leaking unauthorized data.
 *
 * ─── FIELD MAPS ───────────────────────────────────────────────────────────
 *
 * Each collection has different field paths for the same logical concepts.
 * A field map translates scope-level keys → collection-specific dot-paths.
 *
 *   { districtId: <dot-path in this collection for district field>,
 *     blockId:    <dot-path in this collection for block field>,
 *     ownerId:    <dot-path in this collection for owner/creator field> }
 *
 * If a collection has no meaningful owner concept (e.g. Resource),
 * omit `ownerId` from its field map — OWN-scoped roles will get no results,
 * which is the correct secure default for non-attributable documents.
 *
 * ─── EXPORTS ──────────────────────────────────────────────────────────────
 *   buildScopeConstraint(scopeContext, fieldMap) → plain object or null
 *   buildScopedQuery(callerFilter, scopeContext, fieldMap) → MongoDB filter
 *
 *   DISASTER_FIELD_MAP
 *   RELIEF_CAMP_FIELD_MAP
 *   RESOURCE_FIELD_MAP
 *   ALERT_FIELD_MAP
 */

const { SCOPE_LEVEL } = require('../middleware/scopeFilter.middleware');

/* ─── Per-collection field maps ──────────────────────────────────────────── */

/**
 * Disaster collection
 * Geographic fields live inside the nested `location` sub-document.
 */
const DISASTER_FIELD_MAP = Object.freeze({
  districtId: 'location.districtId',
  blockId:    'location.blockId',
  ownerId:    'reportedBy',
});

/**
 * ReliefCamp collection
 * Top-level geographic fields; owner captured in `createdBy`.
 */
const RELIEF_CAMP_FIELD_MAP = Object.freeze({
  districtId: 'districtId',
  blockId:    'blockId',
  ownerId:    'createdBy',
});

/**
 * Resource collection
 * No meaningful per-user ownership for raw inventory records.
 * Omitting `ownerId` means OWN-scoped users get no resource documents
 * (safest default — correct for PUBLIC / VOLUNTEER who shouldn't browse
 *  raw inventory).
 */
const RESOURCE_FIELD_MAP = Object.freeze({
  districtId: 'districtId',
  blockId:    'blockId',
});

/**
 * Alert collection
 * Alerts are issued district-wide; block-level scoping still makes sense
 * so officers only see alerts for their block.
 */
const ALERT_FIELD_MAP = Object.freeze({
  districtId: 'districtId',
  blockId:    'blockId',
  ownerId:    'issuedBy',
});

/* ─── Core functions ─────────────────────────────────────────────────────── */

/**
 * Build the server-side MongoDB constraint fragment for the given scope.
 *
 * Returns `null` when no constraint is needed (STATE level — sees everything).
 * Returns `{}` (empty — matches nothing) when OWN scope is requested but the
 * collection's fieldMap has no `ownerId` field defined.
 *
 * @param {Readonly<object>} scopeContext  Frozen object from attachScopeFilter
 * @param {Readonly<object>} fieldMap      Collection-specific field-path map
 * @returns {object|null}
 */
function buildScopeConstraint(scopeContext, fieldMap) {
  if (!scopeContext || !fieldMap) {
    throw new TypeError('buildScopeConstraint: scopeContext and fieldMap are required');
  }

  const { scopeLevel, districtId, blockId, userId } = scopeContext;

  switch (scopeLevel) {
    case SCOPE_LEVEL.STATE:
      /* No constraint — STATE_ADMIN sees the entire state */
      return null;

    case SCOPE_LEVEL.DISTRICT: {
      if (!fieldMap.districtId) return {};   // collection has no district field → no results
      return { [fieldMap.districtId]: districtId };
    }

    case SCOPE_LEVEL.BLOCK: {
      if (!fieldMap.blockId) return {};      // collection has no block field → no results
      return { [fieldMap.blockId]: blockId };
    }

    case SCOPE_LEVEL.OWN: {
      if (!fieldMap.ownerId) return {};      // collection has no owner field → no results
      return { [fieldMap.ownerId]: userId };
    }

    default:
      /* NONE or unknown — deny everything as a safety net */
      return { _id: { $exists: false } };
  }
}

/**
 * Merge a caller-supplied filter with the server-enforced scope constraint.
 *
 * • When there is no scope constraint (STATE level), returns callerFilter unchanged.
 * • When there IS a scope constraint, wraps both in $and so BOTH must be satisfied.
 *   This prevents a client from overriding the scope by setting the same field
 *   in their own query parameters.
 *
 * @param {object}           callerFilter  Filter built from req.query / other sources
 * @param {Readonly<object>} scopeContext  Frozen object from attachScopeFilter
 * @param {Readonly<object>} fieldMap      Collection-specific field-path map
 * @returns {object} Safe MongoDB filter ready for Model.find() / Model.countDocuments()
 */
function buildScopedQuery(callerFilter, scopeContext, fieldMap) {
  const constraint = buildScopeConstraint(scopeContext, fieldMap);

  /* STATE_ADMIN → no restriction; return caller's filter as-is */
  if (constraint === null) return callerFilter;

  /* $and ensures scope constraint AND caller filter are both enforced */
  return { $and: [callerFilter, constraint] };
}

/* ─── Exports ────────────────────────────────────────────────────────────── */
module.exports = {
  buildScopeConstraint,
  buildScopedQuery,
  DISASTER_FIELD_MAP,
  RELIEF_CAMP_FIELD_MAP,
  RESOURCE_FIELD_MAP,
  ALERT_FIELD_MAP,
};
