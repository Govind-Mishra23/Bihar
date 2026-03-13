'use strict';

const {
  ROLES,
  ROLE_JURISDICTION,
  JURISDICTION,
  JURISDICTION_FIELD,
  hasMinimumRole,
  isSuperiorRole,
} = require('../config/roles');
const ApiError = require('../utils/ApiError');
const logger   = require('../utils/logger');

// ─────────────────────────────────────────────────────────────────────────────
//  RBAC Middleware — Bihar Disaster Intelligence & Response System (BDIRS)
//
//  Middleware summary
//  ─────────────────────────────────────────────────────────────────────────
//  requireRole(min)             Hierarchical gate: actor weight ≥ min weight.
//  requireAnyRole([r1, r2])     Exact set gate: actor must be in list.
//  requireJurisdiction(field?)  Geographic scope enforcement (auto or override).
//  requireSelf(param?)          Actor must be the resource owner.
//  requireOwnerOrRole(min,p?)   Owner bypass OR hierarchical gate.
//  preventRoleEscalation        Body role must be strictly below actor's role.
//
//  Security design principles
//  ─────────────────────────────────────────────────────────────────────────
//  • Every middleware verifies req.user is present; it is never assumed to
//    exist just because authenticate() precedes it in the chain.
//  • Scope comparisons always use .toString() on both sides; Mongoose ObjectId
//    values and plain hex strings are therefore treated identically.
//  • Unknown roles resolve to weight -1 in hasMinimumRole / isSuperiorRole,
//    so misconfigured or unknown roles deny access rather than granting it.
//  • Privilege-escalation attacks (granting oneself a higher role) are blocked
//    at the middleware layer before the service layer is invoked.
//  • All denials are logged so that repeated probing is visible in audit logs.
// ─────────────────────────────────────────────────────────────────────────────

// ── Private helpers ───────────────────────────────────────────────────────────

/**
 * Ensure the authenticated user is active and not suspended.
 *
 * `authenticate` already checks `isActive`, but this guard provides an
 * additional defence for middleware that may execute on refresh-token routes
 * or other paths where `authenticate()` is replaced by a lighter check.
 *
 * @param {object} user  req.user
 * @returns {boolean}
 */
const isAccountOperational = (user) =>
  user?.isActive !== false && user?.isSuspended !== true;

/**
 * Emit a structured denial log entry so that probing attempts are visible in
 * the application log stream without leaking user detail to the caller.
 *
 * @param {string}   reason   Short machine-readable reason token.
 * @param {object}   req      Express request object.
 * @param {string}   [extra]  Optional detail for operators.
 */
const logDenial = (reason, req, extra = '') => {
  logger.warn('[RBAC] Access denied', {
    reason,
    path:      req.originalUrl,
    method:    req.method,
    actorId:   req.user?._id,
    actorRole: req.user?.role,
    ip:        req.ip,
    ...(extra && { detail: extra }),
  });
};

// ─────────────────────────────────────────────────────────────────────────────
//  1.  requireRole — hierarchical minimum-role gate
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Requires the actor's role to meet or exceed `minimumRole` in the privilege
 * hierarchy.  Any role at or above the minimum passes.
 *
 *   STATE_ADMIN ≥ DISTRICT_OFFICER ≥ BLOCK_OFFICER ≥ FIELD_OFFICER
 *     ≥ CAMP_MANAGER ≥ VOLUNTEER ≥ PUBLIC
 *
 * Use this for broad capability gates ("only officers and above").
 * Use requireAnyRole() when exactly one or two specific roles should pass.
 *
 * @param   {string}                            minimumRole  ROLES constant.
 * @returns {import('express').RequestHandler}
 *
 * @example
 *   // Only BLOCK_OFFICER and above may create a disaster report.
 *   router.post('/', authenticate, requireRole(ROLES.BLOCK_OFFICER), ctrl.create);
 */
const requireRole = (minimumRole) => (req, _res, next) => {
  if (!req.user) {
    logDenial('NO_AUTH_CONTEXT', req);
    return next(ApiError.unauthorized());
  }

  if (!isAccountOperational(req.user)) {
    logDenial('ACCOUNT_SUSPENDED', req);
    return next(ApiError.forbidden('Your account has been deactivated or suspended'));
  }

  if (!hasMinimumRole(req.user.role, minimumRole)) {
    logDenial('INSUFFICIENT_ROLE', req, `required=${minimumRole} actual=${req.user.role}`);
    return next(
      ApiError.forbidden(`Access requires ${minimumRole} or above (your role: ${req.user.role})`)
    );
  }

  next();
};

