// ── Token storage ──────────────────────────────────────────────────────────
/** localStorage key for the JWT access token. */
export const TOKEN_KEY = 'bdirs_access_token';

// ── API ────────────────────────────────────────────────────────────────────
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

// ── Socket.io ──────────────────────────────────────────────────────────────
/**
 * In dev: Vite proxies both HTTP (/api) and WS (/socket.io) to :5000,
 * so we can use an empty string (same-origin). In production, point this
 * to the deployed API host via VITE_SOCKET_URL.
 */
export const SOCKET_URL = import.meta.env.VITE_SOCKET_URL ?? '';

// ── Roles (mirrors backend config/roles.js) ───────────────────────────────
export const ROLES = Object.freeze({
  PUBLIC:            'PUBLIC',
  VOLUNTEER:         'VOLUNTEER',
  CAMP_MANAGER:      'CAMP_MANAGER',
  FIELD_OFFICER:     'FIELD_OFFICER',
  BLOCK_OFFICER:     'BLOCK_OFFICER',
  DISTRICT_OFFICER:  'DISTRICT_OFFICER',
  STATE_ADMIN:       'STATE_ADMIN',
});

/** Ordered authority hierarchy — higher index = higher authority. */
export const ROLE_HIERARCHY = Object.freeze([
  ROLES.PUBLIC,
  ROLES.VOLUNTEER,
  ROLES.CAMP_MANAGER,
  ROLES.FIELD_OFFICER,
  ROLES.BLOCK_OFFICER,
  ROLES.DISTRICT_OFFICER,
  ROLES.STATE_ADMIN,
]);

/**
 * Returns true when `userRole` has authority ≥ `minimumRole`.
 * @param  {string} userRole
 * @param  {string} minimumRole
 */
export function hasMinimumRole(userRole, minimumRole) {
  return ROLE_HIERARCHY.indexOf(userRole) >= ROLE_HIERARCHY.indexOf(minimumRole);
}

// ── Disaster types ─────────────────────────────────────────────────────────
export const DISASTER_TYPES = Object.freeze([
  { value: 'FLOOD',             label: 'Flood' },
  { value: 'EARTHQUAKE',        label: 'Earthquake' },
  { value: 'CYCLONE',           label: 'Cyclone' },
  { value: 'DROUGHT',           label: 'Drought' },
  { value: 'FIRE',              label: 'Fire' },
  { value: 'LANDSLIDE',         label: 'Landslide' },
  { value: 'HEATWAVE',          label: 'Heatwave' },
  { value: 'COLD_WAVE',         label: 'Cold Wave' },
  { value: 'EPIDEMIC',          label: 'Epidemic' },
  { value: 'LIGHTNING',         label: 'Lightning' },
  { value: 'BRIDGE_COLLAPSE',   label: 'Bridge Collapse' },
  { value: 'BUILDING_COLLAPSE', label: 'Building Collapse' },
  { value: 'OTHER',             label: 'Other' },
]);

// ── Severity levels ────────────────────────────────────────────────────────
export const SEVERITY_LEVELS = Object.freeze([
  { value: 'LOW',      label: 'Low',      color: 'green'  },
  { value: 'MEDIUM',   label: 'Medium',   color: 'amber'  },
  { value: 'HIGH',     label: 'High',     color: 'orange' },
  { value: 'CRITICAL', label: 'Critical', color: 'red'    },
]);

// ── Disaster severity (matches backend Disaster model: LOW/MODERATE/HIGH/CRITICAL) ─
export const DISASTER_SEVERITY_LEVELS = Object.freeze([
  { value: 'LOW',      label: 'Low',      color: 'green'  },
  { value: 'MODERATE', label: 'Moderate', color: 'amber'  },
  { value: 'HIGH',     label: 'High',     color: 'orange' },
  { value: 'CRITICAL', label: 'Critical', color: 'red'    },
]);

// ── Disaster status lifecycle (DRAFT → ACTIVE → ESCALATED → CONTAINED → CLOSED) ─
export const DISASTER_STATUSES = Object.freeze([
  { value: 'DRAFT',     label: 'Draft',     color: 'gray'   },
  { value: 'ACTIVE',    label: 'Active',    color: 'blue'   },
  { value: 'ESCALATED', label: 'Escalated', color: 'orange' },
  { value: 'CONTAINED', label: 'Contained', color: 'green'  },
  { value: 'CLOSED',    label: 'Closed',    color: 'slate'  },
]);

// ── Report statuses ────────────────────────────────────────────────────────
export const REPORT_STATUSES = Object.freeze([
  { value: 'PENDING',   label: 'Pending',   color: 'gray'   },
  { value: 'VERIFIED',  label: 'Verified',  color: 'blue'   },
  { value: 'ACTIONED',  label: 'Actioned',  color: 'green'  },
  { value: 'CLOSED',    label: 'Closed',    color: 'slate'  },
  { value: 'REJECTED',  label: 'Rejected',  color: 'red'    },
  { value: 'DUPLICATE', label: 'Duplicate', color: 'purple' },
]);

// ── Pagination ─────────────────────────────────────────────────────────────
export const DEFAULT_PAGE_SIZE = 25;

// ── Date format ────────────────────────────────────────────────────────────
export const DATE_LOCALE = 'en-IN';
export const DEFAULT_TZ   = 'Asia/Kolkata';
