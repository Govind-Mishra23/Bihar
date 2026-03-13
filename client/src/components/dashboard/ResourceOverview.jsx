import Spinner from "@/components/ui/Spinner";

/* ── Alert level config ─────────────────────────────────────────────── */
const ALERT_CONFIG = {
  CRITICAL: {
    bg: "bg-red-50",
    border: "border-red-200",
    badge: "bg-red-100 text-red-700",
    dot: "bg-red-500",
    text: "text-red-700",
  },
  WARNING: {
    bg: "bg-amber-50",
    border: "border-amber-200",
    badge: "bg-amber-100 text-amber-700",
    dot: "bg-amber-500",
    text: "text-amber-700",
  },
  OK: {
    bg: "bg-green-50",
    border: "border-green-200",
    badge: "bg-green-100 text-green-700",
    dot: "bg-green-500",
    text: "text-green-700",
  },
};

/* ── Headline summary card ──────────────────────────────────────────── */
function AlertBadge({ level, count }) {
  if (!count) return null;
  const c = ALERT_CONFIG[level] ?? ALERT_CONFIG.OK;
  return (
    <div
      className={`flex items-center gap-2 rounded border px-3 py-2 ${c.bg} ${c.border}`}
    >
      <span className={`status-dot shrink-0 ${c.dot}`} />
      <span className={`text-xs font-semibold ${c.text}`}>{count}</span>
      <span className={`text-[11px] ${c.text} opacity-80`}>
        {level.charAt(0) + level.slice(1).toLowerCase()}
      </span>
    </div>
  );
}

/* ── Individual resource alert row ─────────────────────────────────── */
function ResourceRow({ resource }) {
  const lv = ALERT_CONFIG[resource.alertLevel] ?? ALERT_CONFIG.OK;
  const typeLabel = (resource.resourceType ?? "Resource")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <li
      className={`flex items-center justify-between gap-3 rounded border px-3 py-2.5 ${lv.bg} ${lv.border}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className={`status-dot shrink-0 ${lv.dot}`} />
        <div className="min-w-0">
          <p className={`text-xs font-medium truncate ${lv.text}`}>
            {typeLabel}
          </p>
          {resource.block && (
            <p className="text-[10px] text-gray-500">{resource.block}</p>
          )}
        </div>
      </div>

      <div className="shrink-0 text-right">
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${lv.badge}`}
        >
          {resource.alertLevel}
        </span>
        {resource.quantityAvailable !== undefined && (
          <p className="mt-0.5 font-mono text-[10px] text-gray-500">
            {resource.quantityAvailable} remaining
          </p>
        )}
      </div>
    </li>
  );
}

/**
 * ResourceOverview
 * ────────────────
 * Shows resource alert status across the district.
 *
 * Props
 * ─────
 * resourceAlerts : { counts, byType } — from dashboard API
 * boats          : { totalAvailable, byType } — from dashboard API
 * loading        : boolean
 * className      : string
 */
export default function ResourceOverview({
  resourceAlerts,
  boats,
  loading,
  className = "",
}) {
  /* ── Loading ─────────────────────────────────────────────────────── */
  if (loading) {
    return (
      <div className={`card flex items-center justify-center p-6 ${className}`}>
        <Spinner size="md" />
      </div>
    );
  }

  /* ── Empty ───────────────────────────────────────────────────────── */
  if (!resourceAlerts) {
    return (
      <div
        className={`card flex flex-col items-center justify-center gap-2 p-6 text-center ${className}`}
      >
        <span className="text-2xl">◈</span>
        <p className="text-xs text-gray-400">No resource data available</p>
      </div>
    );
  }

  const counts = resourceAlerts.counts ?? {};
  const byType = resourceAlerts.byType ?? [];
  const totalBoats = boats?.totalAvailable ?? 0;
  const boatTypes = boats?.byType ?? [];

  const criticalCount = counts.CRITICAL ?? 0;
  const warningCount = counts.WARNING ?? 0;
  const okCount = counts.OK ?? 0;
  const totalAlerts = criticalCount + warningCount;

  return (
    <div className={`card overflow-hidden ${className}`}>
      {/* ── Header ──────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
        <h3 className="text-xs font-semibold text-gray-800">Resource Status</h3>
        {totalAlerts > 0 ? (
          <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
            {totalAlerts} alert{totalAlerts !== 1 ? "s" : ""}
          </span>
        ) : (
          <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-[11px] font-medium text-green-700">
            All OK
          </span>
        )}
      </div>

      <div className="p-4">
        {/* ── Alert summary badges ─────────────────────────────────── */}
        <div className="mb-4 flex flex-wrap gap-2">
          <AlertBadge level="CRITICAL" count={criticalCount} />
          <AlertBadge level="WARNING" count={warningCount} />
          <AlertBadge level="OK" count={okCount} />
        </div>

        {/* ── Boats widget ─────────────────────────────────────────── */}
        <div className="mb-4 rounded border border-brand-100 bg-brand-50 px-3 py-2.5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wide text-brand-600 opacity-80">
                Available Boats
              </p>
              <p className="mt-0.5 text-2xl font-black tabular-nums text-brand-700">
                {totalBoats}
              </p>
            </div>
            {boatTypes.length > 0 && (
              <div className="space-y-0.5 text-right">
                {boatTypes.map((bt) => (
                  <p
                    key={bt.resourceType}
                    className="text-[11px] text-brand-600"
                  >
                    {bt.quantityAvailable}×{" "}
                    {bt.resourceType.replace(/_/g, " ").toLowerCase()}
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ── Alert list ───────────────────────────────────────────── */}
        {byType.length > 0 ? (
          <>
            <p className="mb-2 text-[10px] font-medium uppercase tracking-wide text-gray-400">
              Active Alerts
            </p>
            <ul className="max-h-56 space-y-1.5 overflow-y-auto scrollbar-thin">
              {byType.map((r, i) => (
                <ResourceRow key={`${r.resourceType}-${i}`} resource={r} />
              ))}
            </ul>
          </>
        ) : (
          <p className="rounded border border-green-100 bg-green-50 px-3 py-2 text-[11px] text-green-700">
            ✓ All resources within normal levels
          </p>
        )}
      </div>
    </div>
  );
}
