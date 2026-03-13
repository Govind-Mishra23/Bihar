import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";

import useAuth from "@/hooks/useAuth";
import { reliefCampApi } from "@/services/reliefCamp.service";
import { resourceApi } from "@/services/resource.service";
import { riskScoreApi } from "@/services/riskScore.service";
import { extractError } from "@/utils/formatters";

import ReportList from "@/components/reports/ReportList";
import RiskCard from "@/components/dashboard/RiskCard";
import DashHeroCard from "@/components/dashboard/shared/DashHeroCard";
import DashStatCard from "@/components/dashboard/shared/DashStatCard";
import DashSectionHeader from "@/components/dashboard/shared/DashSectionHeader";
import DashCampTable from "@/components/dashboard/shared/DashCampTable";
import DashResourceTable from "@/components/dashboard/shared/DashResourceTable";

import { HiRefresh } from "react-icons/hi";

/** Dashboard for FIELD_OFFICER role. */
export default function FieldOfficerDashboard() {
  const { user } = useAuth();

  const [camps, setCamps] = useState([]);
  const [campsLoading, setCampsLoading] = useState(true);
  const [campsErr, setCampsErr] = useState("");

  const [resources, setResources] = useState([]);
  const [resourcesLoading, setResourcesLoading] = useState(true);
  const [resourcesErr, setResourcesErr] = useState("");

  const [riskData, setRiskData] = useState(null);
  const [riskLoading, setRiskLoading] = useState(!!user?.block);

  const [refreshing, setRefreshing] = useState(false);

  const fetchAll = useCallback(async () => {
    setRefreshing(true);

    // Camps
    setCampsLoading(true);
    setCampsErr("");
    const campParams = {};
    if (user?.district) campParams.district = user.district;
    if (user?.block) campParams.block = user.block;
    reliefCampApi
      .list(campParams)
      .then((res) => setCamps(res.data?.data ?? []))
      .catch((err) => setCampsErr(extractError(err)))
      .finally(() => setCampsLoading(false));

    // Resources
    setResourcesLoading(true);
    setResourcesErr("");
    const resParams = { limit: 20 };
    if (user?.district) resParams.district = user.district;
    if (user?.block) resParams.block = user.block;
    resourceApi
      .list(resParams)
      .then((res) => setResources(res.data?.data ?? []))
      .catch((err) => setResourcesErr(extractError(err)))
      .finally(() => {
        setResourcesLoading(false);
        setRefreshing(false);
      });

    // Block-level risk score
    if (user?.block) {
      setRiskLoading(true);
      riskScoreApi
        .getForBlock(user.block)
        .then((res) => setRiskData(res.data?.data ?? null))
        .catch(() => setRiskData(null))
        .finally(() => setRiskLoading(false));
    }
  }, [user?.district, user?.block]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const activeCamps = camps.filter((c) => c.status === "ACTIVE").length;
  const criticalResources = resources.filter(
    (r) => r.alertLevel === "CRITICAL",
  ).length;
  const warningResources = resources.filter(
    (r) => r.alertLevel === "WARNING",
  ).length;

  const areaLabel = [user?.block, user?.district].filter(Boolean).join(", ");

  return (
    <div className="space-y-5">
      {/* Hero */}
      <DashHeroCard
        name={user?.name}
        roleLabel="Field Officer"
        area={areaLabel}
        subtitle="Field operations — camps, resources, and live incident reports"
      />

      {/* Toolbar */}
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] text-gray-400">
          Field Operations · {areaLabel || "Your Area"}
        </p>
        <button
          onClick={fetchAll}
          disabled={refreshing}
          className="btn-ghost inline-flex items-center gap-1 px-3 py-1.5 text-xs"
        >
          <HiRefresh
            className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
          />
          Refresh
        </button>
      </div>

      {/* ── Stats ─────────────────────────────────────────────────────── */}
      <div>
        <DashSectionHeader title="Field Summary" />
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <DashStatCard
            label="Total Camps"
            value={camps.length}
            color="brand"
            loading={campsLoading}
          />
          <DashStatCard
            label="Active Camps"
            value={activeCamps}
            color="green"
            loading={campsLoading}
            sub="Open for intake"
          />
          <DashStatCard
            label="Critical Resources"
            value={criticalResources}
            color="red"
            loading={resourcesLoading}
            sub="Immediate need"
          />
          <DashStatCard
            label="Warning Resources"
            value={warningResources}
            color="amber"
            loading={resourcesLoading}
            sub="Monitor closely"
          />
        </div>
      </div>

      {/* ── Risk score (block level) ───────────────────────────────────── */}
      {user?.block && (
        <div>
          <DashSectionHeader title="Block Risk Assessment" />
          <div className="mt-2">
            <RiskCard data={riskData} loading={riskLoading} />
          </div>
        </div>
      )}

      {/* ── Camps ─────────────────────────────────────────────────────── */}
      <div>
        <DashSectionHeader
          title="Relief Camps"
          action={
            <Link
              to="/relief-camps"
              className="text-[11px] text-brand-600 hover:underline"
            >
              Manage →
            </Link>
          }
        />
        <div className="card mt-2 overflow-hidden">
          <DashCampTable
            camps={camps}
            loading={campsLoading}
            error={campsErr}
          />
        </div>
      </div>

      {/* ── Resources ─────────────────────────────────────────────────── */}
      <div>
        <DashSectionHeader
          title="Resources"
          action={
            campsErr ? (
              <span className="text-[11px] text-red-500">{resourcesErr}</span>
            ) : (
              <Link
                to="/resources"
                className="text-[11px] text-brand-600 hover:underline"
              >
                View all →
              </Link>
            )
          }
        />
        <div className="card mt-2 overflow-hidden">
          <DashResourceTable
            resources={resources}
            loading={resourcesLoading}
            error={resourcesErr}
          />
        </div>
      </div>

      {/* ── Report feed ───────────────────────────────────────────────── */}
      <div>
        <DashSectionHeader title="Incident Report Feed" />
        {user?.blockId ? (
          <div className="card mt-2 overflow-hidden">
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
              <p className="text-xs font-medium text-gray-700">
                Incoming reports — scoped to your jurisdiction
              </p>
              <span className="inline-flex items-center gap-1 text-[11px] text-gray-400">
                <span className="live-pulse status-dot bg-green-500" />
                Live
              </span>
            </div>
            <ReportList district={user?.district} />
          </div>
        ) : (
          <div className="mt-2 rounded-2xl border border-amber-100 bg-amber-50 px-4 py-3 text-xs text-amber-800">
            Report feed is unavailable — your account is missing a block
            assignment. Contact your District Officer to update your profile.
          </div>
        )}
      </div>
    </div>
  );
}
