'use strict';

/**
 * @file scopeFilter.middleware.js
 * @description Attaches a frozen scope-context object to every authenticated request.
 *
 * WHY THIS EXISTS
 * ───────────────
 * RBAC (rbac.middleware.js) decides WHETHER a user may reach a route.
 * This middleware decides WHAT DATA the user may see once inside that route.
 *
 * Concretely it sets req[SCOPE_CONTEXT_KEY] to a frozen descriptor like:
 *
 *   { scopeLevel: 'DISTRICT', role: 'DISTRICT_OFFICER',
 *     userId: ObjectId, districtId: ObjectId, blockId: null }
 *
 * Downstream, buildScopedQuery() (scopeQuery.js) converts that descriptor
 * into a MongoDB $and clause that is ANDed in ADDITION to any client-supplied
 * query params — meaning a rogue client cannot override the constraint by
 * sending a different districtId in the request query string.
 *
 * SCOPE LEVELS (narrowest → widest)
 * ──────────────────────────────────
 *   NONE     – not used for real roles; safety fallback
 *   OWN      – only documents owned by this user (reportedBy / createdBy)
 *   BLOCK    – all documents in the user's block
 *   DISTRICT – all documents in the user's district
 *   STATE    – all documents in the state (no geographic constraint)
 *
 * ROLE → SCOPE LEVEL MAPPING
 * ──────────────────────────
 *   STATE_ADMIN      → STATE
 *   DISTRICT_OFFICER → DISTRICT  (requires districtId on User)
 *   BLOCK_OFFICER    → BLOCK     (requires blockId on User)
 *   FIELD_OFFICER    → BLOCK     (requires blockId on User)
 *   CAMP_MANAGER     → BLOCK     (blockId; no campId field on User model)
 *   VOLUNTEER        → BLOCK     (requires blockId on User)
 *   PUBLIC           → OWN
 */

const { ROLES }    = require('../config/roles');
const ApiError     = require('../utils/ApiError');

/* ─── Public symbol (matches pattern used by AUDIT_SNAPSHOT_KEY) ─────────── */
const SCOPE_CONTEXT_KEY = Symbol.for('bdirs.scopeContext');

/* ─── Scope level constants ──────────────────────────────────────────────── */
const SCOPE_LEVEL = Object.freeze({
  STATE:    'STATE',
  DISTRICT: 'DISTRICT',
  BLOCK:    'BLOCK',
  OWN:      'OWN',
  NONE:     'NONE',
});

/* ─── Role → scope level table ───────────────────────────────────────────── */
const ROLE_SCOPE = Object.freeze({
  [ROLES.STATE_ADMIN]:      SCOPE_LEVEL.STATE,
  [ROLES.DISTRICT_OFFICER]: SCOPE_LEVEL.DISTRICT,
  [ROLES.BLOCK_OFFICER]:    SCOPE_LEVEL.BLOCK,
  [ROLES.FIELD_OFFICER]:    SCOPE_LEVEL.BLOCK,
  [ROLES.CAMP_MANAGER]:     SCOPE_LEVEL.BLOCK,   // User model has no campId — fall back to blockId
  [ROLES.VOLUNTEER]:        SCOPE_LEVEL.BLOCK,
  [ROLES.PUBLIC]:           SCOPE_LEVEL.OWN,
});

/* ─── Helpers ────────────────────────────────────────────────────────────── */

/**
 * Build the frozen scope-context object from a Mongoose User document (req.user).
 *
 * @param {object} user  Mongoose User doc attached by authenticate middleware
 * @returns {Readonly<object>}
 * @throws {ApiError} 403 when required geographic fields are absent
 */
function buildScopeContext(user) {
  const role       = user.role;
  const scopeLevel = ROLE_SCOPE[role] ?? SCOPE_LEVEL.NONE;

  /* Validate that the user record actually carries the fields we need. */
  if (scopeLevel === SCOPE_LEVEL.DISTRICT && !user.districtId) {
    throw ApiError.forbidden(
      `Role ${role} requires a districtId on the user account but none is set.`
    );
  }
  if (scopeLevel === SCOPE_LEVEL.BLOCK && !user.blockId) {
    throw ApiError.forbidden(
      `Role ${role} requires a blockId on the user account but none is set.`
    );
  }

  return Object.freeze({
    scopeLevel,
    role,
    userId:     user._id     ?? null,
    districtId: user.districtId ?? null,
    blockId:    user.blockId    ?? null,
  });
}

/* ─── Middleware ─────────────────────────────────────────────────────────── */

/**
 * Express middleware — must come AFTER `authenticate` (which sets req.user).
 *
 * Attaches req[SCOPE_CONTEXT_KEY] = frozen scope-context object.
 * Rejects with 401 if no authenticated user is present.
 * Rejects with 403 if the user's role requires geographic fields that are missing.
 *
 * Usage in routes:
 *   router.get('/', authenticate, attachScopeFilter, listHandler);
 */
function attachScopeFilter(req, res, next) {
  if (!req.user) {
    return next(ApiError.unauthorized('Authentication required before scope filter.'));
  }

  try {
    req[SCOPE_CONTEXT_KEY] = buildScopeContext(req.user);
    return next();
  } catch (err) {
    return next(err);  // ApiError.forbidden from buildScopeContext propagates cleanly
  }
}

/* ─── Exports ────────────────────────────────────────────────────────────── */
module.exports = {
  attachScopeFilter,
  buildScopeContext,   // exported for unit tests
  SCOPE_CONTEXT_KEY,
  SCOPE_LEVEL,
  ROLE_SCOPE,          // exported for tests / other middleware
};
