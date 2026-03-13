import Spinner from "@/components/ui/Spinner";

/* ── Occupancy threshold config ─────────────────────────────────────── */
function occupancyLevel(pct) {
  if (pct >= 100)
    return { bar: "bg-red-500", text: "text-red-600", label: "At Capacity" };
  if (pct >= 80)
    return {
      bar: "bg-orange-500",
      text: "text-orange-600",
      label: "Near Full",
    };
  if (pct >= 60)
    return { bar: "bg-amber-500", text: "text-amber-600", label: "Moderate" };
  return { bar: "bg-green-500", text: "text-green-600", label: "Available" };
}

/* ── Headline number card ───────────────────────────────────────────── */
function HLCard({ label, value, sub }) {
  return (
    <div className="rounded border border-gray-100 bg-gray-50 p-3 text-center">
      <p className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
        {label}
      </p>
      <p className="mt-1 text-xl font-bold tabular-nums text-gray-900">
        {value ?? "—"}
      </p>
      {sub && <p className="mt-0.5 text-[10px] text-gray-400">{sub}</p>}
    </div>
  );
}

/* ── Single camp row ────────────────────────────────────────────────── */
function CampRow({ camp }) {
  const pct = camp.occupancyPct ?? 0;
  const lv = occupancyLevel(pct);

  return (
    <li className="grid grid-cols-[1fr_auto] items-center gap-3 py-2.5">
      <div className="min-w-0">
        {/* Name + location */}
        <p className="truncate text-xs font-medium text-gray-800">
          {camp.name ?? `Camp ${camp._id}`}
        </p>
        {camp.block && (
          <p className="text-[10px] text-gray-400">{camp.block}</p>
        )}
        {/* Occupancy bar */}
        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
          <div
            className={`h-full rounded-full transition-[width] duration-700 ${lv.bar}`}
            style={{ width: `${Math.min(100, pct)}%` }}
          />
        </div>
      </div>

      {/* Pct + slots */}
      <div className="shrink-0 text-right">
        <p className={`text-xs font-bold tabular-nums ${lv.text}`}>
          {pct.toFixed(0)}%
        </p>
        <p className="text-[10px] text-gray-400">
          {camp.currentOccupancy ?? "?"} / {camp.totalCapacity ?? "?"}
        </p>
      </div>
    </li>
  );
}

/**
 * CampOverview
 * ────────────
 * District-wide camp occupancy panel.
 *
 * Props
 * ─────
 * camps    : { summary, list } — from dashboard API (data.camps)
 * loading  : boolean
 * className: string
 */
export default function CampOverview({ camps, loading, className = "" }) {
  /* ── Loading ─────────────────────────────────────────────────────── */
  if (loading) {
    return (
      <div className={`card flex items-center justify-center p-6 ${className}`}>
        <Spinner size="md" />
      </div>
    );
  }

  /* ── Empty ───────────────────────────────────────────────────────── */
  if (!camps?.summary) {
    return (
      <div
        className={`card flex flex-col items-center justify-center gap-2 p-6 text-center ${className}`}
      >
        <span className="text-2xl">⛺</span>
        <p className="text-xs text-gray-400">No camp data available</p>
      </div>
    );
  }

  const {
    totalCamps = 0,
    totalCapacity = 0,
    totalOccupancy = 0,
    overallOccupancyPct = 0,
    availableSlots = 0,
    nearCapacityCount = 0,
    atCapacityCount = 0,
    totalVulnerable = 0,
  } = camps.summary;

  const campList = camps.list ?? [];
  const distLv = occupancyLevel(overallOccupancyPct);

  return (
    <div className={`card overflow-hidden ${className}`}>
      {/* ── Header ──────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
        <h3 className="text-xs font-semibold text-gray-800">Camp Occupancy</h3>
        {atCapacityCount > 0 && (
          <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
            {atCapacityCount} at capacity
          </span>
        )}
      </div>

      <div className="p-4">
        {/* ── Overall bar ─────────────────────────────────────────── */}
        <div className="mb-4">
          <div className="mb-1.5 flex items-end justify-between">
            <span className="text-[11px] text-gray-500">Overall occupancy</span>
            <span className={`text-sm font-bold tabular-nums ${distLv.text}`}>
              {overallOccupancyPct.toFixed(0)}%
            </span>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-gray-100">
            <div
              className={`h-full rounded-full transition-[width] duration-700 ${distLv.bar}`}
              style={{ width: `${Math.min(100, overallOccupancyPct)}%` }}
            />
          </div>
        </div>

        {/* ── Headline grid ──────────────────────────────────────── */}
        <div className="mb-4 grid grid-cols-4 gap-2">
          <HLCard label="Camps" value={totalCamps} />
          <HLCard label="Capacity" value={totalCapacity} />
          <HLCard label="Occupied" value={totalOccupancy} />
          <HLCard label="Available" value={availableSlots} />
        </div>

        {/* ── Warning flags ──────────────────────────────────────── */}
        <div className="mb-4 flex flex-wrap gap-2">
          {nearCapacityCount > 0 && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-medium text-amber-700">
              {nearCapacityCount} near full
            </span>
          )}
          {totalVulnerable > 0 && (
            <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-medium text-blue-700">
              {totalVulnerable} vulnerable persons
            </span>
          )}
        </div>

        {/* ── Per-camp list ─────────────────────────────────────── */}
        {campList.length > 0 && (
          <>
            <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-gray-400">
              Camps by occupancy
            </p>
            <ul className="max-h-56 divide-y divide-gray-50 overflow-y-auto scrollbar-thin">
              {campList.map((camp) => (
                <CampRow key={camp._id} camp={camp} />
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
