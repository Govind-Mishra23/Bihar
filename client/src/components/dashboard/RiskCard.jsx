import Spinner from "@/components/ui/Spinner";
import { formatDate } from "@/utils/formatters";

/* ── Alert level config ─────────────────────────────────────────────── */
const LEVELS = {
  LOW: {
    label: "Low Risk",
    bg: "bg-green-50",
    border: "border-green-200",
    bar: "bg-green-500",
    score: "text-green-700",
    badge: "bg-green-100 text-green-700",
    dot: "bg-green-500",
  },
  MODERATE: {
    label: "Moderate",
    bg: "bg-amber-50",
    border: "border-amber-200",
    bar: "bg-amber-500",
    score: "text-amber-700",
    badge: "bg-amber-100 text-amber-700",
    dot: "bg-amber-500",
  },
  HIGH: {
    label: "High Risk",
    bg: "bg-orange-50",
    border: "border-orange-200",
    bar: "bg-orange-500",
    score: "text-orange-700",
    badge: "bg-orange-100 text-orange-700",
    dot: "bg-orange-500",
  },
  CRITICAL: {
    label: "Critical",
    bg: "bg-red-50",
    border: "border-red-200",
    bar: "bg-red-500",
    score: "text-red-700",
    badge: "bg-red-100 text-red-700",
    dot: "bg-red-500",
  },
};

/* ── Score bar sub-component ────────────────────────────────────────── */
function ScoreBar({ score, barCls }) {
  const pct = Math.min(100, Math.max(0, score ?? 0));
  return (
    <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-gray-200">
      <div
        className={`h-full rounded-full transition-[width] duration-700 ease-out ${barCls}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/* ── Component breakdown row ────────────────────────────────────────── */
function CompRow({ label, value, barCls }) {
  const pct = Math.min(100, Math.max(0, (value ?? 0) * 100));
  return (
    <div className="flex items-center gap-3">
      <span className="w-28 shrink-0 text-[11px] text-gray-500">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
        <div
          className={`h-full rounded-full ${barCls}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="w-6 shrink-0 text-right font-mono text-[11px] text-gray-600">
        {pct.toFixed(0)}
      </span>
    </div>
  );
}

/**
 * RiskCard
 * ────────
 * Displays a single district/block risk score.
 *
 * Props
 * ─────
 * data     : risk score object (see riskScore.service.js JSDoc)
 * loading  : boolean
 * className: string
 */
export default function RiskCard({ data, loading, className = "" }) {
  /* ── Loading ──────────────────────────────────────────────────────── */
  if (loading) {
    return (
      <div className={`card flex items-center justify-center p-6 ${className}`}>
        <Spinner size="md" />
      </div>
    );
  }

  /* ── Empty ───────────────────────────────────────────────────────── */
  if (!data) {
    return (
      <div
        className={`card flex flex-col items-center justify-center gap-2 p-6 text-center ${className}`}
      >
        <span className="text-2xl">📊</span>
        <p className="text-xs text-gray-400">Risk data unavailable</p>
      </div>
    );
  }

  const lv = LEVELS[data.alertLevel] ?? LEVELS.LOW;
  const score = data.score ?? 0;
  const comps = data.components ?? {};

  const compLabels = {
    reportFrequency: "Report Frequency",
    severity: "Severity",
    verificationRate: "Verification Rate",
    activeDisasters: "Active Disasters",
  };

  return (
    <div className={`card overflow-hidden border ${lv.border} ${className}`}>
      {/* ── Header ────────────────────────────────────────────────── */}
      <div className={`flex items-center justify-between px-4 py-3 ${lv.bg}`}>
        <div className="flex items-center gap-2">
          <span className={`status-dot ${lv.dot}`} />
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600">
            Risk Score
          </h3>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${lv.badge}`}
        >
          {lv.label}
        </span>
      </div>

      <div className="p-4">
        {/* ── Score number ────────────────────────────────────────── */}
        <div className="flex items-baseline gap-1.5">
          <span
            className={`text-5xl font-black tabular-nums leading-none ${lv.score}`}
          >
            {score.toFixed(1)}
          </span>
          <span className="text-xs text-gray-400">/ 100</span>
        </div>

        <ScoreBar score={score} barCls={lv.bar} />

        {/* ── Component breakdown ─────────────────────────────────── */}
        {Object.keys(comps).length > 0 && (
          <div className="mt-4 space-y-2.5">
            <p className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
              Contributing factors
            </p>
            {Object.entries(comps).map(([key, val]) => (
              <CompRow
                key={key}
                label={compLabels[key] ?? key}
                value={val}
                barCls={lv.bar}
              />
            ))}
          </div>
        )}

        {/* ── Metadata ────────────────────────────────────────────── */}
        {data.computedAt && (
          <p className="mt-4 text-[10px] text-gray-400">
            Last computed {formatDate(data.computedAt, "relative")}
          </p>
        )}
      </div>
    </div>
  );
}
