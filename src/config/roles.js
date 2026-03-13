'use strict';

/**
 * BDIRS Role Hierarchy (lowest → highest privilege)
 * Each role inherits permissions of all roles below it.
 */
const ROLES = Object.freeze({
  PUBLIC: 'PUBLIC',
  VOLUNTEER: 'VOLUNTEER',
  CAMP_MANAGER: 'CAMP_MANAGER',
  FIELD_OFFICER: 'FIELD_OFFICER',
  BLOCK_OFFICER: 'BLOCK_OFFICER',
  DISTRICT_OFFICER: 'DISTRICT_OFFICER',
  STATE_ADMIN: 'STATE_ADMIN',
});

/**
 * Numeric weight for hierarchy comparison.
 * Higher number = higher privilege.
 */
const ROLE_WEIGHT = Object.freeze({
  [ROLES.PUBLIC]: 0,
  [ROLES.VOLUNTEER]: 1,
  [ROLES.CAMP_MANAGER]: 2,
  [ROLES.FIELD_OFFICER]: 3,
  [ROLES.BLOCK_OFFICER]: 4,
  [ROLES.DISTRICT_OFFICER]: 5,
  [ROLES.STATE_ADMIN]: 6,
});

/**
 * Returns true if `actorRole` has at least the privilege level of `requiredRole`.
 */
const hasMinimumRole = (actorRole, requiredRole) =>
  (ROLE_WEIGHT[actorRole] ?? -1) >= (ROLE_WEIGHT[requiredRole] ?? Infinity);

module.exports = { ROLES, ROLE_WEIGHT, hasMinimumRole };
