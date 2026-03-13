import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { reliefCampApi } from "@/services/reliefCamp.service";
import Spinner from "@/components/ui/Spinner";
import { extractError, titleCase } from "@/utils/formatters";

/* ── Colour helpers (same as CampDetailPage) ────────────────────────── */
function campStatusCls(status) {
  const map = {
    SETTING_UP: {
      bg: "bg-gray-100",
      text: "text-gray-700",
      dot: "bg-gray-400",
      bar: "bg-gray-400",
    },
    ACTIVE: {
      bg: "bg-green-100",
      text: "text-green-800",
      dot: "bg-green-500",
      bar: "bg-green-500",
    },
    FULL: {
      bg: "bg-red-100",
      text: "text-red-800",
      dot: "bg-red-500",
      bar: "bg-red-500",
    },
    INACTIVE: {
      bg: "bg-slate-100",
      text: "text-slate-700",
      dot: "bg-slate-400",
      bar: "bg-slate-400",
    },
    CLOSING: {
      bg: "bg-orange-100",
      text: "text-orange-800",
      dot: "bg-orange-500",
      bar: "bg-orange-500",
    },
    CLOSED: {
      bg: "bg-slate-100",
      text: "text-slate-600",
      dot: "bg-slate-300",
      bar: "bg-slate-300",
    },
  };
  return (
    map[status] ?? {
      bg: "bg-gray-100",
      text: "text-gray-700",
      dot: "bg-gray-400",
      bar: "bg-gray-400",
    }
  );
}

