import { useState, useEffect, useCallback } from "react";
import useAuth from "@/hooks/useAuth";
import { riskScoreApi } from "@/services/riskScore.service";
import Spinner from "@/components/ui/Spinner";
import { extractError, formatDate, relativeTime } from "@/utils/formatters";
import { ROLES, hasMinimumRole } from "@/utils/constants";

/* ─── visual config ─────────────────────────────────────────────────────── */

const LEVEL_CONFIG = {
  VERY_LOW: {
    label: "Very Low",
    bg: "bg-green-50",
    border: "border-green-200",
    badge: "bg-green-100  text-green-700",
    bar: "bg-green-500",
    dot: "bg-green-500",
  },
  LOW: {
    label: "Low",
    bg: "bg-green-50",
    border: "border-green-200",
    badge: "bg-green-100  text-green-700",
    bar: "bg-green-400",
    dot: "bg-green-400",
  },
  MODERATE: {
    label: "Moderate",
    bg: "bg-amber-50",
    border: "border-amber-200",
    badge: "bg-amber-100  text-amber-700",
    bar: "bg-amber-500",
    dot: "bg-amber-500",
  },
  HIGH: {
    label: "High",
    bg: "bg-orange-50",
    border: "border-orange-200",
    badge: "bg-orange-100 text-orange-700",
    bar: "bg-orange-500",
    dot: "bg-orange-500",
  },
  CRITICAL: {
    label: "Critical",
    bg: "bg-red-50",
    border: "border-red-200",
    badge: "bg-red-100    text-red-700",
    bar: "bg-red-500",
    dot: "bg-red-500",
  },
};

const TREND_CONFIG = {
  IMPROVING: { label: "Improving", icon: "↓", cls: "text-green-600" },
  DETERIORATING: { label: "Worsening", icon: "↑", cls: "text-red-600" },
  STABLE: { label: "Stable", icon: "→", cls: "text-gray-500" },
};

/** Score components: field key → { label, weight% } */
const SCORE_COMPONENTS = [
  { key: "disasterFrequency", label: "Disaster Frequency", weight: 30 },
  { key: "casualtyRate", label: "Casualty Rate", weight: 25 },
  { key: "resourceShortage", label: "Resource Shortage", weight: 20 },
  { key: "campCapacityStrain", label: "Camp Capacity Strain", weight: 15 },
  { key: "responseLatency", label: "Response Latency", weight: 10 },
];

/* ── helpers ─────────────────────────────────────────────────────────────── */

function levelCfg(level) {
  return LEVEL_CONFIG[level] ?? LEVEL_CONFIG.MODERATE;
}

function LevelBadge({ level }) {
  const c = levelCfg(level);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${c.badge}`}
    >
      <span className={`status-dot ${c.dot}`} />
      {c.label}
    </span>
  );
}

function TrendChip({ direction, delta }) {
  const t = TREND_CONFIG[direction];
  if (!t) return null;
  return (
    <span className={`text-xs font-medium ${t.cls}`}>
      {t.icon} {t.label}
      {delta != null && (
        <span className="ml-1 text-[10px] opacity-70">
          ({delta > 0 ? "+" : ""}
          {delta.toFixed(1)} pts)
        </span>
      )}
    </span>
  );
}

/* ── composite score ring ────────────────────────────────────────────────── */
function ScoreRing({ score, level }) {
  const c = levelCfg(level);
  const pct = Math.min(100, Math.max(0, score ?? 0));
  const r = 36;
  const circ = 2 * Math.PI * r;
  const dash = (pct / 100) * circ;

  return (
    <div className="relative flex h-24 w-24 items-center justify-center">
      <svg className="-rotate-90" width="96" height="96" viewBox="0 0 96 96">
        <circle
          cx="48"
          cy="48"
          r={r}
          fill="none"
          stroke="#e5e7eb"
          strokeWidth="8"
        />
        <circle
          cx="48"
          cy="48"
          r={r}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          stroke={
            level === "CRITICAL"
              ? "#ef4444"
              : level === "HIGH"
                ? "#f97316"
                : level === "MODERATE"
                  ? "#f59e0b"
                  : "#22c55e"
          }
          strokeDasharray={`${dash} ${circ - dash}`}
          className="transition-all duration-700"
        />
      </svg>
      <div className="absolute flex flex-col items-center leading-none">
        <span
          className={`text-2xl font-black tabular-nums ${c.badge.split(" ")[1]}`}
        >
          {pct.toFixed(1)}
        </span>
        <span className="text-[9px] text-gray-400">/ 100</span>
      </div>
    </div>
  );
}

/* ── component score bar row ─────────────────────────────────────────────── */
function ComponentBar({ label, weight, value, barCls }) {
  const pct = Math.min(100, Math.max(0, value ?? 0));
  return (
    <div className="flex items-center gap-3">
      <div className="w-36 shrink-0">
        <span className="text-[11px] text-gray-600">{label}</span>
        <span className="ml-1 text-[9px] text-gray-400">({weight}%)</span>
      </div>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
        <div
          className={`h-full rounded-full transition-all duration-500 ${barCls}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="w-8 shrink-0 text-right font-mono text-[11px] text-gray-700">
        {pct.toFixed(0)}
      </span>
    </div>
  );
}

