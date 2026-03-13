import { useState, useEffect, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { disasterApi } from "@/services/disaster.service";
import Spinner from "@/components/ui/Spinner";
import {
  severityClasses,
  disasterStatusClasses,
  titleCase,
  extractError,
  formatDate,
} from "@/utils/formatters";
import {
  DISASTER_TYPES,
  DISASTER_SEVERITY_LEVELS,
  DISASTER_STATUSES,
  ROLES,
  hasMinimumRole,
} from "@/utils/constants";

const PAGE_SIZE = 20;

/* ── Inline badge ─────────────────────────────────────────────────── */
function StatusBadge({ status }) {
  const cls = disasterStatusClasses(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${cls.bg} ${cls.text}`}
    >
      <span className={`status-dot ${cls.dot}`} />
      {titleCase(status)}
    </span>
  );
}

function SeverityBadge({ severity }) {
  const cls = severityClasses(severity);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${cls.bg} ${cls.text}`}
    >
      <span className={`status-dot ${cls.dot}`} />
      {titleCase(severity)}
    </span>
  );
}

/* ── Component ────────────────────────────────────────────────────── */
export default function DisasterListPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const canCreate = hasMinimumRole(user?.role, ROLES.VOLUNTEER);

  const [disasters, setDisasters] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  /* ── Filter state ─────────────────────────────────────────────── */
  const [filters, setFilters] = useState({
    type: "",
    severity: "",
    status: "",
  });
  const [page, setPage] = useState(1);

  const fetchDisasters = useCallback(
    async (p = 1, f = filters) => {
      setLoading(true);
      setError("");
      try {
        const params = {
          page: p,
          limit: PAGE_SIZE,
          sortBy: "createdAt",
          order: "desc",
        };
        if (f.type) params.type = f.type;
        if (f.severity) params.severity = f.severity;
        if (f.status) params.status = f.status;
        const res = await disasterApi.list(params);
        setDisasters(res.data?.data ?? []);
        setMeta(res.data?.meta ?? { page: p, totalPages: 1, total: 0 });
      } catch (err) {
        setError(extractError(err));
      } finally {
        setLoading(false);
      }
    },
    [filters],
  );

  useEffect(() => {
    setPage(1);
    fetchDisasters(1, filters);
  }, [filters]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleFilterChange = (e) => {
    setFilters((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handlePage = (next) => {
    setPage(next);
    fetchDisasters(next, filters);
  };

  /* ── Render ───────────────────────────────────────────────────── */
  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Disasters</h1>
          <p className="mt-0.5 text-sm text-gray-500">
            {meta.total > 0
              ? `${meta.total} event${meta.total !== 1 ? "s" : ""} recorded`
              : "Disaster event registry"}
          </p>
        </div>
        {canCreate && (
          <button
            onClick={() => navigate("/disasters/new")}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-500"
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
            Report Disaster
          </button>
        )}
      </div>

      {/* ── Filters ── */}
      <div className="flex flex-wrap gap-3">
        <select
          name="type"
          value={filters.type}
          onChange={handleFilterChange}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        >
          <option value="">All Types</option>
          {DISASTER_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>

        <select
          name="severity"
          value={filters.severity}
          onChange={handleFilterChange}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        >
          <option value="">All Severities</option>
          {DISASTER_SEVERITY_LEVELS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        <select
          name="status"
          value={filters.status}
          onChange={handleFilterChange}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        >
          <option value="">All Statuses</option>
          {DISASTER_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        {(filters.type || filters.severity || filters.status) && (
          <button
            onClick={() => setFilters({ type: "", severity: "", status: "" })}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-500 hover:bg-gray-50"
          >
            Clear filters
          </button>
        )}
      </div>

      {/* ── Error ── */}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* ── Table ─────────────────────────────────────────────────── */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {loading && disasters.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-400">
            <Spinner size="md" />
            Loading disasters…
          </div>
        ) : disasters.length === 0 ? (
          <div className="py-16 text-center text-sm text-gray-400">
            No disasters found.
            {canCreate && (
              <span>
                {" "}
                <button
                  onClick={() => navigate("/disasters/new")}
                  className="text-brand-600 hover:underline"
                >
                  Report the first one.
                </button>
              </span>
            )}
          </div>
        ) : (
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Event
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Type
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Severity
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Status
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Location
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Reported
                </th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {disasters.map((d) => (
                <tr key={d._id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900 line-clamp-1">
                      {d.title}
                    </div>
                    {d.eventCode && (
                      <div className="mt-0.5 text-xs text-gray-400 font-mono">
                        {d.eventCode}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {titleCase(d.type)}
                  </td>
                  <td className="px-4 py-3">
                    <SeverityBadge severity={d.severity} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={d.status} />
                  </td>
                  <td className="px-4 py-3 text-gray-500">
                    {[d.location?.village, d.location?.panchayat]
                      .filter(Boolean)
                      .join(", ") || "—"}
                  </td>
                  <td className="px-4 py-3 text-gray-400">
                    {formatDate(d.createdAt, "date")}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      to={`/disasters/${d._id}`}
                      className="text-brand-600 hover:underline font-medium text-xs"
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
