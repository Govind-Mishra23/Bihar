/**
 * SimulationPanel.jsx
 * Disaster-impact simulation tool (Day 3).
 *
 * - 4 range sliders (client-side risk formula recalculates on every change)
 * - "Run Full Simulation" button → POST /analytics/simulate for explanation
 * - Shows: baseline vs simulated score, delta, alert level, factor bars
 *
 * Formula: score = 0.40×rainfall + 0.30×reportSurge + 0.20×resourceShortage + 0.10×historicalFlood
 * Threshold: 0-25=LOW, 25-50=MODERATE, 50-75=HIGH, 75-100=CRITICAL
 */
import { useState, useCallback } from "react";
import analyticsApi from "@/services/analytics.service";

/* ── helpers ────────────────────────────────────────────────── */
const WEIGHTS = {
  rainfallIndex: 0.4,
  citizenReportSurge: 0.3,
  resourceShortageLevel: 0.2,
  historicalFloodFactor: 0.1,
};

const FACTORS = [
  { key: "rainfallIndex", label: "Rainfall Index", weight: "40%" },
  { key: "citizenReportSurge", label: "Citizen Report Surge", weight: "30%" },
  {
    key: "resourceShortageLevel",
    label: "Resource Shortage Level",
    weight: "20%",
  },
  {
    key: "historicalFloodFactor",
    label: "Historical Flood Factor",
    weight: "10%",
  },
];

const DEFAULTS = {
  rainfallIndex: 55,
  citizenReportSurge: 40,
  resourceShortageLevel: 30,
  historicalFloodFactor: 60,
};

function calcScore(inputs) {
  return Object.entries(WEIGHTS).reduce(
    (sum, [k, w]) => sum + w * (inputs[k] ?? 0),
    0,
  );
}

function alertLabel(score) {
  if (score >= 75)
    return { level: "CRITICAL", cls: "bg-red-600    text-white" };
  if (score >= 50) return { level: "HIGH", cls: "bg-orange-500 text-white" };
  if (score >= 25)
    return { level: "MODERATE", cls: "bg-amber-400  text-gray-900" };
  return { level: "LOW", cls: "bg-green-500  text-white" };
}

function ScoreBar({ value, color = "bg-brand-600" }) {
  return (
    <div className="h-2 w-full rounded-full bg-gray-200">
      <div
        className={`h-2 rounded-full transition-all duration-300 ${color}`}
        style={{ width: `${Math.min(100, value)}%` }}
      />
    </div>
  );
}

function DeltaPill({ delta }) {
  if (Math.abs(delta) < 0.1)
    return <span className="text-xs text-gray-400">no change</span>;
  const up = delta > 0;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${up ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"}`}
    >
      {up ? "▲" : "▼"} {Math.abs(delta).toFixed(1)} pts
    </span>
  );
}