function StatusBadge({ status }) {
  const cls = campStatusCls(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${cls.bg} ${cls.text}`}
    >
      <span className={`status-dot ${cls.dot}`} />
      {titleCase(status)}
    </span>
  );
}

/* ── Stat card ──────────────────────────────────────────────────────── */
function StatCard({ label, value, sub, color = "gray" }) {
  const colorMap = {
    gray: "bg-gray-50  border-gray-200  text-gray-800",
    green: "bg-green-50 border-green-200 text-green-800",
    blue: "bg-blue-50  border-blue-200  text-blue-800",
    orange: "bg-orange-50 border-orange-200 text-orange-800",
    red: "bg-red-50   border-red-200   text-red-800",
  };
  return (
    <div
      className={`rounded-xl border px-5 py-4 ${colorMap[color] ?? colorMap.gray}`}
    >
      <p className="text-xs font-medium opacity-70">{label}</p>
      <p className="mt-1 text-2xl font-extrabold tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 text-xs opacity-60">{sub}</p>}
    </div>
  );
}

/* ── Occupancy fill bar ─────────────────────────────────────────────── */
function FillBar({ current, total, barClass }) {
  const pct = total > 0 ? Math.min(100, (current / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200">
        <div
          className={`h-full rounded-full transition-all ${barClass}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="shrink-0 text-xs tabular-nums text-gray-500">
        {Math.round(pct)}%
      </span>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   Main page
   ══════════════════════════════════════════════════════════════════════ */
export default function CampSummaryPage() {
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
      const res = await reliefCampApi.getCapacitySummary(districtId);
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

  /* ── Aggregates ─────────────────────────────────────────────────── */
  const totalCapacity = rows.reduce((s, r) => s + (r.totalCapacity ?? 0), 0);
  const totalOccupancy = rows.reduce(
    (s, r) => s + (r.currentOccupancy ?? 0),
    0,
  );
  const totalCamps = rows.reduce((s, r) => s + (r.campCount ?? 0), 0);
  const activeCamps = rows.find((r) => r._id === "ACTIVE");
  const overallFillPct =
    totalCapacity > 0 ? Math.round((totalOccupancy / totalCapacity) * 100) : 0;

  /* ── Loading / error ────────────────────────────────────────────── */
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
          onClick={() => navigate("/relief-camps")}
          className="btn mt-3 text-sm"
        >
          ← Back to Camps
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
            onClick={() => navigate("/relief-camps")}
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
            Back to Camps
          </button>
          <h1 className="text-xl font-bold text-gray-900">
            District Capacity Summary
          </h1>
          <p className="mt-0.5 text-sm text-gray-500">
            {user?.district ?? districtId} — all relief camps aggregated by
            status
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

      {/* ── Overall summary cards ───────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard label="Total Camps" value={totalCamps} color="blue" />
        <StatCard
          label="Total Capacity"
          value={totalCapacity}
          sub="beds / spaces"
          color="gray"
        />
        <StatCard
          label="Total Occupancy"
          value={totalOccupancy}
          color={overallFillPct >= 90 ? "red" : "green"}
        />
        <StatCard
          label="Overall Fill"
          value={`${overallFillPct}%`}
          sub={`${totalOccupancy} of ${totalCapacity}`}
          color={
            overallFillPct >= 90
              ? "red"
              : overallFillPct >= 70
                ? "orange"
                : "green"
          }
        />
      </div>

      {/* ── Overall fill bar ──────────────────────────────────────── */}
      <div className="card">
        <div className="mb-2 flex items-center justify-between text-sm">
          <span className="font-medium text-gray-700">District Occupancy</span>
          <span className="tabular-nums text-gray-500">
            {totalOccupancy} / {totalCapacity}
          </span>
        </div>
        <FillBar
          current={totalOccupancy}
          total={totalCapacity}
          barClass={
            overallFillPct >= 90
              ? "bg-red-500"
              : overallFillPct >= 70
                ? "bg-orange-500"
                : "bg-green-500"
          }
        />
      </div>

      {/* ── Per-status breakdown ──────────────────────────────────── */}
      {rows.length === 0 ? (
        <div className="card py-12 text-center text-sm text-gray-400">
          No camp data available for this district.
        </div>
      ) : (
        <div className="card overflow-hidden p-0">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Status
                </th>
                <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Camps
                </th>
                <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Capacity
                </th>
                <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Occupancy
                </th>
                <th className="px-5 py-3 text-left   text-xs font-semibold uppercase tracking-wide text-gray-500 min-w-[140px]">
                  Fill Rate
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map((row) => {
                const cls = campStatusCls(row._id);
                const pct =
                  row.totalCapacity > 0
                    ? Math.round(
                        ((row.currentOccupancy ?? 0) / row.totalCapacity) * 100,
                      )
                    : 0;
                return (
                  <tr
                    key={row._id}
                    className="hover:bg-gray-50 transition-colors"
                  >
                    <td className="px-5 py-3">
                      <StatusBadge status={row._id} />
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums font-medium text-gray-800">
                      {row.campCount ?? 0}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-gray-600">
                      {row.totalCapacity ?? 0}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-gray-600">
                      {row.currentOccupancy ?? 0}
                    </td>
                    <td className="px-5 py-3">
                      <FillBar
                        current={row.currentOccupancy ?? 0}
                        total={row.totalCapacity ?? 0}
                        barClass={cls.bar}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-gray-200 bg-gray-50 font-semibold">
                <td className="px-5 py-3 text-xs text-gray-600">Total</td>
                <td className="px-5 py-3 text-right tabular-nums text-gray-800">
                  {totalCamps}
                </td>
                <td className="px-5 py-3 text-right tabular-nums text-gray-800">
                  {totalCapacity}
                </td>
                <td className="px-5 py-3 text-right tabular-nums text-gray-800">
                  {totalOccupancy}
                </td>
                <td className="px-5 py-3">
                  <FillBar
                    current={totalOccupancy}
                    total={totalCapacity}
                    barClass={
                      overallFillPct >= 90
                        ? "bg-red-500"
                        : overallFillPct >= 70
                          ? "bg-orange-500"
                          : "bg-green-500"
                    }
                  />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* ── Quick link to camps list ───────────────────────────────── */}
      <div className="flex justify-end">
        <Link to="/relief-camps" className="btn text-sm">
          View All Camps →
        </Link>
      </div>
    </div>
  );
}
