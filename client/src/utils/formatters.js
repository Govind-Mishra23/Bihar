import { DATE_LOCALE, DEFAULT_TZ } from './constants';

/**
 * Format an ISO date string or Date into a locale-aware display string.
 *
 * @param  {string|Date|null}  date
 * @param  {'date'|'datetime'|'time'|'relative'} [mode='datetime']
 * @returns {string}
 *
 * @example
 * formatDate('2026-03-05T14:30:00Z')           // "05 Mar 2026, 8:00 PM"
 * formatDate('2026-03-05T14:30:00Z', 'date')   // "05 Mar 2026"
 * formatDate('2026-03-05T14:30:00Z', 'time')   // "8:00 PM"
 * formatDate('2026-03-05T14:30:00Z', 'relative') // "2 hours ago"
 */
export function formatDate(date, mode = 'datetime') {
  if (!date) return '—';
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d)) return '—';

  if (mode === 'relative') return relativeTime(d);

  const opts = { timeZone: DEFAULT_TZ };

  if (mode === 'date') {
    return d.toLocaleDateString(DATE_LOCALE, {
      ...opts,
      day: '2-digit', month: 'short', year: 'numeric',
    });
  }

  if (mode === 'time') {
    return d.toLocaleTimeString(DATE_LOCALE, {
      ...opts,
      hour: '2-digit', minute: '2-digit', hour12: true,
    });
  }

  // 'datetime' default
  return d.toLocaleString(DATE_LOCALE, {
    ...opts,
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  });
}

/**
 * Convert a Date to a relative time string.
 * Uses Intl.RelativeTimeFormat when available.
 *
 * @param  {Date} d
 * @returns {string}  e.g. "3 minutes ago", "in 2 hours"
 */
export function relativeTime(d) {
  const now    = Date.now();
  const diffMs = d.getTime() - now;
  const abs    = Math.abs(diffMs);

  const rtf = new Intl.RelativeTimeFormat(DATE_LOCALE, { numeric: 'auto' });

  if (abs < 60_000)             return rtf.format(Math.round(diffMs / 1_000),   'second');
  if (abs < 3_600_000)          return rtf.format(Math.round(diffMs / 60_000),  'minute');
  if (abs < 86_400_000)         return rtf.format(Math.round(diffMs / 3_600_000), 'hour');
  if (abs < 7 * 86_400_000)     return rtf.format(Math.round(diffMs / 86_400_000), 'day');
  return formatDate(d, 'date');
}

/**
 * Trim a long string to `maxLen` characters, appending "…".
 *
 * @param  {string}  str
 * @param  {number}  [maxLen=120]
 * @returns {string}
 */
export function truncate(str, maxLen = 120) {
  if (!str) return '';
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen).trimEnd() + '…';
}

/**
 * Convert a SCREAMING_SNAKE_CASE enum value to Title Case.
 * 'DISTRICT_OFFICER' → 'District Officer'
 *
 * @param  {string}  str
 * @returns {string}
 */
export function titleCase(str) {
  if (!str) return '';
  return str
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Map a severity or status value to Tailwind colour tokens
 * (badge bg + text classes).
 *
 * Returns { bg, text, dot } Tailwind class strings.
 *
 * @param  {'LOW'|'MEDIUM'|'HIGH'|'CRITICAL'|string} level
 * @returns {{ bg: string, text: string, dot: string }}
 */
export function severityClasses(level) {
  const map = {
    LOW:      { bg: 'bg-green-100',  text: 'text-green-800',  dot: 'bg-green-500'  },
    MEDIUM:   { bg: 'bg-amber-100',  text: 'text-amber-800',  dot: 'bg-amber-500'  },
    MODERATE: { bg: 'bg-amber-100',  text: 'text-amber-800',  dot: 'bg-amber-500'  },
    HIGH:     { bg: 'bg-orange-100', text: 'text-orange-800', dot: 'bg-orange-500' },
    CRITICAL: { bg: 'bg-red-100',    text: 'text-red-800',    dot: 'bg-red-500'    },
  };
  return map[level] ?? { bg: 'bg-gray-100', text: 'text-gray-700', dot: 'bg-gray-400' };
}

/**
 * Map disaster status to Tailwind colour tokens.
 *
 * @param  {'DRAFT'|'ACTIVE'|'ESCALATED'|'CONTAINED'|'CLOSED'} status
 * @returns {{ bg: string, text: string, dot: string }}
 */
export function disasterStatusClasses(status) {
  const map = {
    DRAFT:     { bg: 'bg-gray-100',   text: 'text-gray-700',   dot: 'bg-gray-400'   },
    ACTIVE:    { bg: 'bg-blue-100',   text: 'text-blue-800',   dot: 'bg-blue-500'   },
    ESCALATED: { bg: 'bg-orange-100', text: 'text-orange-800', dot: 'bg-orange-500' },
    CONTAINED: { bg: 'bg-green-100',  text: 'text-green-800',  dot: 'bg-green-500'  },
    CLOSED:    { bg: 'bg-slate-100',  text: 'text-slate-700',  dot: 'bg-slate-400'  },
  };
  return map[status] ?? { bg: 'bg-gray-100', text: 'text-gray-700', dot: 'bg-gray-400' };
}

/**
 * Map report status to Tailwind colour tokens.
 *
 * @param  {'PENDING'|'VERIFIED'|'ACTIONED'|'CLOSED'|'REJECTED'|'DUPLICATE'} status
 * @returns {{ bg: string, text: string, dot: string }}
 */
export function statusClasses(status) {
  const map = {
    PENDING:   { bg: 'bg-gray-100',   text: 'text-gray-700',   dot: 'bg-gray-400'   },
    VERIFIED:  { bg: 'bg-blue-100',   text: 'text-blue-800',   dot: 'bg-blue-500'   },
    ACTIONED:  { bg: 'bg-green-100',  text: 'text-green-800',  dot: 'bg-green-500'  },
    CLOSED:    { bg: 'bg-slate-100',  text: 'text-slate-700',  dot: 'bg-slate-400'  },
    REJECTED:  { bg: 'bg-red-100',    text: 'text-red-800',    dot: 'bg-red-500'    },
    DUPLICATE: { bg: 'bg-purple-100', text: 'text-purple-800', dot: 'bg-purple-500' },
  };
  return map[status] ?? { bg: 'bg-gray-100', text: 'text-gray-700', dot: 'bg-gray-400' };
}

/**
 * Extract a human-readable error message from an Axios error response.
 *
 * @param  {unknown} err
 * @returns {string}
 */
export function extractError(err) {
  if (!err) return 'An unexpected error occurred';
  if (typeof err === 'string') return err;

  // Axios error structure from our ApiResponse util
  const data = err?.response?.data;
  if (data?.message) return data.message;
  if (data?.errors?.length) {
    return data.errors.map((e) => e.message ?? e).join(', ');
  }

  return err?.message ?? 'An unexpected error occurred';
}
