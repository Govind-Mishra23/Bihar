import { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import {
  FiList,
  FiFilter,
  FiChevronLeft,
  FiChevronRight,
  FiAlertTriangle,
  FiCheckCircle,
  FiXCircle,
  FiRefreshCw,
} from "react-icons/fi";
import { adminApi } from "@/services/admin.service";
import Spinner from "@/components/ui/Spinner";
import {
  extractError,
  titleCase,
  formatDate,
  severityClasses,
} from "@/utils/formatters";

/* ── Severity badge ────────────────────────────────────────────────── */
function SeverityBadge({ level }) {
  const cls = severityClasses(level);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls.bg} ${cls.text}`}
    >
      <span className={`status-dot ${cls.dot}`} />
      {titleCase(level)}
    </span>
  );
}

/* ── Status badge ──────────────────────────────────────────────────── */
function OutcomeBadge({ status }) {
  if (status === "SUCCESS") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-800">
        <FiCheckCircle className="h-3 w-3" /> Success
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
      <FiXCircle className="h-3 w-3" /> Failure
    </span>
  );
}

/* known modules & severities derived from schema */
const MODULES = [
  "AUTH",
  "DISASTER",
  "REPORT",
  "RELIEF_CAMP",
  "RESOURCE",
  "ADMIN",
  "RISK_SCORE",
];
const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const STATUSES = ["SUCCESS", "FAILURE"];

/* ══════════════════════════════════════════════════════════════════════
   AdminAuditLogPage
   ══════════════════════════════════════════════════════════════════════ */
export default function AdminAuditLogPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  /* read initial actorId from query param (set when navigating from user detail) */
  const [actorId, setActorId] = useState(searchParams.get("actorId") ?? "");
  const [action, setAction] = useState("");
  const [module, setModule] = useState("");
  const [severity, setSeverity] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);

  const [logs, setLogs] = useState([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = { page, limit: 50 };
      if (actorId) params.actorId = actorId.trim();
      if (action) params.action = action.trim().toUpperCase();
      if (module) params.module = module;
      if (severity) params.severity = severity;
      if (status) params.status = status;
      const res = await adminApi.listAuditLogs(params);
      setLogs(res.data?.data ?? []);
      setMeta(
        res.data?.meta ?? { page: 1, limit: 50, total: 0, totalPages: 1 },
      );
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, [actorId, action, module, severity, status, page]);

  useEffect(() => {
    setPage(1);
  }, [actorId, action, module, severity, status]);
  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  /* sync actorId filter into URL so sharing works */
  useEffect(() => {
    const next = new URLSearchParams();
    if (actorId) next.set("actorId", actorId);
    setSearchParams(next, { replace: true });
  }, [actorId, setSearchParams]);

  function clearFilters() {
    setActorId("");
    setAction("");
    setModule("");
    setSeverity("");
    setStatus("");
    setPage(1);
  }

  const hasFilters = actorId || action || module || severity || status;

  return (
    <div className="page-container space-y-5">
      {/* ── Header ─────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FiList className="h-5 w-5 text-brand-600" />
          <h1 className="text-xl font-bold text-gray-900">Audit Log Viewer</h1>
          {meta.total > 0 && (
            <span className="ml-1 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-700">
              {meta.total}
            </span>
          )}
        </div>
        <button
          onClick={fetchLogs}
          className="btn flex items-center gap-1.5 text-sm"
        >
          <FiRefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* ── Filters ────────────────────────────────────────────── */}
      <div className="card space-y-3 p-3">
        <div className="flex items-center gap-1.5 text-xs font-medium text-gray-500">
          <FiFilter className="h-3.5 w-3.5" /> Filters
          {hasFilters && (
            <button
              onClick={clearFilters}
              className="ml-2 text-brand-600 hover:text-brand-800"
            >
              Clear all
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {/* Actor ID */}
          <input
            value={actorId}
            onChange={(e) => setActorId(e.target.value)}
            placeholder="Actor ID (ObjectId)"
            className="input h-8 text-xs w-52"
          />
          {/* Action */}
          <input
            value={action}
            onChange={(e) => setAction(e.target.value)}
            placeholder="Action (e.g. DISASTER_REPORTED)"
            className="input h-8 text-xs w-52"
          />
          {/* Module */}
          <select
            value={module}
            onChange={(e) => setModule(e.target.value)}
            className="input h-8 text-xs"
          >
            <option value="">All Modules</option>
            {MODULES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          {/* Severity */}
          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            className="input h-8 text-xs"
          >
            <option value="">All Severities</option>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </select>
          {/* Status */}
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="input h-8 text-xs"
          >
            <option value="">All Outcomes</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ── Error ──────────────────────────────────────────────── */}
      {error && (
        <div className="flex items-center gap-2 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          <FiAlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {/* ── Table ──────────────────────────────────────────────── */}
      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Spinner size="lg" />
        </div>
      ) : logs.length === 0 ? (
        <div className="card py-12 text-center text-sm text-gray-400">
          No audit logs found.
        </div>
      ) : (
        <div className="card overflow-hidden p-0">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Timestamp
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Action
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Module
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Actor
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Method
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Endpoint
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Severity
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Outcome
                </th>
                <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                  ms
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {logs.map((log) => (
                <tr
                  key={log._id}
                  className="hover:bg-gray-50 transition-colors"
                >
                  <td className="px-4 py-2.5 text-xs tabular-nums text-gray-500 whitespace-nowrap">
                    {formatDate(log.createdAt)}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[11px] text-gray-800">
                      {log.action}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-600">
                    {log.module}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="text-xs font-medium text-gray-800">
                      {titleCase(log.actorRole)}
                    </div>
                    <div className="text-[11px] text-gray-400 font-mono">
                      {String(log.actorId).slice(-8)}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                        log.method === "GET"
                          ? "bg-blue-100 text-blue-700"
                          : log.method === "POST"
                            ? "bg-green-100 text-green-700"
                            : log.method === "PATCH"
                              ? "bg-amber-100 text-amber-700"
                              : log.method === "DELETE"
                                ? "bg-red-100 text-red-700"
                                : "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {log.method}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 max-w-[200px]">
                    <span
                      className="block truncate font-mono text-[11px] text-gray-500"
                      title={log.endpoint}
                    >
                      {log.endpoint}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <SeverityBadge level={log.severity} />
                  </td>
                  <td className="px-4 py-2.5">
                    <OutcomeBadge status={log.status} />
                    {log.errorCode && (
                      <div className="text-[11px] text-red-500 mt-0.5">
                        {log.errorCode}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-xs text-gray-400">
                    {log.durationMs ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Pagination ─────────────────────────────────────────── */}
      {meta.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-gray-500">
          <span>
            Showing {(meta.page - 1) * meta.limit + 1}–
            {Math.min(meta.page * meta.limit, meta.total)} of {meta.total}
          </span>
          <div className="flex items-center gap-1">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="btn h-7 w-7 p-0 disabled:opacity-40"
            >
              <FiChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-2 tabular-nums">
              {page} / {meta.totalPages}
            </span>
            <button
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="btn h-7 w-7 p-0 disabled:opacity-40"
            >
              <FiChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