// ─────────────────────────────────────────────────────────────────────────────
//  2.  requireAnyRole — exact role set gate
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Requires the actor's role to be in the explicitly provided set.
 *
 * Use this when access should be granted to specific roles only and you do
 * NOT want adjacent roles in the hierarchy to gain access automatically.
 *
 * @param   {string[]}                          allowedRoles  Array of ROLES constants.
 * @returns {import('express').RequestHandler}
 *
 * @example
 *   // Only CAMP_MANAGER or FIELD_OFFICER may check in an occupant.
 *   router.post('/check-in',
 *     authenticate,
 *     requireAnyRole([ROLES.CAMP_MANAGER, ROLES.FIELD_OFFICER]),
 *     ctrl.checkIn
 *   );
 */
const requireAnyRole = (allowedRoles) => {
  // Build the Set once at factory time — not on every request.
  const allowed = new Set(allowedRoles);

  return (req, _res, next) => {
    if (!req.user) {
      logDenial('NO_AUTH_CONTEXT', req);
      return next(ApiError.unauthorized());
    }

    if (!isAccountOperational(req.user)) {
      logDenial('ACCOUNT_SUSPENDED', req);
      return next(ApiError.forbidden('Your account has been deactivated or suspended'));
    }

    if (!allowed.has(req.user.role)) {
      logDenial('ROLE_NOT_IN_SET', req, `allowed=[${allowedRoles.join(',')}] actual=${req.user.role}`);
      return next(ApiError.forbidden('You do not have permission to perform this action'));
    }

    next();
  };
};

// ─────────────────────────────────────────────────────────────────────────────
//  3.  requireJurisdiction — geographic scope enforcement
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Enforces geographic access control: an actor may only operate on resources
 * that fall within their assigned geographic scope.
 *
 * Jurisdiction hierarchy (widest to narrowest):
 *   STATE_ADMIN     → unrestricted within the state (bypasses check).
 *   DISTRICT_OFFICER → limited to their districtId.
 *   BLOCK_OFFICER,
 *   FIELD_OFFICER,
 *   CAMP_MANAGER,
 *   VOLUNTEER       → limited to their blockId.
 *   PUBLIC          → no geographic jurisdiction; always denied.
 *
 * Scope resolution (first match wins):
 *   1. req.params[scopeField]     URL parameter   e.g. /districts/:districtId/…
 *   2. req.body[scopeField]       Request body    e.g. POST { districtId: '…' }
 *   3. req.resource[scopeField]   Pre-loaded doc  set by a preceding middleware
 *
 * If none of the above provides a scope value, the middleware passes through.
 * The service / repository layer is responsible for scoping DB queries to the
 * actor's jurisdiction when no explicit scope is present in the request.
 *
 * @param   {string|null} [fieldOverride]  Explicit field name to compare instead of
 *                                         the role-derived default (e.g. 'districtId').
 *                                         Useful when the URL parameter name differs
 *                                         from the standard field name.
 * @returns {import('express').RequestHandler}
 *
 * @example
 *   // Route: GET /disasters/:id — district officer can only see their district.
 *   router.get('/:id', authenticate, requireRole(ROLES.FIELD_OFFICER), requireJurisdiction(), ctrl.getById);
 *
 *   // Route: GET /districts/:districtId/camps — fieldOverride matches URL param.
 *   router.get('/:districtId/camps', authenticate, requireJurisdiction('districtId'), ctrl.list);
 */
