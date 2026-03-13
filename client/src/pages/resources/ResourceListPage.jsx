import { useState, useEffect, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { resourceApi } from "@/services/resource.service";
import Spinner from "@/components/ui/Spinner";
import { extractError, titleCase, formatDate } from "@/utils/formatters";
import { ROLES, hasMinimumRole } from "@/utils/constants";

const PAGE_SIZE = 20;

/* ── Resource type options (mirrors backend validator) ──────────────── */
const RESOURCE_TYPES = [
  "BOAT",
  "RESCUE_BOAT",
  "LIFE_JACKET",
  "FOOD_PACKET",
  "DRINKING_WATER",
  "MEDICINE_KIT",
  "FIRST_AID_KIT",
  "BLANKET",
  "TENT",
  "GENERATOR",
  "AMBULANCE",
  "HELICOPTER",
  "PUMP",
  "OTHER",
];

/* ── Status colours ─────────────────────────────────────────────────── */
function resourceStatusCls(status) {
  const map = {
    AVAILABLE: {
      bg: "bg-green-100",
      text: "text-green-800",
      dot: "bg-green-500",
    },
    PARTIALLY_DEPLOYED: {
      bg: "bg-blue-100",
      text: "text-blue-800",
      dot: "bg-blue-500",
    },
    FULLY_DEPLOYED: {
      bg: "bg-orange-100",
      text: "text-orange-800",
      dot: "bg-orange-500",
    },
    DEPLETED: { bg: "bg-red-100", text: "text-red-800", dot: "bg-red-500" },
    RESERVED: {
      bg: "bg-purple-100",
      text: "text-purple-800",
      dot: "bg-purple-500",
    },
    IN_TRANSIT: { bg: "bg-sky-100", text: "text-sky-800", dot: "bg-sky-500" },
    MAINTENANCE: {
      bg: "bg-amber-100",
      text: "text-amber-800",
      dot: "bg-amber-500",
    },
    DECOMMISSIONED: {
      bg: "bg-slate-100",
      text: "text-slate-600",
      dot: "bg-slate-300",
    },
    EXPIRED: {
      bg: "bg-slate-100",
      text: "text-slate-600",
      dot: "bg-slate-300",
    },
  };
  return (
    map[status] ?? {
      bg: "bg-gray-100",
      text: "text-gray-700",
      dot: "bg-gray-400",
    }
  );
}

function alertCls(level) {
  return level === "CRITICAL"
    ? "bg-red-100 text-red-700"
    : level === "WARNING"
      ? "bg-amber-100 text-amber-700"
      : "bg-gray-100 text-gray-500";
}

function StatusBadge({ status }) {
  const cls = resourceStatusCls(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${cls.bg} ${cls.text}`}
    >
      <span className={`status-dot ${cls.dot}`} />
      {titleCase(status)}
    </span>
  );
}

function QuantityBar({ available, total }) {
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
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-gray-100">
        <div
          className={`h-full rounded-full ${barCls}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs tabular-nums text-gray-500">
        {available}/{total}
      </span>
    </div>
  );
}

/* ── Resource type filter pills ─────────────────────────────────────── */
const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "AVAILABLE", label: "Available" },
  { value: "PARTIALLY_DEPLOYED", label: "Partial" },
  { value: "FULLY_DEPLOYED", label: "Deployed" },
  { value: "DEPLETED", label: "Depleted" },
  { value: "MAINTENANCE", label: "Maintenance" },
];

const ALERT_FILTERS = [
  { value: "", label: "All Alerts" },
  { value: "WARNING", label: "Warning" },
  { value: "CRITICAL", label: "Critical" },
];

