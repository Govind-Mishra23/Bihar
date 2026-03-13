import Spinner from "@/components/ui/Spinner";
import Badge from "@/components/ui/Badge";
import { truncate, formatDate } from "@/utils/formatters";

/* ── Severity → display config ──────────────────────────────────────── */
const SEV_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
const SEV_COLORS = {
  CRITICAL: { bar: "bg-red-500", text: "text-red-600", bg: "bg-red-100" },
  HIGH: { bar: "bg-orange-500", text: "text-orange-600", bg: "bg-orange-100" },
  MEDIUM: { bar: "bg-amber-500", text: "text-amber-600", bg: "bg-amber-100" },
  LOW: { bar: "bg-green-500", text: "text-green-600", bg: "bg-green-100" },
};

/* ── Severity bar chart ─────────────────────────────────────────────── */
function SeverityChart({ bySeverity = {} }) {
  const total = Object.values(bySeverity).reduce((s, n) => s + n, 0);
  if (total === 0) return null;

  return (
    <div className="space-y-2">
      {SEV_ORDER.map((sev) => {
        const count = bySeverity[sev] ?? 0;
        const pct = total > 0 ? (count / total) * 100 : 0;
        const c = SEV_COLORS[sev] ?? SEV_COLORS.LOW;
        return (
          <div key={sev} className="flex items-center gap-2">
            <span
              className={`w-14 shrink-0 text-[11px] font-medium capitalize ${c.text}`}
            >
              {sev.charAt(0) + sev.slice(1).toLowerCase()}
            </span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
              <div
                className={`h-full rounded-full transition-[width] duration-700 ${c.bar}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="w-5 shrink-0 text-right font-mono text-[11px] text-gray-500">
              {count}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ── Critical alert row ─────────────────────────────────────────────── */
function AlertRow({ report }) {
  return (
    <li className="flex items-start gap-3 py-2">
      <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-red-500" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium capitalize text-gray-800">
          {report.disasterType?.replace(/_/g, " ") ?? "Unknown"}{" "}
          {report.block ? `· ${report.block}` : ""}
        </p>
        {report.rawText && (
          <p className="text-[11px] leading-relaxed text-gray-500">
            {truncate(report.rawText, 90)}
          </p>
        )}
        {report.createdAt && (
          <p className="mt-0.5 text-[10px] text-gray-400">
            {formatDate(report.createdAt, "relative")}
          </p>
        )}
      </div>
    </li>
  );
}

/**
 * AISummaryPanel
 * ──────────────
 * Intelligence digest derived from dashboard report data.
 * Shows severity distribution + top critical incidents.
 *
 * Props
 * ─────
 * reports  : { total, byStatus, bySeverity, topCritical } — from dashboard API
 * loading  : boolean
 * district : string
 * className: string
 */
export default function AISummaryPanel({
  reports,
  loading,
  district,
  className = "",
}) {
  /* ── Loading ───────────────────────────────────────────────────────── */
  if (loading) {
    return (
      <div className={`card flex items-center justify-center p-6 ${className}`}>
        <Spinner size="md" />
      </div>
    );
  }

  /* ── Empty ─────────────────────────────────────────────────────────── */
  if (!reports) {
    return (
      <div
        className={`card flex flex-col items-center justify-center gap-2 p-6 text-center ${className}`}
      >
        <span className="text-2xl">📋</span>
        <p className="text-xs text-gray-400">No situation data available</p>
      </div>
    );
  }

  const {
    total = 0,
    byStatus = {},
    bySeverity = {},
    topCritical = [],
  } = reports;

  /* ── Derive a plain-language status line ───────────────────────────── */
  const criticalCount = bySeverity["CRITICAL"] ?? 0;
  const highCount = bySeverity["HIGH"] ?? 0;
  const pending = byStatus["PENDING"] ?? 0;
  const verified = byStatus["VERIFIED"] ?? 0;
  const actioned = byStatus["ACTIONED"] ?? 0;

  let urgency = "situation is stable";
  if (criticalCount >= 3)
    urgency = "CRITICAL situation — immediate escalation required";
  else if (criticalCount >= 1)
    urgency = "critical incidents active — response teams deployed";
  else if (highCount >= 3)
    urgency = "elevated severity — heightened response recommended";

  return (
    <div className={`card overflow-hidden ${className}`}>
      {/* ── Header ──────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
        <div>
          <h3 className="text-xs font-semibold text-gray-800">
            Situation Intelligence
          </h3>
          {district && (
            <p className="text-[11px] text-gray-400">{district} District</p>
          )}
        </div>
        <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-mono text-gray-500">
          {total} active
        </span>
      </div>

      <div className="p-4">
        {/* ── Headline ─────────────────────────────────────────────── */}
        <div className="mb-4 rounded border border-gray-100 bg-gray-50 px-3 py-2.5">
          <p className="text-xs leading-relaxed text-gray-700">
            <span className="font-medium">Overview — </span>
            {total} active {total === 1 ? "report" : "reports"}; {urgency}.
          </p>
          {(pending > 0 || verified > 0 || actioned > 0) && (
            <p className="mt-1 text-[11px] text-gray-500">
              {pending > 0 && `${pending} pending verification`}
              {pending > 0 && verified > 0 && ", "}
              {verified > 0 && `${verified} verified`}
              {(pending > 0 || verified > 0) && actioned > 0 && ", "}
              {actioned > 0 && `${actioned} actioned`}.
            </p>
          )}
        </div>

        {/* ── Two-column: severity chart + status breakdown ────────── */}
        <div className="mb-4 grid grid-cols-2 gap-4">
          <div>
            <p className="mb-2 text-[10px] font-medium uppercase tracking-wide text-gray-400">
              Severity
            </p>
            <SeverityChart bySeverity={bySeverity} />
          </div>

          <div>
            <p className="mb-2 text-[10px] font-medium uppercase tracking-wide text-gray-400">
              Response Status
            </p>
            <div className="space-y-2">
              {[
                { key: "PENDING", label: "Pending", bg: "bg-amber-500" },
                { key: "VERIFIED", label: "Verified", bg: "bg-brand-500" },
                { key: "ACTIONED", label: "Actioned", bg: "bg-green-500" },
              ].map(({ key, label, bg }) => {
                const count = byStatus[key] ?? 0;
                const pct = total > 0 ? (count / total) * 100 : 0;
                return (
                  <div key={key} className="flex items-center gap-2">
                    <span className="w-14 shrink-0 text-[11px] text-gray-500">
                      {label}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
                      <div
                        className={`h-full rounded-full transition-[width] duration-700 ${bg}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-5 shrink-0 text-right font-mono text-[11px] text-gray-500">
                      {count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* ── Critical alerts ─────────────────────────────────────── */}
        {topCritical.length > 0 && (
          <>
            <div className="mb-2 flex items-center gap-2">
              <p className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
                Critical Incidents
              </p>
              <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                {topCritical.length}
              </span>
            </div>
            <ul className="divide-y divide-gray-50">
              {topCritical.map((r) => (
                <AlertRow key={r._id} report={r} />
              ))}
            </ul>
          </>
        )}

        {topCritical.length === 0 && (
          <p className="rounded border border-green-100 bg-green-50 px-3 py-2 text-[11px] text-green-700">
            ✓ No critical incidents at this time
          </p>
        )}
      </div>
    </div>
  );
}