const requireJurisdiction = (fieldOverride = null) => (req, _res, next) => {
  if (!req.user) {
    logDenial('NO_AUTH_CONTEXT', req);
    return next(ApiError.unauthorized());
  }

  if (!isAccountOperational(req.user)) {
    logDenial('ACCOUNT_SUSPENDED', req);
    return next(ApiError.forbidden('Your account has been deactivated or suspended'));
  }

  const role             = req.user.role;
  const jurisdictionLevel = ROLE_JURISDICTION[role];

  // STATE_ADMIN has unrestricted access within the state — skip all checks.
  if (role === ROLES.STATE_ADMIN || jurisdictionLevel === JURISDICTION.STATE) {
    return next();
  }

  // PUBLIC and any unknown role have null jurisdiction — never allow scoped ops.
  if (!jurisdictionLevel) {
    logDenial('NO_JURISDICTION', req, `role=${role}`);
    return next(ApiError.forbidden('Your role does not permit scoped resource access'));
  }

  // Determine which field to compare.
  // Priority: caller override → auto-derived from role's jurisdiction level.
  const scopeField = fieldOverride ?? JURISDICTION_FIELD[jurisdictionLevel];

  // If the jurisdiction level has no corresponding field (e.g. NATIONAL),
  // no field-level constraint applies — pass through.
  if (!scopeField) return next();

  // Resolve the resource scope from the request in priority order.
  // Both sides are coerced to string so ObjectId ↔ hex-string comparisons work.
  const resourceScope = (
    req.params?.[scopeField]   ??
    req.body?.[scopeField]     ??
    req.resource?.[scopeField] ??
    null
  )?.toString();

  // No scope value present → let the service layer apply its own filters.
  if (!resourceScope) return next();

  // The actor MUST have the scope field populated on their profile.
  const userScope = req.user[scopeField]?.toString();
  if (!userScope) {
    logDenial('USER_SCOPE_UNASSIGNED', req, `field=${scopeField}`);
    return next(
      ApiError.forbidden(
        `Your account has no ${scopeField} assigned. Contact your administrator.`
      )
    );
  }

  if (resourceScope !== userScope) {
    logDenial(
      'SCOPE_MISMATCH', req,
      `field=${scopeField} userScope=${userScope} resourceScope=${resourceScope}`
    );
    return next(
      ApiError.forbidden(
        `Geographic access denied: this resource belongs to a different ` +
        `${jurisdictionLevel.toLowerCase()}`
      )
    );
  }

  next();
};

// ─────────────────────────────────────────────────────────────────────────────
//  4.  requireSelf — owner-only access
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Requires the authenticated actor to be the resource owner, identified by
 * matching req.user._id against a URL parameter.
 *
 * Does NOT accept higher-privilege bypass — use requireOwnerOrRole() for that.
 *
 * @param   {string}                            [paramName='id']  URL param holding the owner's ID.
 * @returns {import('express').RequestHandler}
 *
 * @example
 *   // A user may only delete their own account.
 *   router.delete('/users/:id', authenticate, requireSelf('id'), ctrl.deleteAccount);
 */
const requireSelf = (paramName = 'id') => (req, _res, next) => {
  if (!req.user) {
    logDenial('NO_AUTH_CONTEXT', req);
    return next(ApiError.unauthorized());
  }

  const actorId    = req.user._id?.toString();
  const resourceId = req.params?.[paramName]?.toString();

  if (!resourceId) {
    // Misconfigured route — the expected param is absent.
    return next(ApiError.badRequest(`Missing route parameter: ${paramName}`));
  }

  if (actorId !== resourceId) {
    logDenial('NOT_OWNER', req, `param=${paramName} resourceId=${resourceId}`);
    return next(ApiError.forbidden('You can only perform this action on your own account'));
  }

  next();
};

// ─────────────────────────────────────────────────────────────────────────────
//  5.  requireOwnerOrRole — owner bypass with role fallback
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Passes if the actor IS the resource owner (self-service) OR has the
 * minimum role level required (administrative access).
 *
 * Example use case: a user can update their own profile; an admin can update
 * anyone's profile.
 *
 * @param   {string}                            minimumRole   Minimum role for non-owner access.
 * @param   {string}                            [paramName='id']  URL param holding the owner's ID.
 * @returns {import('express').RequestHandler}
 *
 * @example
 *   router.patch('/users/:id',
 *     authenticate,
 *     requireOwnerOrRole(ROLES.DISTRICT_OFFICER, 'id'),
 *     ctrl.updateProfile
 *   );
 */
const requireOwnerOrRole = (minimumRole, paramName = 'id') => (req, _res, next) => {
  if (!req.user) {
    logDenial('NO_AUTH_CONTEXT', req);
    return next(ApiError.unauthorized());
  }

  if (!isAccountOperational(req.user)) {
    logDenial('ACCOUNT_SUSPENDED', req);
    return next(ApiError.forbidden('Your account has been deactivated or suspended'));
  }

  const actorId    = req.user._id?.toString();
  const resourceId = req.params?.[paramName]?.toString();
  const isSelf     = actorId && resourceId && actorId === resourceId;
  const hasRole    = hasMinimumRole(req.user.role, minimumRole);

  if (!isSelf && !hasRole) {
    logDenial(
      'OWNER_OR_ROLE_FAILED', req,
      `isSelf=${isSelf} role=${req.user.role} required=${minimumRole}`
    );
    return next(
      ApiError.forbidden(
        'Access denied: you must either own this resource or have sufficient privileges'
      )
    );
  }

  next();
};

