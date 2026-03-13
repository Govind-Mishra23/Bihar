/**
 * MetricsDashboard.jsx
 * Governance performance KPI panel (Day 3).
 *
 * Calls GET /analytics/governance and renders 5 metric sections:
 *   1. Average Verification Time
 *   2. Average Time to Action
 *   3. Camp Overcrowding Events
 *   4. Resource Shortage Frequency
 *   5. Alert Escalations
 *
 * Uses simple CSS bars — no external chart library needed.
 */
import { useState, useEffect } from "react";
import analyticsApi from "@/services/analytics.service";

/* ── helpers ────────────────────────────────────────────────── */
function msToHrs(ms) {
  if (ms == null) return "—";
  const h = ms / 3_600_000;
  return h < 1 ? `${Math.round(ms / 60_000)} min` : `${h.toFixed(1)} hrs`;
}

function perfColor(ms, goodMs, warnMs) {
  if (ms == null) return "bg-gray-300";
  if (ms <= goodMs) return "bg-green-500";
  if (ms <= warnMs) return "bg-amber-400";
  return "bg-red-500";
}

function KpiCard({ title, children, badge }) {
  return (
    <div className="card">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
          {title}
        </h3>
        {badge && (
          <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
            {badge}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function TimeMetric({ data, goodMs, warnMs }) {
  if (!data?.length)
    return <p className="text-sm text-gray-400">No data yet</p>;
  return (
    <div className="space-y-3">
      {data.map((row, i) => (
        <div key={i}>
          <div className="flex items-end justify-between mb-1">
            <span className="text-xs text-gray-500">
              {row._id === "OVERALL" ? "All Districts" : row._id}
            </span>
            <div className="text-right">
              <span className="text-xl font-bold text-gray-800">
                {row.avgFormatted ?? msToHrs(row.avgMs)}
              </span>
              <span className="ml-1.5 text-xs text-gray-400">
                ({row.count} samples)
              </span>
            </div>
          </div>
          <div className="h-2 w-full rounded-full bg-gray-100">
            <div
              className={`h-2 rounded-full transition-all duration-500 ${perfColor(row.avgMs, goodMs, warnMs)}`}
              style={{
                width: `${Math.min(100, (row.avgMs / (warnMs * 2)) * 100)}%`,
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── Component ──────────────────────────────────────────────── */
export default function MetricsDashboard() {
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState(null);
  const [period, setPeriod] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const { data } = await analyticsApi.governance();
        if (!active) return;
        const payload = data?.data ?? data;
        setMetrics(payload?.metrics ?? null);
        setPeriod(payload?.period ?? null);
      } catch (err) {
        if (!active) return;
        setError(
          err?.response?.data?.message ?? "Failed to load governance metrics.",
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="card animate-pulse">
            <div className="h-4 w-32 rounded bg-gray-200 mb-3" />
            <div className="h-8 w-24 rounded bg-gray-100" />
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error}
      </div>
    );
  }

  if (!metrics) {
    return (
      <div className="card text-center py-8 text-sm text-gray-400">
        No governance data available.
      </div>
    );
  }

  const {
    avgVerificationTime,
    avgTimeToAction,
    campOvercrowding,
    resourceShortages,
    alertEscalations,
  } = metrics;

  // Aggregate resource shortage totals
  const shortageByType = (resourceShortages ?? []).reduce((acc, s) => {
    const rt = s._id?.resourceType ?? s._id ?? "Other";
    const al = s._id?.alertLevel ?? "—";
    const key = `${rt}|${al}`;
    if (!acc[key])
      acc[key] = { resourceType: rt, alertLevel: al, count: 0, avgQty: 0 };
    acc[key].count += s.count ?? 0;
    acc[key].avgQty = s.avgQuantity ?? 0;
    return acc;
  }, {});

  const shortageRows = Object.values(shortageByType);

  const ALERT_STYLE = {
    CRITICAL: "text-red-600",
    HIGH: "text-orange-500",
    MODERATE: "text-amber-600",
    LOW: "text-green-600",
  };

  return (
    <div className="space-y-5">
      {/* Period banner */}
      {period && (
        <div className="flex items-center gap-3 text-xs text-gray-400">
          <span>
            Generated:{" "}
            {period.generatedAt
              ? new Date(period.generatedAt).toLocaleString("en-IN")
              : "—"}
          </span>
          {period.from && <span>From: {period.from}</span>}
          {period.to && <span>To: {period.to}</span>}
        </div>
      )}

      {/* Row 1: time metrics */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <KpiCard title="Avg Verification Time" badge="Target < 1hr">
          {/* Good ≤1hr, Warn ≤3hrs */}
          <TimeMetric
            data={avgVerificationTime}
            goodMs={3_600_000}
            warnMs={10_800_000}
          />
        </KpiCard>

        <KpiCard title="Avg Time to Action" badge="Target < 2hrs">
          {/* Good ≤2hrs, Warn ≤6hrs */}
          <TimeMetric
            data={avgTimeToAction}
            goodMs={7_200_000}
            warnMs={21_600_000}
          />
        </KpiCard>
      </div>

      {/* Row 2: camp + escalations */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <KpiCard title="Camp Overcrowding">
          {campOvercrowding?.length ? (
            <div className="space-y-2">
              {campOvercrowding.map((row, i) => (
                <div key={i} className="flex items-center justify-between">
                  <div>
                    <p className="text-2xl font-bold text-gray-800">
                      {row.overcrowdingEvents ?? 0}
                    </p>
                    <p className="text-xs text-gray-400">overcrowding events</p>
                  </div>
                  <div className="text-right">
                    <p
                      className={`text-xl font-bold ${(row.maxOccupancyPct ?? 0) > 100 ? "text-red-600" : "text-green-600"}`}
                    >
                      {row.maxOccupancyPct ?? 0}%
                    </p>
                    <p className="text-xs text-gray-400">peak occupancy</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-400">
              No overcrowding events recorded
            </p>
          )}
        </KpiCard>

        <KpiCard title="Alert Escalations">
          {alertEscalations?.length ? (
            <div className="space-y-2">
              {alertEscalations.map((row, i) => (
                <div key={i} className="flex items-center gap-4">
                  <p className="text-4xl font-black text-orange-500">
                    {row.escalations ?? 0}
                  </p>
                  <div>
                    <p className="text-sm font-medium text-gray-700">
                      Total escalations
                    </p>
                    <p className="text-xs text-gray-400">
                      {row._id === "OVERALL" ? "All districts" : row._id}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-400">No escalations in period</p>
          )}
        </KpiCard>
      </div>

      {/* Row 3: resource shortages table */}
      <KpiCard title="Resource Shortage Frequency">
        {shortageRows.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-xs text-gray-400 uppercase tracking-wide">
                  <th className="pb-2 text-left font-medium">Resource Type</th>
                  <th className="pb-2 text-left font-medium">Alert Level</th>
                  <th className="pb-2 text-right font-medium">Occurrences</th>
                  <th className="pb-2 text-right font-medium">
                    Avg Qty Needed
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {shortageRows.map((row, i) => (
                  <tr key={i} className="hover:bg-gray-50/70">
                    <td className="py-2 font-medium text-gray-700">
                      {row.resourceType}
                    </td>
                    <td className="py-2">
                      <span
                        className={`text-xs font-semibold ${ALERT_STYLE[row.alertLevel] ?? "text-gray-600"}`}
                      >
                        {row.alertLevel}
                      </span>
                    </td>
                    <td className="py-2 text-right text-gray-600">
                      {row.count}
                    </td>
                    <td className="py-2 text-right text-gray-600">
                      {row.avgQty?.toFixed(1) ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-gray-400">
            No resource shortage data in this period
          </p>
        )}
      </KpiCard>
    </div>
  );
}
