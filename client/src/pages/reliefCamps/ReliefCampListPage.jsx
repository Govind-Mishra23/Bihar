import { useState, useEffect, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { reliefCampApi } from "@/services/reliefCamp.service";
import Spinner from "@/components/ui/Spinner";
import { extractError, titleCase, formatDate } from "@/utils/formatters";
import { ROLES, hasMinimumRole } from "@/utils/constants";

const PAGE_SIZE = 20;

const CAMP_STATUSES = [
  { value: "SETTING_UP", label: "Setting Up" },
  { value: "ACTIVE", label: "Active" },
  { value: "FULL", label: "Full" },
  { value: "INACTIVE", label: "Inactive" },
  { value: "CLOSING", label: "Closing" },
  { value: "CLOSED", label: "Closed" },
];

function campStatusCls(status) {
  const map = {
    SETTING_UP: {
      bg: "bg-gray-100",
      text: "text-gray-700",
      dot: "bg-gray-400",
    },
    ACTIVE: { bg: "bg-green-100", text: "text-green-800", dot: "bg-green-500" },
    FULL: { bg: "bg-red-100", text: "text-red-800", dot: "bg-red-500" },
    INACTIVE: {
      bg: "bg-slate-100",
      text: "text-slate-700",
      dot: "bg-slate-400",
    },
    CLOSING: {
      bg: "bg-orange-100",
      text: "text-orange-800",
      dot: "bg-orange-500",
    },
    CLOSED: { bg: "bg-slate-100", text: "text-slate-600", dot: "bg-slate-300" },
  };
  return (
    map[status] ?? {
      bg: "bg-gray-100",
      text: "text-gray-700",
      dot: "bg-gray-400",
    }
  );
}

function OccupancyBar({ current, total }) {
  const pct = total > 0 ? Math.min(100, (current / total) * 100) : 0;
  const barCls =
    pct >= 100
      ? "bg-red-500"
      : pct >= 80
        ? "bg-orange-500"
        : pct >= 60
          ? "bg-amber-500"
          : "bg-green-500";
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-gray-100">
        <div
          className={`h-full rounded-full ${barCls}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs tabular-nums text-gray-500">
        {current}/{total}
      </span>
    </div>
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

export default function ReliefCampListPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const canCreate = hasMinimumRole(user?.role, ROLES.CAMP_MANAGER);
  const canViewSummary = hasMinimumRole(user?.role, ROLES.DISTRICT_OFFICER);
  const canListFull = hasMinimumRole(user?.role, ROLES.FIELD_OFFICER);

  const [camps, setCamps] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);

  const fetchCamps = useCallback(
    async (p = 1, s = status) => {
      setLoading(true);
      setError("");
      try {
        const params = { page: p, limit: PAGE_SIZE };
        if (s) params.status = s;
        const res = await (canListFull
          ? reliefCampApi.list(params)
          : reliefCampApi.listPublic(params));
        setCamps(res.data?.data ?? []);
        setMeta(res.data?.meta ?? { page: p, totalPages: 1, total: 0 });
      } catch (err) {
        setError(extractError(err));
      } finally {
        setLoading(false);
      }
    },
    [status],
  );

  useEffect(() => {
    setPage(1);
    fetchCamps(1, status);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  const handlePage = (next) => {
    setPage(next);
    fetchCamps(next, status);
  };

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Relief Camps</h1>
          <p className="mt-0.5 text-sm text-gray-500">
            {meta.total > 0
              ? `${meta.total} camp${meta.total !== 1 ? "s" : ""}`
              : "Camp registry"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canViewSummary && user?.districtId && (
            <Link
              to={`/relief-camps/summary/${user.districtId}`}
              className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              District Summary
            </Link>
          )}
          {canCreate && (
            <button
              onClick={() => navigate("/relief-camps/new")}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-700"
            >
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 4v16m8-8H4"
                />
              </svg>
              New Camp
            </button>
          )}
        </div>
      </div>

      {/* ── Status filter ── */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setStatus("")}
          className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
            status === ""
              ? "bg-brand-600 text-white"
              : "bg-white border border-gray-300 text-gray-600 hover:bg-gray-50"
          }`}
        >
          All
        </button>
        {CAMP_STATUSES.map((s) => (
          <button
            key={s.value}
            onClick={() => setStatus(s.value)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              status === s.value
                ? "bg-brand-600 text-white"
                : "bg-white border border-gray-300 text-gray-600 hover:bg-gray-50"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* ── Error ── */}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* ── Table ── */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {loading && camps.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-400">
            <Spinner size="md" />
            Loading camps…
          </div>
        ) : camps.length === 0 ? (
          <div className="py-16 text-center text-sm text-gray-400">
            No relief camps found.
            {canCreate && (
              <button
                onClick={() => navigate("/relief-camps/new")}
                className="ml-1 text-brand-600 hover:underline"
              >
                Create the first one.
              </button>
            )}
          </div>
        ) : (
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Camp
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Status
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Occupancy
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Location
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Updated
                </th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {camps.map((camp) => (
                <tr
                  key={camp._id}
                  className="hover:bg-gray-50 transition-colors"
                >
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900 line-clamp-1">
                      {camp.campName ?? camp.name}
                    </div>
                    {camp.campCode && (
                      <div className="mt-0.5 font-mono text-[10px] text-gray-400">
                        {camp.campCode}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={camp.status} />
                  </td>
                  <td className="px-4 py-3">
                    <OccupancyBar
                      current={camp.currentOccupancy ?? 0}
                      total={camp.totalCapacity ?? 0}
                    />
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs">
                    {[camp.block, camp.district].filter(Boolean).join(", ") ||
                      "—"}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-400">
                    {formatDate(camp.updatedAt ?? camp.createdAt, "date")}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      to={`/relief-camps/${camp._id}`}
                      className="text-xs font-medium text-brand-600 hover:underline"
                    >
                      View →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* ── Pagination ── */}
      {meta.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-gray-500">
          <span>
            Page {meta.page} of {meta.totalPages}
          </span>
          <div className="flex gap-2">
            <button
              disabled={page <= 1}
              onClick={() => handlePage(page - 1)}
              className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40 hover:bg-gray-50"
            >
              ← Prev
            </button>
            <button
              disabled={page >= meta.totalPages}
              onClick={() => handlePage(page + 1)}
              className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40 hover:bg-gray-50"
            >
              Next →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
