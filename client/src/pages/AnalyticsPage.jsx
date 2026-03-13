/**
 * AnalyticsPage.jsx
 * Day 3: Tabbed analytics hub — Simulation / Resources / Governance / Map
 *
 * Accessible to DISTRICT_OFFICER and above.
 */
import { useState } from "react";
import SimulationPanel from "@/components/simulation/SimulationPanel";
import ResourceSuggestionPanel from "@/components/optimization/ResourceSuggestionPanel";
import MetricsDashboard from "@/components/governance/MetricsDashboard";
import ReportMap from "@/components/map/ReportMap";
import useAuth from "@/hooks/useAuth";

/* ── Tab definitions ─────────────────────────────────────── */
const TABS = [
  {
    id: "simulation",
    label: "Simulation",
    icon: (
      <svg
        className="h-4 w-4"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M13 10V3L4 14h7v7l9-11h-7z"
        />
      </svg>
    ),
    description: "Adjust risk factors and see real-time score recalculation",
  },
  {
    id: "resources",
    label: "Resources",
    icon: (
      <svg
        className="h-4 w-4"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M20 7l-8-4-8 4m16 0v10l-8 4m0-10L4 7m8 10V17"
        />
      </svg>
    ),
    description: "AI-driven resource reallocation suggestions across districts",
  },
  {
    id: "governance",
    label: "Governance",
    icon: (
      <svg
        className="h-4 w-4"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 
             0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 
             0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
        />
      </svg>
    ),
    description: "Response-time KPIs, verification delays, escalation metrics",
  },
  {
    id: "map",
    label: "Map",
    icon: (
      <svg
        className="h-4 w-4"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
        />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
        />
      </svg>
    ),
    description: "Live GeoJSON markers colour-coded by severity",
  },
];

/* ── Component ───────────────────────────────────────────── */
export default function AnalyticsPage() {
  const [activeTab, setActiveTab] = useState("simulation");
  const { user } = useAuth();

  const currentTab = TABS.find((t) => t.id === activeTab);

  return (
    <div className="space-y-6">
      {/* ── Page header ── */}
      <div>
        <h1 className="text-xl font-bold text-gray-900">Analytics</h1>
        <p className="mt-0.5 text-sm text-gray-500">
          {currentTab?.description}
        </p>
      </div>

      {/* ── Tab bar ── */}
      <div className="flex gap-1 rounded-xl border border-gray-200 bg-white p-1 shadow-sm w-fit">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={[
              "flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors",
              activeTab === tab.id
                ? "bg-brand-600 text-white shadow-sm"
                : "text-gray-600 hover:bg-gray-100",
            ].join(" ")}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── Tab content ── */}
      <div>
        {activeTab === "simulation" && <SimulationPanel />}
        {activeTab === "resources" && <ResourceSuggestionPanel />}
        {activeTab === "governance" && <MetricsDashboard />}
        {activeTab === "map" && <ReportMap district={user?.district} />}
      </div>
    </div>
  );
}
