/**
 * ResourceSuggestionPanel.jsx
 * Resource optimisation panel (Day 3).
 *
 * Prepopulates Bihar district data and calls POST /analytics/optimize.
 * Renders suggestions: from→to, resource type, quantity, priority badges.
 */
import { useState } from "react";
import analyticsApi from "@/services/analytics.service";

/* ── default scenario: 6 Bihar districts ───────────────────── */
const DEFAULT_DISTRICTS = [
  {
    districtId: "saharsa",
    name: "Saharsa",
    riskScore: 85,
    resources: { BOAT: 4, FOOD_PACK: 200, MEDICAL_KIT: 15 },
  },
  {
    districtId: "supaul",
    name: "Supaul",
    riskScore: 78,
    resources: { BOAT: 6, FOOD_PACK: 180, MEDICAL_KIT: 20 },
  },
  {
    districtId: "madhepura",
    name: "Madhepura",
    riskScore: 52,
    resources: { BOAT: 8, FOOD_PACK: 300, MEDICAL_KIT: 30 },
  },
  {
    districtId: "bhagalpur",
    name: "Bhagalpur",
    riskScore: 65,
    resources: { BOAT: 5, FOOD_PACK: 250, MEDICAL_KIT: 22 },
  },
  {
    districtId: "patna",
    name: "Patna",
    riskScore: 25,
    resources: { BOAT: 20, FOOD_PACK: 800, MEDICAL_KIT: 80 },
  },
  {
    districtId: "gaya",
    name: "Gaya",
    riskScore: 35,
    resources: { BOAT: 15, FOOD_PACK: 600, MEDICAL_KIT: 60 },
  },
];

const PRIORITY_STYLES = {
  CRITICAL: "bg-red-100    text-red-700    border border-red-200",
  HIGH: "bg-orange-100 text-orange-700 border border-orange-200",
  MODERATE: "bg-amber-100  text-amber-700  border border-amber-200",
  LOW: "bg-green-100  text-green-700  border border-green-200",
};

function RiskBar({ score }) {
  const color =
    score >= 75
      ? "bg-red-500"
      : score >= 50
        ? "bg-orange-400"
        : score >= 25
          ? "bg-amber-400"
          : "bg-green-400";
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 rounded-full bg-gray-200">
        <div
          className={`h-1.5 rounded-full ${color}`}
          style={{ width: `${score}%` }}
        />
      </div>
      <span className="text-xs font-semibold text-gray-600">{score}</span>
    </div>
  );
}

/* ── Component ──────────────────────────────────────────────── */
export default function ResourceSuggestionPanel() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const handleOptimize = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await analyticsApi.optimize({
        districts: DEFAULT_DISTRICTS,
      });
      setResult(data?.data ?? data);
    } catch (err) {
      setError(err?.response?.data?.message ?? "Optimisation request failed.");
    } finally {
      setLoading(false);
    }
  };

  const suggestions = result?.suggestions ?? [];
  const summary = result?.summary ?? null;

  return (
    <div className="space-y-6">
      {/* ── District scenario table ── */}
      <div className="card">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-gray-600 uppercase tracking-wide">
            Current Scenario
          </h3>
          <span className="text-xs text-gray-400">
            {DEFAULT_DISTRICTS.length} districts loaded
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-xs text-gray-400 uppercase tracking-wide">
                <th className="pb-2 text-left font-medium">District</th>
                <th className="pb-2 text-left font-medium">Risk Score</th>
                <th className="pb-2 text-right font-medium">Boats</th>
                <th className="pb-2 text-right font-medium">Food Packs</th>
                <th className="pb-2 text-right font-medium">Medical Kits</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {DEFAULT_DISTRICTS.map((d) => (
                <tr key={d.districtId} className="hover:bg-gray-50/60">
                  <td className="py-2 font-medium text-gray-800">{d.name}</td>
                  <td className="py-2">
                    <RiskBar score={d.riskScore} />
                  </td>
                  <td className="py-2 text-right text-gray-600">
                    {d.resources.BOAT}
                  </td>
                  <td className="py-2 text-right text-gray-600">
                    {d.resources.FOOD_PACK}
                  </td>
                  <td className="py-2 text-right text-gray-600">
                    {d.resources.MEDICAL_KIT}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Run button ── */}
      <div>
        <button
          onClick={handleOptimize}
          disabled={loading}
          className="btn-primary"
        >
          {loading ? "Optimising…" : "Run Resource Optimisation"}
        </button>
        {loading && (
          <p className="mt-2 text-xs text-gray-400">
            Analysing district risk gaps…
          </p>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* ── Summary ── */}
      {summary && (
        <div className="grid grid-cols-3 gap-4">
          {[
            {
              label: "Total Suggestions",
              value: summary.totalSuggestions ?? suggestions.length,
            },
            {
              label: "Critical Moves",
              value:
                summary.criticalMoves ??
                suggestions.filter((s) => s.priority === "CRITICAL").length,
            },
            {
              label: "Districts Affected",
              value:
                summary.districtsAffected ??
                new Set(
                  suggestions.flatMap((s) => [s.fromDistrict, s.toDistrict]),
                ).size,
            },
          ].map(({ label, value }) => (
            <div key={label} className="card text-center">
              <p className="text-2xl font-bold text-brand-600">{value}</p>
              <p className="text-xs text-gray-400 mt-0.5">{label}</p>
            </div>
          ))}
        </div>
      )}

      {/* ── Suggestions list ── */}
      {suggestions.length > 0 && (
        <div className="card space-y-3">
          <h3 className="text-sm font-semibold text-gray-600 uppercase tracking-wide mb-2">
            Movement Suggestions
          </h3>
          {suggestions.map((s, i) => (
            <div
              key={i}
              className="rounded-lg border border-gray-100 bg-gray-50 p-4 space-y-2"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-gray-800">
                    {s.resourceType ?? s.resource}
                  </span>
                  <span className="text-gray-400">×</span>
                  <span className="font-semibold text-gray-800">
                    {s.quantity}
                  </span>
                  <span className="text-gray-400 text-sm">from</span>
                  <span className="font-medium text-gray-700">
                    {s.fromDistrict ?? s.from}
                  </span>
                  <span className="text-gray-400 text-sm">→</span>
                  <span className="font-medium text-brand-600">
                    {s.toDistrict ?? s.to}
                  </span>
                </div>
                <span
                  className={`shrink-0 ml-2 rounded-full px-2.5 py-0.5 text-xs font-semibold ${PRIORITY_STYLES[s.priority] ?? PRIORITY_STYLES.MODERATE}`}
                >
                  {s.priority ?? "MODERATE"}
                </span>
              </div>
              {s.explanation && (
                <p className="text-xs text-gray-500 leading-relaxed">
                  {s.explanation}
                </p>
              )}
              {(s.riskDelta !== undefined || s.expectedImpact) && (
                <p className="text-xs text-green-600 font-medium">
                  Expected impact:{" "}
                  {s.expectedImpact ?? `risk reduction of ${s.riskDelta} pts`}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {result && suggestions.length === 0 && (
        <div className="card text-center py-8 text-gray-400 text-sm">
          No reallocation needed — resources are optimally distributed.
        </div>
      )}
    </div>
  );
}
