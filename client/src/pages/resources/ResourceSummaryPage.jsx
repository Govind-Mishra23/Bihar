import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { resourceApi } from "@/services/resource.service";
import Spinner from "@/components/ui/Spinner";
import { extractError, titleCase } from "@/utils/formatters";

/* ── Availability bar ───────────────────────────────────────────────── */
function AvailBar({ available, total }) {
  const pct = total > 0 ? Math.min(100, (available / total) * 100) : 0;
  const barCls =
    pct >= 60
      ? "bg-green-500"
      : pct >= 30
        ? "bg-amber-500"
        : pct > 0
          ? "bg-orange-500"
          : "bg-red-500";
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200">
        <div
          className={`h-full rounded-full transition-all ${barCls}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="shrink-0 text-xs tabular-nums text-gray-500">
        {Math.round(pct)}%
      </span>
    </div>
  );
}

/* ── Alert count badge ──────────────────────────────────────────────── */
function AlertBadge({ count }) {
  if (!count) return <span className="text-xs text-gray-400">—</span>;
  return (
    <span className="inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
      {count} alert{count !== 1 ? "s" : ""}
    </span>
  );
}

/* ── Stat card ──────────────────────────────────────────────────────── */
function StatCard({ label, value, sub, color = "gray" }) {
  const map = {
    gray: "bg-gray-50   border-gray-200  text-gray-800",
    green: "bg-green-50  border-green-200 text-green-800",
    blue: "bg-blue-50   border-blue-200  text-blue-800",
    orange: "bg-orange-50 border-orange-200 text-orange-800",
    red: "bg-red-50    border-red-200   text-red-800",
  };
  return (
    <div className={`rounded-xl border px-5 py-4 ${map[color] ?? map.gray}`}>
      <p className="text-xs font-medium opacity-70">{label}</p>
      <p className="mt-1 text-2xl font-extrabold tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 text-xs opacity-60">{sub}</p>}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   Main page
   ══════════════════════════════════════════════════════════════════════ */
export default function ResourceSummaryPage() {
  const { districtId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchSummary = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await resourceApi.getSummary(districtId);
      setRows(res.data?.data ?? res.data ?? []);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, [districtId]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  /* ── Aggregated totals ──────────────────────────────────────────── */
  const totals = rows.reduce(
    (acc, r) => ({
      resourceCount: acc.resourceCount + (r.resourceCount ?? 0),
      totalQuantity: acc.totalQuantity + (r.totalQuantity ?? 0),
      quantityAvailable: acc.quantityAvailable + (r.quantityAvailable ?? 0),
      quantityInUse: acc.quantityInUse + (r.quantityInUse ?? 0),
      quantityReserved: acc.quantityReserved + (r.quantityReserved ?? 0),
      alertCount: acc.alertCount + (r.alertCount ?? 0),
    }),
    {
      resourceCount: 0,
      totalQuantity: 0,
      quantityAvailable: 0,
      quantityInUse: 0,
      quantityReserved: 0,
      alertCount: 0,
    },
  );

  const overallAvailPct =
    totals.totalQuantity > 0
      ? Math.round((totals.quantityAvailable / totals.totalQuantity) * 100)
      : 0;

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="page-container">
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
        <button
          onClick={() => navigate("/resources")}
          className="btn mt-3 text-sm"
        >
          ← Back to Resources
        </button>
      </div>
    );
  }

  return (
    <div className="page-container space-y-6">
      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button
            onClick={() => navigate("/resources")}
            className="mb-2 flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800 transition-colors"
          >
            <svg
              className="h-3 w-3"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M15 19l-7-7 7-7"
              />
            </svg>
            Back to Resources
          </button>
          <h1 className="text-xl font-bold text-gray-900">
            District Inventory Summary
          </h1>
          <p className="mt-0.5 text-sm text-gray-500">
            {user?.district ?? districtId} — all resources aggregated by type
          </p>
        </div>
        <button
          onClick={fetchSummary}
          className="btn flex items-center gap-1.5 text-sm"
        >
          <svg
            className="h-3.5 w-3.5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M4 4v5h.582M20 20v-5h-.581M4.582 9A8 8 0 1119.418 15"
            />
          </svg>
          Refresh
        </button>
      </div>

      {/* ── Headline stat cards ──────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Resource Types" value={rows.length} color="blue" />
        <StatCard
          label="Total Docs"
          value={totals.resourceCount}
          color="gray"
        />
        <StatCard
          label="Total Units"
          value={totals.totalQuantity}
          color="gray"
        />
        <StatCard
          label="Available"
          value={totals.quantityAvailable}
          color="green"
          sub={`${overallAvailPct}% of stock`}
        />
        <StatCard label="In Use" value={totals.quantityInUse} color="orange" />
        <StatCard
          label="Alerts"
          value={totals.alertCount}
          color={totals.alertCount > 0 ? "red" : "gray"}
        />
      </div>

      {/* ── Overall availability bar ───────────────────────────────── */}
      <div className="card">
        <div className="mb-2 flex items-center justify-between text-sm">
          <span className="font-medium text-gray-700">
            Overall Availability
          </span>
          <span className="tabular-nums text-gray-500">
            {totals.quantityAvailable} / {totals.totalQuantity} units
          </span>
        </div>
        <AvailBar
          available={totals.quantityAvailable}
          total={totals.totalQuantity}
        />
      </div>

      {/* ── Per-type breakdown table ────────────────────────────────── */}
      {rows.length === 0 ? (
        <div className="card py-12 text-center text-sm text-gray-400">
          No resource data found for this district.
        </div>
      ) : (
        <div className="card overflow-hidden p-0">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Type
                </th>
                <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Docs
                </th>
                <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Total
                </th>
                <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Available
                </th>
                <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                  In Use
                </th>
                <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Reserved
                </th>
                <th className="px-5 py-3 text-left   text-xs font-semibold uppercase tracking-wide text-gray-500 min-w-[140px]">
                  Availability
                </th>
                <th className="px-5 py-3 text-left   text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Alerts
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map((row) => (
                <tr
                  key={row._id}
                  className="hover:bg-gray-50 transition-colors"
                >
                  <td className="px-5 py-3 font-medium text-gray-900">
                    {titleCase(row._id)}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-gray-600">
                    {row.resourceCount ?? 0}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-gray-800 font-semibold">
                    {row.totalQuantity ?? 0}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-green-700 font-semibold">
                    {row.quantityAvailable ?? 0}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-orange-700">
                    {row.quantityInUse ?? 0}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-blue-700">
                    {row.quantityReserved ?? 0}
                  </td>
                  <td className="px-5 py-3">
                    <AvailBar
                      available={row.quantityAvailable ?? 0}
                      total={row.totalQuantity ?? 0}
                    />
                    <span className="text-[10px] text-gray-400">
                      {row.availabilityPct ?? 0}%
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <AlertBadge count={row.alertCount ?? 0} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-gray-200 bg-gray-50 font-semibold">
                <td className="px-5 py-3 text-xs text-gray-600">Total</td>
                <td className="px-5 py-3 text-right tabular-nums">
                  {totals.resourceCount}
                </td>
                <td className="px-5 py-3 text-right tabular-nums">
                  {totals.totalQuantity}
                </td>
                <td className="px-5 py-3 text-right tabular-nums text-green-700">
                  {totals.quantityAvailable}
                </td>
                <td className="px-5 py-3 text-right tabular-nums text-orange-700">
                  {totals.quantityInUse}
                </td>
                <td className="px-5 py-3 text-right tabular-nums text-blue-700">
                  {totals.quantityReserved}
                </td>
                <td className="px-5 py-3">
                  <AvailBar
                    available={totals.quantityAvailable}
                    total={totals.totalQuantity}
                  />
                </td>
                <td className="px-5 py-3">
                  <AlertBadge count={totals.alertCount} />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* Footer link */}
      <div className="flex justify-end">
        <Link to="/resources" className="btn text-sm">
          View All Resources →
        </Link>
      </div>
    </div>
  );
}
