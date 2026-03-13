import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";

import useAuth from "@/hooks/useAuth";
import { reliefCampApi } from "@/services/reliefCamp.service";
import { resourceApi } from "@/services/resource.service";
import { reportApi } from "@/services/report.service";
import { riskScoreApi } from "@/services/riskScore.service";
import { extractError } from "@/utils/formatters";

import Spinner from "@/components/ui/Spinner";
import ReportList from "@/components/reports/ReportList";
import RiskCard from "@/components/dashboard/RiskCard";
import DashHeroCard from "@/components/dashboard/shared/DashHeroCard";
import DashStatCard from "@/components/dashboard/shared/DashStatCard";
import DashSectionHeader from "@/components/dashboard/shared/DashSectionHeader";
import DashCampTable from "@/components/dashboard/shared/DashCampTable";
import DashResourceTable from "@/components/dashboard/shared/DashResourceTable";

import {
  HiRefresh,
  HiPlus,
  HiOutlineClipboardCheck,
  HiOutlineCheck,
  HiOutlineX,
  HiOutlineBan,
} from "react-icons/hi";

const STATUS_BADGE = {
  PENDING: "bg-amber-50 text-amber-700 ring-amber-200",
  VERIFIED: "bg-blue-50 text-blue-700 ring-blue-200",
  ACTIONED: "bg-green-50 text-green-700 ring-green-200",
  REJECTED: "bg-gray-100 text-gray-500 ring-gray-200",
  CRITICAL: "bg-red-50 text-red-700 ring-red-200",
};

const SEVERITY_BADGE = {
  CRITICAL: "bg-red-50 text-red-700 ring-red-200",
  HIGH: "bg-orange-50 text-orange-700 ring-orange-200",
  MEDIUM: "bg-amber-50 text-amber-700 ring-amber-200",
  LOW: "bg-green-50 text-green-700 ring-green-200",
};