/* ── full score detail card ──────────────────────────────────────────────── */
function ScoreDetailCard({ data, title }) {
  if (!data) return null;
  const c = levelCfg(data.riskLevel);

  return (
    <div className={`card overflow-hidden border ${c.border}`}>
      <div className={`flex items-center justify-between px-4 py-3 ${c.bg}`}>
        <span className="text-xs font-semibold text-gray-700">{title}</span>
        <LevelBadge level={data.riskLevel} />
      </div>

      <div className="p-4 space-y-4">
        {/* top row: ring + trend + meta */}
        <div className="flex items-center gap-6">
          <ScoreRing score={data.compositeScore} level={data.riskLevel} />
          <div className="space-y-1.5">
            {data.trendDirection && (
              <TrendChip
                direction={data.trendDirection}
                delta={data.deltaScore}
              />
            )}
            {data.previousScore != null && (
              <p className="text-[11px] text-gray-500">
                Previous:{" "}
                <span className="font-mono font-medium">
                  {data.previousScore.toFixed(1)}
                </span>
              </p>
            )}
            <p className="text-[10px] text-gray-400">
              {data.calculatedAt
                ? `Computed ${relativeTime(data.calculatedAt)}`
                : "—"}
            </p>
            {data.triggeredBy && (
              <span className="inline-block rounded bg-gray-100 px-1.5 py-0.5 text-[9px] text-gray-500 uppercase tracking-wide">
                {data.triggeredBy}
              </span>
            )}
          </div>
        </div>

        {/* component breakdown */}
        {data.scores && (
          <div className="space-y-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">
              Component Breakdown
            </p>
            {SCORE_COMPONENTS.map(({ key, label, weight }) => (
              <ComponentBar
                key={key}
                label={label}
                weight={weight}
                value={data.scores[key]}
                barCls={c.bar}
              />
            ))}
          </div>
        )}

        {/* raw inputs */}
        {data.inputs && (
          <details className="group">
            <summary className="cursor-pointer text-[11px] font-medium text-brand-600 hover:text-brand-700">
              Raw inputs ▸
            </summary>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
              {Object.entries(data.inputs).map(([k, v]) => (
                <div
                  key={k}
                  className="flex justify-between border-b border-gray-50 py-1"
                >
                  <dt className="text-[10px] text-gray-400 capitalize">
                    {k.replace(/([A-Z])/g, " $1").trim()}
                  </dt>
                  <dd className="font-mono text-[10px] text-gray-700">
                    {typeof v === "number" ? v.toFixed(2) : String(v ?? "—")}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        )}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   Section 1 — Top Risk Areas Leaderboard (DISTRICT_OFFICER+)
   ═══════════════════════════════════════════════════════════════════════════ */

function TopRiskLeaderboard() {
  const [areas, setAreas] = useState([]);
  const [limit, setLimit] = useState(10);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const fetch = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await riskScoreApi.getTopAreas(limit);
      setAreas(res.data?.data ?? res.data ?? []);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, [limit]);

  useEffect(() => {
    fetch();
  }, [fetch]);

  return (
    <section className="card overflow-hidden">
      {/* header */}
      <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-800">
            Top Risk Areas
          </h2>
          <p className="text-[11px] text-gray-400">
            Block-level, sorted by composite score
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs shadow-sm focus:outline-none"
          >
            {[5, 10, 20].map((n) => (
              <option key={n} value={n}>
                Top {n}
              </option>
            ))}
          </select>
          <button
            onClick={fetch}
            disabled={loading}
            className="btn btn-primary px-3 py-1 text-xs"
          >
            {loading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>

      {error && <p className="px-4 py-3 text-xs text-red-600">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-12">
          <Spinner size="md" />
        </div>
      ) : areas.length === 0 ? (
        <p className="px-4 py-8 text-center text-xs italic text-gray-400">
          No risk scores computed yet.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-100 text-xs">
            <thead className="bg-gray-50">
              <tr>
                {[
                  "#",
                  "Block / Scope",
                  "Composite Score",
                  "Risk Level",
                  "Trend",
                  "Disaster Freq",
                  "Casualty Rate",
                  "Resource Short.",
                  "Camp Strain",
                  "Latency",
                  "Computed",
                ].map((h) => (
                  <th
                    key={h}
                    className="whitespace-nowrap px-3 py-2 text-left text-[10px] font-medium uppercase tracking-wide text-gray-500"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {areas.map((area, i) => {
                const c = levelCfg(area.riskLevel);
                const t = TREND_CONFIG[area.trendDirection];
                return (
                  <tr key={area._id ?? i} className="hover:bg-gray-50">
                    <td className="px-3 py-2 font-bold text-gray-400">
                      {i + 1}
                    </td>
                    <td className="px-3 py-2 font-medium text-gray-800 font-mono text-[10px]">
                      {typeof area.scopeId === "object"
                        ? (area.scopeId?.name ??
                          String(area.scopeId?._id ?? area.scopeId))
                        : area.scopeId}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-gray-100">
                          <div
                            className={`h-full rounded-full ${c.bar}`}
                            style={{
                              width: `${Math.min(100, area.compositeScore ?? 0)}%`,
                            }}
                          />
                        </div>
                        <span
                          className={`font-mono font-bold ${c.badge.split(" ")[1]}`}
                        >
                          {(area.compositeScore ?? 0).toFixed(1)}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <LevelBadge level={area.riskLevel} />
                    </td>
                    <td
                      className={`px-3 py-2 font-medium ${t?.cls ?? "text-gray-400"}`}
                    >
                      {t ? `${t.icon} ${t.label}` : "—"}
                    </td>
                    {[
                      "disasterFrequency",
                      "casualtyRate",
                      "resourceShortage",
                      "campCapacityStrain",
                      "responseLatency",
                    ].map((k) => (
                      <td
                        key={k}
                        className="px-3 py-2 font-mono text-gray-600 text-center"
                      >
                        {area.scores?.[k] != null
                          ? area.scores[k].toFixed(0)
                          : "—"}
                      </td>
                    ))}
                    <td className="whitespace-nowrap px-3 py-2 text-[10px] text-gray-400">
                      {area.calculatedAt
                        ? relativeTime(area.calculatedAt)
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   Section 2 — Block Score Lookup (BLOCK_OFFICER+)
   ═══════════════════════════════════════════════════════════════════════════ */

function BlockScoreLookup({ defaultBlockId }) {
  const [blockId, setBlockId] = useState(defaultBlockId ?? "");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Auto-fetch if a default blockId is supplied
  useEffect(() => {
    if (defaultBlockId) fetchScore(defaultBlockId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchScore = async (id) => {
    if (!id?.trim()) return;
    if (!/^[a-f0-9]{24}$/i.test(id.trim())) {
      setError("Enter a valid 24-character hex block ID.");
      return;
    }
    setError("");
    setLoading(true);
    setResult(null);
    try {
      const res = await riskScoreApi.getForBlock(id.trim());
      setResult(res.data?.data ?? res.data);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="card p-4">
        <h2 className="mb-3 text-sm font-semibold text-gray-800">
          Block Risk Score
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchScore(blockId);
          }}
          className="flex gap-2"
        >
          <input
            value={blockId}
            onChange={(e) => {
              setBlockId(e.target.value);
              if (error) setError("");
            }}
            placeholder="24-character hex Block ID"
            className="input flex-1 text-xs font-mono"
            spellCheck={false}
          />
          <button
            type="submit"
            disabled={loading || !blockId.trim()}
            className="btn btn-primary px-4 py-1.5 text-xs"
          >
            {loading ? "Loading…" : "Fetch"}
          </button>
        </form>
        {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
      </div>

      {loading && (
        <div className="flex justify-center py-10">
          <Spinner size="md" />
        </div>
      )}

      {result && (
        <ScoreDetailCard
          data={result}
          title={`Block Score — ${String(
            typeof result.scopeId === "object"
              ? (result.scopeId?._id ?? result.scopeId)
              : result.scopeId,
          )
            .slice(-6)
            .toUpperCase()}`}
        />
      )}
    </section>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   Section 3 — Manual Recompute (STATE_ADMIN)
   ═══════════════════════════════════════════════════════════════════════════ */

function ManualRecompute() {
  const [blockId, setBlockId] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    const id = blockId.trim();
    if (!/^[a-f0-9]{24}$/i.test(id)) {
      setError("Enter a valid 24-character hex block ID.");
      return;
    }
    setError("");
    setSuccess("");
    setResult(null);
    setLoading(true);
    try {
      const res = await riskScoreApi.triggerCompute(id);
      const data = res.data?.data ?? res.data;
      setResult(data);
      setSuccess(
        `Recomputed successfully — new score: ${(data?.compositeScore ?? 0).toFixed(1)} (${data?.riskLevel ?? "—"})`,
      );
      setBlockId("");
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="card overflow-hidden border border-amber-200">
        <div className="flex items-center gap-2 bg-amber-50 px-4 py-3">
          <svg
            className="h-4 w-4 text-amber-600"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
            />
          </svg>
          <h2 className="text-sm font-semibold text-gray-800">
            Manual Recompute
          </h2>
          <span className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700 uppercase">
            STATE_ADMIN only
          </span>
        </div>
        <div className="p-4">
          <p className="mb-3 text-xs text-gray-500">
            Triggers an immediate risk score recomputation for a block, outside
            the regular 30-minute cron cycle.
          </p>
          <form onSubmit={handleSubmit} className="flex gap-2">
            <input
              value={blockId}
              onChange={(e) => {
                setBlockId(e.target.value);
                if (error) setError("");
              }}
              placeholder="24-character hex Block ID"
              className="input flex-1 text-xs font-mono"
              spellCheck={false}
            />
            <button
              type="submit"
              disabled={loading || !blockId.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {loading && (
                <Spinner
                  size="sm"
                  className="border-white border-t-transparent"
                />
              )}
              {loading ? "Computing…" : "Trigger Recompute"}
            </button>
          </form>
          {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
          {success && <p className="mt-2 text-xs text-green-600">{success}</p>}
        </div>
      </div>

      {result && (
        <ScoreDetailCard data={result} title="Recomputed Block Score" />
      )}
    </section>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   Main Page
   ═══════════════════════════════════════════════════════════════════════════ */

export default function RiskScorePage() {
  const { user } = useAuth();
  const role = user?.role;

  const canViewLeaderboard = hasMinimumRole(role, ROLES.DISTRICT_OFFICER);
  const canViewBlock = hasMinimumRole(role, ROLES.BLOCK_OFFICER);
  const canRecompute = role === ROLES.STATE_ADMIN;

  return (
    <div className="page-container space-y-8">
      {/* page header */}
      <div>
        <h1 className="text-lg font-bold text-gray-900">Risk Scores</h1>
        <p className="text-xs text-gray-500">
          Composite risk analysis across blocks and districts in Bihar
        </p>
      </div>

      {/* algorithm legend */}
      <div className="card p-4">
        <p className="mb-3 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
          Score Algorithm — weighted inputs (0–100 each)
        </p>
        <div className="flex flex-wrap gap-3">
          {SCORE_COMPONENTS.map(({ key, label, weight }) => (
            <div key={key} className="flex items-center gap-1.5 text-xs">
              <span className="h-2 w-2 rounded-full bg-brand-400" />
              <span className="text-gray-600">{label}</span>
              <span className="text-gray-400">×{weight}%</span>
            </div>
          ))}
        </div>
      </div>

      {/* Section 1: Top leaderboard */}
      {canViewLeaderboard && <TopRiskLeaderboard />}

      {/* Section 2: Block lookup */}
      {canViewBlock && (
        <BlockScoreLookup defaultBlockId={user?.blockId ?? ""} />
      )}

      {/* Section 3: Recompute */}
      {canRecompute && <ManualRecompute />}

      {/* Role gate message */}
      {!canViewBlock && !canViewLeaderboard && (
        <div className="card p-8 text-center text-sm text-gray-400">
          You do not have permission to view risk score data.
        </div>
      )}
    </div>
  );
}
