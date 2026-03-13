import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";

import useAuth from "@/hooks/useAuth";
import { dashboardApi } from "@/services/dashboard.service";
import { riskScoreApi } from "@/services/riskScore.service";
import { extractError } from "@/utils/formatters";

import Spinner from "@/components/ui/Spinner";
import RiskCard from "@/components/dashboard/RiskCard";
import AISummaryPanel from "@/components/dashboard/AISummaryPanel";
import CampOverview from "@/components/dashboard/CampOverview";
import ResourceOverview from "@/components/dashboard/ResourceOverview";
import ReportList from "@/components/reports/ReportList";
import DashHeroCard from "@/components/dashboard/shared/DashHeroCard";
import DashStatCard from "@/components/dashboard/shared/DashStatCard";
import DashSectionHeader from "@/components/dashboard/shared/DashSectionHeader";

import { HiRefresh, HiOutlineClock } from "react-icons/hi";

function RefreshedPill({ ts }) {
  if (!ts) return null;
  const hhmm = new Date(ts).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-gray-400">
      <HiOutlineClock className="h-3 w-3" />
      Refreshed {hhmm}
    </span>
  );
}

/** Dashboard for DISTRICT_OFFICER role. */
export default function DistrictOfficerDashboard() {
  const { user } = useAuth();

  const [dash, setDash] = useState(null);
  const [riskData, setRiskData] = useState(null);
  const [dashLoad, setDashLoad] = useState(true);
  const [riskLoad, setRiskLoad] = useState(true);
  const [dashErr, setDashErr] = useState("");
  const [riskErr, setRiskErr] = useState("");

  const fetchAll = useCallback(async () => {
    setDashLoad(true);
    setRiskLoad(true);
    setDashErr("");
    setRiskErr("");

    dashboardApi
      .getDistrict()
      .then((res) => setDash(res.data?.data ?? null))
      .catch((err) => setDashErr(extractError(err)))
      .finally(() => setDashLoad(false));

    if (user?.district) {
      riskScoreApi
        .getForDistrict(user.district)
        .then((res) => setRiskData(res.data?.data ?? null))
        .catch((err) => setRiskErr(extractError(err)))
        .finally(() => setRiskLoad(false));
    } else {
      setRiskLoad(false);
    }
  }, [user?.district]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const reports = dash?.reports ?? null;
  const camps = dash?.camps ?? null;
  const resAlerts = dash?.resourceAlerts ?? null;
  const boats = dash?.boats ?? null;

  const total = reports?.total ?? 0;
  const pending = reports?.byStatus?.["PENDING"] ?? 0;
  const critical = reports?.bySeverity?.["CRITICAL"] ?? 0;
  const actioned = reports?.byStatus?.["ACTIONED"] ?? 0;

  return (
    <div className="space-y-5">
      {/* Hero */}
      <DashHeroCard
        name={user?.name}
        roleLabel="District Officer"
        area={user?.district}
        subtitle="District control room — full operations overview"
      />

      {/* Toolbar */}
      <div className="flex items-start justify-between gap-4">
        <p className="text-[11px] text-gray-400">
          {user?.district
            ? `${user.district} District Control Room`
            : "District Operations Centre"}
        </p>
        <div className="flex shrink-0 items-center gap-3">
          <RefreshedPill ts={dash?.generatedAt} />
          <button
            onClick={fetchAll}
            disabled={dashLoad}
            className="btn-ghost inline-flex items-center gap-1 px-3 py-1.5 text-xs"
          >
            <HiRefresh
              className={`h-3.5 w-3.5 ${dashLoad ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        </div>
      </div>

      {dashErr && (
        <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          Dashboard error: {dashErr}
        </div>
      )}

      {/* ── Stats ─────────────────────────────────────────────────────── */}
      <div>
        <DashSectionHeader title="Active Reports" />
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <DashStatCard
            label="Total Active"
            value={total}
            color="brand"
            loading={dashLoad}
          />
          <DashStatCard
            label="Pending"
            value={pending}
            color="amber"
            loading={dashLoad}
            sub="Awaiting verification"
          />
          <DashStatCard
            label="Critical"
            value={critical}
            color="red"
            loading={dashLoad}
            sub="Highest severity"
          />
          <DashStatCard
            label="Actioned"
            value={actioned}
            color="green"
            loading={dashLoad}
            sub="Response underway"
          />
        </div>
      </div>

      {/* ── Risk + AI summary ─────────────────────────────────────────── */}
      <div>
        <DashSectionHeader
          title="Risk Assessment"
          action={
            riskErr ? (
              <span className="text-[11px] text-red-500">{riskErr}</span>
            ) : null
          }
        />
        <div className="mt-2 grid grid-cols-1 gap-3 lg:grid-cols-3">
          <RiskCard data={riskData} loading={riskLoad} />
          <AISummaryPanel
            reports={reports}
            loading={dashLoad}
            district={user?.district}
            className="lg:col-span-2"
          />
        </div>
      </div>

      {/* ── Field operations ─────────────────────────────────────────── */}
      <div>
        <DashSectionHeader
          title="Field Operations"
          action={
            <Link
              to="/risk-scores"
              className="text-[11px] text-brand-600 hover:underline"
            >
              Risk scores →
            </Link>
          }
        />
        <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">
          <CampOverview camps={camps} loading={dashLoad} />
          <ResourceOverview
            resourceAlerts={resAlerts}
            boats={boats}
            loading={dashLoad}
          />
        </div>
      </div>

      {/* ── Live report feed ─────────────────────────────────────────── */}
      <div>
        <DashSectionHeader title="Live Report Feed" />
        <div className="card mt-2 overflow-hidden">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
            <p className="text-xs font-medium text-gray-700">
              Incoming incident reports
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] text-gray-400">
              <span className="live-pulse status-dot bg-green-500" />
              Real-time
            </span>
          </div>
          <ReportList district={user?.district} />
        </div>
      </div>
    </div>
  );
}