/** Inline status-action panel shown on each pending report row. */
function ReportActionRow({ report, onUpdated }) {
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const update = async (status) => {
    setLoading(true);
    setErr("");
    try {
      await reportApi.updateStatus(report._id, { status });
      onUpdated();
    } catch (e) {
      setErr(extractError(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex items-start justify-between gap-3 px-4 py-3 transition hover:bg-gray-50/60">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`rounded-full px-2 py-0.5 text-[9px] font-bold ring-1 ${
              STATUS_BADGE[report.status] ?? STATUS_BADGE.PENDING
            }`}
          >
            {report.status}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-[9px] font-bold ring-1 ${
              SEVERITY_BADGE[report.severity] ?? SEVERITY_BADGE.MEDIUM
            }`}
          >
            {report.severity}
          </span>
        </div>
        <p className="mt-1 truncate text-xs font-semibold text-gray-800">
          {report.disasterType} — {report.district ?? "Unknown location"}
        </p>
        <p className="mt-0.5 line-clamp-1 text-[11px] text-gray-400">
          {report.rawText ?? "No description"}
        </p>
        {err && <p className="mt-1 text-[11px] text-red-500">{err}</p>}
      </div>

      {report.status === "PENDING" && (
        <div className="flex shrink-0 items-center gap-1">
          {loading ? (
            <Spinner size="sm" />
          ) : (
            <>
              <button
                onClick={() => update("VERIFIED")}
                title="Verify"
                className="rounded-lg bg-blue-50 p-1.5 text-blue-700 transition hover:bg-blue-100"
              >
                <HiOutlineCheck className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => update("ACTIONED")}
                title="Mark actioned"
                className="rounded-lg bg-green-50 p-1.5 text-green-700 transition hover:bg-green-100"
              >
                <HiOutlineClipboardCheck className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => update("REJECTED")}
                title="Reject"
                className="rounded-lg bg-gray-100 p-1.5 text-gray-500 transition hover:bg-gray-200"
              >
                <HiOutlineBan className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Dashboard for BLOCK_OFFICER role. */
export default function BlockOfficerDashboard() {
  const { user } = useAuth();

  const [camps, setCamps] = useState([]);
  const [campsLoading, setCampsLoading] = useState(true);
  const [campsErr, setCampsErr] = useState("");

  const [resources, setResources] = useState([]);
  const [resourcesLoading, setResourcesLoading] = useState(true);
  const [resourcesErr, setResourcesErr] = useState("");

  const [pendingReports, setPendingReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(true);
  const [reportsErr, setReportsErr] = useState("");

  const [riskData, setRiskData] = useState(null);
  const [riskLoading, setRiskLoading] = useState(!!user?.block);

  const [refreshing, setRefreshing] = useState(false);

  const fetchPendingReports = useCallback(async () => {
    // GET /reports requires blockId on the account (BLOCK scope)
    if (!user?.blockId) {
      setReportsLoading(false);
      return;
    }
    setReportsLoading(true);
    setReportsErr("");
    try {
      const params = { status: "PENDING", limit: 10 };
      if (user?.district) params.district = user.district;
      const res = await reportApi.list(params);
      setPendingReports(res.data?.data ?? []);
    } catch (err) {
      setReportsErr(extractError(err));
    } finally {
      setReportsLoading(false);
    }
  }, [user?.district, user?.blockId]);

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

    // Block risk score
    if (user?.block) {
      setRiskLoading(true);
      riskScoreApi
        .getForBlock(user.block)
        .then((res) => setRiskData(res.data?.data ?? null))
        .catch(() => setRiskData(null))
        .finally(() => setRiskLoading(false));
    }

    fetchPendingReports();
  }, [user?.district, user?.block, fetchPendingReports]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const activeCamps = camps.filter((c) => c.status === "ACTIVE").length;
  const criticalResources = resources.filter(
    (r) => r.alertLevel === "CRITICAL",
  ).length;
  const areaLabel = [user?.block, user?.district].filter(Boolean).join(", ");

  return (
    <div className="space-y-5">
      {/* Hero */}
      <DashHeroCard
        name={user?.name}
        roleLabel="Block Officer"
        area={areaLabel}
        subtitle="Block-level operations — verify reports, manage resources & camps"
      />

      {/* Toolbar */}
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] text-gray-400">
          Block Officer Dashboard · {areaLabel || "Your Area"}
        </p>
        <div className="flex items-center gap-2">
          <Link
            to="/resources/create"
            className="btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
          >
            <HiPlus className="h-3.5 w-3.5" /> Add Resource
          </Link>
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
      </div>

      {/* ── Stats ─────────────────────────────────────────────────────── */}
      <div>
        <DashSectionHeader title="Block Summary" />
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <DashStatCard
            label="Active Camps"
            value={activeCamps}
            color="green"
            loading={campsLoading}
            sub="Open for intake"
          />
          <DashStatCard
            label="Total Resources"
            value={resources.length}
            color="brand"
            loading={resourcesLoading}
          />
          <DashStatCard
            label="Critical Resources"
            value={criticalResources}
            color="red"
            loading={resourcesLoading}
            sub="Immediate action"
          />
          <DashStatCard
            label="Pending Reports"
            value={reportsLoading ? null : pendingReports.length}
            color="amber"
            loading={reportsLoading}
            sub="Awaiting review"
          />
        </div>
      </div>

      {/* ── Risk card ─────────────────────────────────────────────────── */}
      {user?.block && (
        <div>
          <DashSectionHeader title="Block Risk Assessment" />
          <div className="mt-2">
            <RiskCard data={riskData} loading={riskLoading} />
          </div>
        </div>
      )}

      {/* ── Pending reports — action panel ────────────────────────────── */}
      <div>
        <DashSectionHeader
          title="Pending Reports — Action Required"
          action={
            <Link
              to="/reports"
              className="text-[11px] text-brand-600 hover:underline"
            >
              All reports →
            </Link>
          }
        />
        {!user?.blockId ? (
          <div className="mt-2 rounded-2xl border border-amber-100 bg-amber-50 px-4 py-3 text-xs text-amber-800">
            Report actions unavailable — your account is missing a block
            assignment. Contact your District Officer to update your profile.
          </div>
        ) : (
          <div className="card mt-2 overflow-hidden">
            {reportsLoading ? (
              <div className="flex items-center justify-center p-8">
                <Spinner size="md" />
              </div>
            ) : reportsErr ? (
              <p className="p-4 text-xs text-red-500">{reportsErr}</p>
            ) : pendingReports.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 p-8 text-center">
                <HiOutlineCheck className="h-6 w-6 text-green-400" />
                <p className="text-xs text-gray-400">
                  No pending reports — all clear!
                </p>
              </div>
            ) : (
              <div className="divide-y divide-gray-50">
                {pendingReports.map((r) => (
                  <ReportActionRow
                    key={r._id}
                    report={r}
                    onUpdated={fetchPendingReports}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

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
            <Link
              to="/resources"
              className="text-[11px] text-brand-600 hover:underline"
            >
              View all →
            </Link>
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

      {/* ── Full live report feed ─────────────────────────────────────── */}
      <div>
        <DashSectionHeader title="Live Report Feed" />
        {user?.blockId ? (
          <div className="card mt-2 overflow-hidden">
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
              <p className="text-xs font-medium text-gray-700">
                All reports in your jurisdiction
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