// ─────────────────────────────────────────────────────────────────────────────
//  6.  preventRoleEscalation — block privilege escalation on role-change routes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Prevents privilege escalation on routes that change a user's role.
 *
 * Enforces two rules on req.body.role (the role being assigned):
 *   A. The new role MUST be strictly below the actor's own role.
 *      — An actor cannot grant a role equal to or above their own.
 *   B. The new role must be a known, valid ROLES constant.
 *      — Rejects arbitrary string values that bypass the weight table.
 *
 * NOTE: This middleware only validates the REQUESTED role (req.body.role).
 * Preventing an actor from modifying a user whose CURRENT role is ≥ the
 * actor's role is a DB-read concern — enforce it in the service / controller
 * layer where the target user document is already fetched:
 *
 *   // In admin.service.js
 *   if (!isSuperiorRole(actor.role, targetUser.role)) {
 *     throw ApiError.forbidden('Cannot modify a peer or superior');
 *   }
 *
 * @type {import('express').RequestHandler}
 *
 * @example
 *   router.patch('/users/:id/role',
 *     authenticate,
 *     requireRole(ROLES.DISTRICT_OFFICER),
 *     preventRoleEscalation,
 *     ctrl.changeRole
 *   );
 */
const preventRoleEscalation = (req, _res, next) => {
  if (!req.user) {
    logDenial('NO_AUTH_CONTEXT', req);
    return next(ApiError.unauthorized());
  }

  const requestedRole = req.body?.role;

  // If no role change is in the body, this middleware is a no-op.
  if (!requestedRole) return next();

  // Rule B — requested role must be a known ROLES constant.
  const validRoles = Object.values(ROLES);
  if (!validRoles.includes(requestedRole)) {
    logDenial('INVALID_ROLE_VALUE', req, `requested=${requestedRole}`);
    return next(ApiError.badRequest(`"${requestedRole}" is not a valid role`));
  }

  // Rule A — the actor must be strictly above the role they are assigning.
  if (!isSuperiorRole(req.user.role, requestedRole)) {
    logDenial(
      'ROLE_ESCALATION_ATTEMPT', req,
      `actorRole=${req.user.role} requestedRole=${requestedRole}`
    );
    return next(
      ApiError.forbidden(
        `You cannot assign the role "${requestedRole}" ` +
        `because it is at or above your own privilege level (${req.user.role})`
      )
    );
  }

  next();
};

// ─────────────────────────────────────────────────────────────────────────────
//  Route usage examples
// ─────────────────────────────────────────────────────────────────────────────
//
//  1. Hierarchical gate — BLOCK_OFFICER and above may update disaster status:
//
//     router.patch('/:id/status',
//       authenticate,
//       requireRole(ROLES.BLOCK_OFFICER),
//       requireJurisdiction(),         // auto-derives blockId from role
//       captureSnapshot(DisasterModel),
//       audit('DISASTER_STATUS_CHANGED', 'DISASTER', 'Disaster'),
//       ctrl.updateStatus
//     );
//
//  2. Exact role set — only CAMP_MANAGER or FIELD_OFFICER may check in:
//
//     router.post('/:id/check-in',
//       authenticate,
//       requireAnyRole([ROLES.CAMP_MANAGER, ROLES.FIELD_OFFICER]),
//       requireJurisdiction(),
//       ctrl.checkIn
//     );
//
//  3. Self-service or admin — user updates own profile, or DISTRICT_OFFICER
//     can update any profile in their district:
//
//     router.patch('/users/:id',
//       authenticate,
//       requireOwnerOrRole(ROLES.DISTRICT_OFFICER),
//       requireJurisdiction(),
//       ctrl.updateProfile
//     );
//
//  4. Role assignment with escalation prevention — DISTRICT_OFFICER can
//     only assign roles below DISTRICT_OFFICER:
//
//     router.patch('/users/:id/role',
//       authenticate,
//       requireRole(ROLES.DISTRICT_OFFICER),
//       preventRoleEscalation,
//       audit('USER_ROLE_CHANGED', 'USER', 'User', 'HIGH'),
//       ctrl.changeRole
//     );
//
//  5. District-scoped listing — DISTRICT_OFFICER sees only their district:
//
//     router.get('/disasters',
//       authenticate,
//       requireRole(ROLES.FIELD_OFFICER),
//       requireJurisdiction(),         // districtId check for DISTRICT_OFFICER,
//                                      // blockId check for BLOCK_OFFICER, etc.
//       ctrl.list
//     );
//
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  requireRole,
  requireAnyRole,
  requireJurisdiction,
  requireSelf,
  requireOwnerOrRole,
  preventRoleEscalation,
};