/* ── component ──────────────────────────────────────────────── */
export default function SimulationPanel() {
  const [baseline] = useState(DEFAULTS);
  const [inputs, setInputs] = useState(DEFAULTS);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const baselineScore = calcScore(baseline);
  const liveScore = calcScore(inputs);
  const delta = liveScore - baselineScore;
  const alert = alertLabel(liveScore);

  const handleSlider = useCallback((key, val) => {
    setInputs((prev) => ({ ...prev, [key]: Number(val) }));
    setResult(null); // clear server result when user tweaks sliders
  }, []);

  const handleReset = () => {
    setInputs(DEFAULTS);
    setResult(null);
    setError(null);
  };

  const handleSimulate = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await analyticsApi.simulate({
        baseInputs: baseline,
        changes: inputs,
      });
      setResult(data?.data ?? data);
    } catch (err) {
      setError(err?.response?.data?.message ?? "Simulation request failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ── Score header ── */}
      <div className="grid grid-cols-3 gap-4">
        <div className="card text-center">
          <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">
            Baseline Score
          </p>
          <p className="text-3xl font-bold text-gray-700">
            {baselineScore.toFixed(1)}
          </p>
          <span
            className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${alertLabel(baselineScore).cls}`}
          >
            {alertLabel(baselineScore).level}
          </span>
        </div>
        <div className="card text-center border-2 border-brand-600">
          <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">
            Live Score
          </p>
          <p className="text-4xl font-bold text-brand-600">
            {liveScore.toFixed(1)}
          </p>
          <span
            className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${alert.cls}`}
          >
            {alert.level}
          </span>
        </div>
        <div className="card text-center">
          <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">
            Delta
          </p>
          <div className="flex items-center justify-center h-12">
            <DeltaPill delta={delta} />
          </div>
        </div>
      </div>

      {/* ── Sliders ── */}
      <div className="card space-y-5">
        <h3 className="text-sm font-semibold text-gray-600 uppercase tracking-wide">
          Adjust Risk Factors
        </h3>
        {FACTORS.map(({ key, label, weight }) => (
          <div key={key}>
            <div className="flex items-center justify-between mb-1">
              <label className="text-sm font-medium text-gray-700">
                {label}
              </label>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400">({weight})</span>
                <span className="w-8 text-right text-sm font-semibold text-brand-600">
                  {inputs[key]}
                </span>
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={inputs[key]}
              onChange={(e) => handleSlider(key, e.target.value)}
              className="w-full h-2 rounded-lg appearance-none cursor-pointer accent-brand-600"
            />
            <div className="mt-1.5">
              <ScoreBar
                value={inputs[key]}
                color={
                  inputs[key] >= 75
                    ? "bg-red-500"
                    : inputs[key] >= 50
                      ? "bg-orange-400"
                      : inputs[key] >= 25
                        ? "bg-amber-400"
                        : "bg-green-400"
                }
              />
            </div>
          </div>
        ))}
      </div>

      {/* ── Factor contribution breakdown ── */}
      <div className="card">
        <h3 className="text-sm font-semibold text-gray-600 uppercase tracking-wide mb-4">
          Score Contribution
        </h3>
        <div className="space-y-3">
          {FACTORS.map(({ key, label, weight }) => {
            const contribution = WEIGHTS[key] * inputs[key];
            return (
              <div key={key}>
                <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
                  <span>
                    {label} <span className="text-gray-400">({weight})</span>
                  </span>
                  <span className="font-semibold text-gray-700">
                    {contribution.toFixed(2)} pts
                  </span>
                </div>
                <ScoreBar
                  value={(contribution / liveScore) * 100}
                  color="bg-brand-600"
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Action row ── */}
      <div className="flex items-center gap-3">
        <button
          onClick={handleSimulate}
          disabled={loading}
          className="btn-primary"
        >
          {loading ? "Running…" : "Run Full Simulation"}
        </button>
        <button onClick={handleReset} className="btn-ghost text-sm">
          Reset to Baseline
        </button>
      </div>

      {/* ── Server result ── */}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {result && (
        <div className="card space-y-3">
          <h3 className="text-sm font-semibold text-gray-700">
            Simulation Result
          </h3>
          {result.explanation && (
            <p className="text-sm text-gray-600 leading-relaxed">
              {result.explanation}
            </p>
          )}
          {result.simulatedScore !== undefined && (
            <div className="flex items-center gap-3">
              <span className="text-sm text-gray-500">
                Server computed score:
              </span>
              <span className="text-xl font-bold text-brand-600">
                {Number(result.simulatedScore).toFixed(1)}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${alertLabel(result.simulatedScore).cls}`}
              >
                {alertLabel(result.simulatedScore).level}
              </span>
            </div>
          )}
          {result.analysis && (
            <pre className="rounded bg-gray-50 p-3 text-xs text-gray-600 overflow-x-auto whitespace-pre-wrap">
              {typeof result.analysis === "string"
                ? result.analysis
                : JSON.stringify(result.analysis, null, 2)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
