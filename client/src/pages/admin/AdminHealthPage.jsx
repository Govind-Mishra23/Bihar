import { useState, useEffect, useCallback } from "react";
import {
  FiActivity,
  FiDatabase,
  FiCpu,
  FiClock,
  FiServer,
  FiCheckCircle,
  FiAlertTriangle,
  FiRefreshCw,
} from "react-icons/fi";
import { adminApi } from "@/services/admin.service";
import Spinner from "@/components/ui/Spinner";
import { extractError } from "@/utils/formatters";

/* ── Helpers ───────────────────────────────────────────────────────── */
function formatUptime(seconds) {
  const s = Math.floor(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sc = s % 60;
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  parts.push(`${sc}s`);
  return parts.join(" ");
}

/* ── Stat card component ───────────────────────────────────────────── */
function HealthCard({
  icon: Icon,
  label,
  value,
  sub,
  ok = true,
  large = false,
}) {
  return (
    <div className={`card flex flex-col gap-1.5 ${large ? "p-6" : "p-5"}`}>
      <div className="flex items-center gap-2">
        <span
          className={`inline-flex h-8 w-8 items-center justify-center rounded-full ${ok ? "bg-green-100" : "bg-red-100"}`}
        >
          <Icon
            className={`h-4 w-4 ${ok ? "text-green-700" : "text-red-600"}`}
          />
        </span>
        <span className="text-xs font-medium text-gray-500">{label}</span>
      </div>
      <p
        className={`text-2xl font-extrabold ${ok ? "text-gray-900" : "text-red-600"}`}
      >
        {value}
      </p>
      {sub && <p className="text-xs text-gray-400">{sub}</p>}
    </div>
  );
}

/* ── DB state colours ──────────────────────────────────────────────── */
function DbStateBadge({ dbState }) {
  const connected = dbState === "connected";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${connected ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}
    >
      <span
        className={`status-dot ${connected ? "bg-green-500 live-pulse" : "bg-red-400"}`}
      />
      {connected ? "Database Connected" : "Database Disconnected"}
    </span>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   AdminHealthPage
   ══════════════════════════════════════════════════════════════════════ */
export default function AdminHealthPage() {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastFetched, setLastFetched] = useState(null);

  const fetchHealth = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await adminApi.getHealth();
      setHealth(res.data?.data ?? res.data);
      setLastFetched(new Date());
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHealth();
    /* auto-refresh every 30s */
    const timer = setInterval(fetchHealth, 30_000);
    return () => clearInterval(timer);
  }, [fetchHealth]);

  const isOk = health?.status === "OK" && health?.dbState === "connected";

  return (
    <div className="page-container space-y-6">
      {/* ── Header ─────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FiActivity className="h-5 w-5 text-brand-600" />
          <h1 className="text-xl font-bold text-gray-900">System Health</h1>
        </div>
        <div className="flex items-center gap-3">
          {lastFetched && (
            <span className="text-xs text-gray-400">
              Last checked: {lastFetched.toLocaleTimeString()}
            </span>
          )}
          <button
            onClick={fetchHealth}
            disabled={loading}
            className="btn flex items-center gap-1.5 text-sm"
          >
            <FiRefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        </div>
      </div>

      {/* ── Error ──────────────────────────────────────────────── */}
      {error && (
        <div className="flex items-center gap-2 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          <FiAlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {loading && !health ? (
        <div className="flex h-48 items-center justify-center">
          <Spinner size="lg" />
        </div>
      ) : health ? (
        <>
          {/* ── Overall status banner ──────────────────────────── */}
          <div
            className={`rounded-xl border-2 px-6 py-5 flex items-center gap-4 ${isOk ? "border-green-200 bg-green-50" : "border-red-200 bg-red-50"}`}
          >
            {isOk ? (
              <FiCheckCircle className="h-8 w-8 text-green-600 shrink-0" />
            ) : (
              <FiAlertTriangle className="h-8 w-8 text-red-500 shrink-0" />
            )}
            <div>
              <p
                className={`text-lg font-bold ${isOk ? "text-green-800" : "text-red-700"}`}
              >
                {isOk ? "All Systems Operational" : "System Degraded"}
              </p>
              <p
                className={`text-sm ${isOk ? "text-green-600" : "text-red-500"}`}
              >
                Status: <strong>{health.status}</strong>
              </p>
            </div>
            <div className="ml-auto">
              <DbStateBadge dbState={health.dbState} />
            </div>
          </div>

          {/* ── Metric cards ───────────────────────────────────── */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <HealthCard
              icon={FiDatabase}
              label="Database"
              value={
                health.dbState === "connected" ? "Connected" : "Disconnected"
              }
              sub="MongoDB Atlas"
              ok={health.dbState === "connected"}
            />
            <HealthCard
              icon={FiClock}
              label="Server Uptime"
              value={formatUptime(health.uptime)}
              sub="Process runtime"
              ok
            />
            <HealthCard
              icon={FiCpu}
              label="Heap Memory"
              value={`${health.memoryMB} MB`}
              sub="V8 heap used"
              ok={health.memoryMB < 512}
            />
            <HealthCard
              icon={FiServer}
              label="Node.js"
              value={health.nodeVersion}
              sub="Runtime version"
              ok
            />
          </div>

          {/* ── Raw payload ────────────────────────────────────── */}
          <div className="card">
            <h2 className="mb-3 text-sm font-semibold text-gray-700">
              Raw Health Payload
            </h2>
            <pre className="overflow-x-auto rounded-lg bg-gray-900 px-5 py-4 text-[12px] leading-relaxed text-green-400">
              {JSON.stringify(health, null, 2)}
            </pre>
          </div>

          {/* Auto-refresh note */}
          <p className="text-center text-xs text-gray-400">
            Auto-refreshes every 30 seconds
          </p>
        </>
      ) : null}
    </div>
  );
}