export default function ResourceListPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const canCreate = hasMinimumRole(user?.role, ROLES.BLOCK_OFFICER);
  const canSummary = hasMinimumRole(user?.role, ROLES.DISTRICT_OFFICER);

  const [resources, setResources] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [alertFilter, setAlertFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [page, setPage] = useState(1);

  const fetchResources = useCallback(
    async (p = 1, opts = {}) => {
      setLoading(true);
      setError("");
      try {
        const params = { page: p, limit: PAGE_SIZE };
        const s = opts.status ?? statusFilter;
        const a = opts.alertLevel ?? alertFilter;
        const t = opts.type ?? typeFilter;
        if (s) params.status = s;
        if (a) params.alertLevel = a;
        if (t) params.resourceType = t;
        const res = await resourceApi.list(params);
        setResources(res.data?.data ?? []);
        setMeta(res.data?.meta ?? { page: p, totalPages: 1, total: 0 });
      } catch (err) {
        setError(extractError(err));
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, alertFilter, typeFilter],
  );

  useEffect(() => {
    fetchResources(1);
    setPage(1);
  }, [statusFilter, alertFilter, typeFilter]); // eslint-disable-line
  useEffect(() => {
    fetchResources(page);
  }, [page]); // eslint-disable-line

  return (
    <div className="page-container space-y-5">
      {/* ── Header ───────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Resources</h1>
          <p className="mt-0.5 text-sm text-gray-500">
            {meta.total} resource{meta.total !== 1 ? "s" : ""} in your
            jurisdiction
          </p>
        </div>
        <div className="flex gap-2">
          {canSummary && user?.districtId && (
            <Link
              to={`/resources/summary/${user.districtId}`}
              className="btn text-sm"
            >
              District Summary
            </Link>
          )}
          {canCreate && (
            <button
              onClick={() => navigate("/resources/new")}
              className="btn-primary text-sm"
            >
              + New Resource
            </button>
          )}
        </div>
      </div>

      {/* ── Filters ──────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Status pills */}
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.value}
              onClick={() => setStatusFilter(f.value)}
              className={`rounded-full border px-3 py-0.5 text-xs font-medium transition-colors ${
                statusFilter === f.value
                  ? "border-brand-600 bg-brand-600 text-white"
                  : "border-gray-200 bg-white text-gray-600 hover:border-brand-400"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Alert level select */}
        <select
          value={alertFilter}
          onChange={(e) => setAlertFilter(e.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-700 focus:border-brand-500 focus:outline-none"
        >
          {ALERT_FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>

        {/* Resource type select */}
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-700 focus:border-brand-500 focus:outline-none"
        >
          <option value="">All Types</option>
          {RESOURCE_TYPES.map((t) => (
            <option key={t} value={t}>
              {titleCase(t)}
            </option>
          ))}
        </select>
      </div>

      {/* ── Error ────────────────────────────────────────────────── */}
      {error && (
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {/* ── Table ────────────────────────────────────────────────── */}
      <div className="card overflow-hidden p-0">
        {loading ? (
          <div className="flex h-48 items-center justify-center">
            <Spinner size="lg" />
          </div>
        ) : resources.length === 0 ? (
          <p className="py-12 text-center text-sm text-gray-400">
            No resources found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Name
                  </th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Type
                  </th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Availability
                  </th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Status
                  </th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Alert
                  </th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Location
                  </th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {resources.map((r) => {
                  const alertLevel = r.thresholdAlert?.alertLevel ?? "OK";
                  return (
                    <tr
                      key={r._id}
                      className="hover:bg-gray-50 transition-colors"
                    >
                      <td className="px-5 py-3">
                        <span className="font-medium text-gray-900">
                          {r.name}
                        </span>
                        {r.serialNumber && (
                          <p className="text-[10px] font-mono text-gray-400">
                            {r.serialNumber}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3 text-xs text-gray-600">
                        {titleCase(r.resourceType)}
                      </td>
                      <td className="px-5 py-3">
                        <QuantityBar
                          available={r.quantityAvailable ?? 0}
                          total={r.totalQuantity ?? 0}
                        />
                        <span className="text-[10px] text-gray-400">
                          {r.unit}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="px-5 py-3">
                        {alertLevel !== "OK" && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${alertCls(alertLevel)}`}
                          >
                            {alertLevel}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-xs text-gray-500">
                        {r.district}
                        {r.block && (
                          <span className="text-gray-400"> / {r.block}</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Link
                          to={`/resources/${r._id}`}
                          className="text-xs font-medium text-brand-600 hover:underline"
                        >
                          View →
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Pagination ───────────────────────────────────────────── */}
      {meta.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-gray-500">
            Page {meta.page} of {meta.totalPages}
          </span>
          <div className="flex gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="btn text-xs disabled:opacity-40"
            >
              Previous
            </button>
            <button
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="btn text-xs disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
