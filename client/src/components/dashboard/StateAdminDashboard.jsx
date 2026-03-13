import { useState, useEffect, useCallback, useRef } from "react";
import { Link } from "react-router-dom";

import useAuth from "@/hooks/useAuth";
import { dashboardApi } from "@/services/dashboard.service";
import { riskScoreApi } from "@/services/riskScore.service";
import { adminApi } from "@/services/admin.service";
import { analyticsApi } from "@/services/analytics.service";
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

import {
  HiRefresh,
  HiSearch,
  HiOutlineClock,
  HiOutlineUsers,
  HiOutlineChartBar,
  HiX,
} from "react-icons/hi";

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

/**
 * StateAdminDashboard — system-wide view for STATE_ADMIN.
 * Features:
 *  - District selector to drill into any district's data
 *  - System-wide stats from adminApi
 *  - Governance analytics KPIs
 *  - Full district dashboard (same as DistrictOfficerDashboard) for the selected district
 */
export default function StateAdminDashboard() {
  const { user } = useAuth();

  // District selector state
  const [districtInput, setDistrictInput] = useState("");
  const [selectedDistrict, setSelectedDistrict] = useState("");
  const inputRef = useRef(null);

  // District dashboard data
  const [dash, setDash] = useState(null);
  const [dashLoad, setDashLoad] = useState(true);
  const [dashErr, setDashErr] = useState("");

  // Risk score for selected district
  const [riskData, setRiskData] = useState(null);
  const [riskLoad, setRiskLoad] = useState(false);
  const [riskErr, setRiskErr] = useState("");

  // System-wide user counts
  const [userMeta, setUserMeta] = useState(null);
  const [userMetaLoading, setUserMetaLoading] = useState(true);

  // Governance KPIs
  const [govKpis, setGovKpis] = useState(null);
  const [govLoading, setGovLoading] = useState(true);
  const [govErr, setGovErr] = useState("");

  const fetchDashboard = useCallback(async (district) => {
    setDashLoad(true);
    setDashErr("");
    setRiskErr("");
    try {
      const res = await dashboardApi.getDistrict(district || undefined);
      setDash(res.data?.data ?? null);
    } catch (err) {
      setDashErr(extractError(err));
    } finally {
      setDashLoad(false);
    }

    if (district) {
      setRiskLoad(true);
      riskScoreApi
        .getForDistrict(district)
        .then((res) => setRiskData(res.data?.data ?? null))
        .catch((err) => setRiskErr(extractError(err)))
        .finally(() => setRiskLoad(false));
    } else {
      setRiskData(null);
    }
  }, []);

  const fetchSystemStats = useCallback(async () => {
    setUserMetaLoading(true);
    try {
      const res = await adminApi.listUsers({ limit: 1 });
      setUserMeta(res.data?.meta ?? null);
    } catch {
      setUserMeta(null);
    } finally {
      setUserMetaLoading(false);
    }

    setGovLoading(true);
    setGovErr("");
    analyticsApi
      .governance({ groupBy: "district" })
      .then((res) => setGovKpis(res.data?.data ?? null))
      .catch((err) => setGovErr(extractError(err)))
      .finally(() => setGovLoading(false));
  }, []);

  useEffect(() => {
    fetchDashboard("");
    fetchSystemStats();
  }, [fetchDashboard, fetchSystemStats]);

  const handleDistrictSearch = (e) => {
    e.preventDefault();
    const d = districtInput.trim();
    setSelectedDistrict(d);
    fetchDashboard(d);
  };

  const clearDistrict = () => {
    setDistrictInput("");
    setSelectedDistrict("");
    fetchDashboard("");
  };

  const reports = dash?.reports ?? null;
  const camps = dash?.camps ?? null;
  const resAlerts = dash?.resourceAlerts ?? null;
  const boats = dash?.boats ?? null;

  const total = reports?.total ?? 0;
  const pending = reports?.byStatus?.["PENDING"] ?? 0;
  const critical = reports?.bySeverity?.["CRITICAL"] ?? 0;
  const actioned = reports?.byStatus?.["ACTIONED"] ?? 0;

  const totalUsers = userMeta?.total ?? null;

  return (
    <div className="space-y-5">
      {/* Hero */}
      <DashHeroCard
        name={user?.name}
        roleLabel="State Administrator"
        area="Bihar State Emergency Operations"
        subtitle="Full system access — all districts, all data"
      />

      {/* ── District selector ─────────────────────────────────────────── */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-gray-400">
          District Filter
        </p>
        <form
          onSubmit={handleDistrictSearch}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1">
            <HiSearch className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <input
              ref={inputRef}
              value={districtInput}
              onChange={(e) => setDistrictInput(e.target.value)}
              placeholder="Type a district name (e.g. Supaul, Patna…)"
              className="w-full rounded-xl border border-gray-200 bg-gray-50 py-2 pl-8 pr-3 text-xs text-gray-800 placeholder-gray-400 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>
          <button type="submit" className="btn-primary px-4 py-2 text-xs">
            Load
          </button>
          {selectedDistrict && (
            <button
              type="button"
              onClick={clearDistrict}
              className="btn-ghost inline-flex items-center gap-1 px-3 py-2 text-xs"
            >
              <HiX className="h-3 w-3" /> Clear
            </button>
          )}
        </form>
        {selectedDistrict && (
          <p className="mt-1.5 text-[10px] text-brand-600">
            Viewing: <strong>{selectedDistrict}</strong>
          </p>
        )}
        {!selectedDistrict && (
          <p className="mt-1.5 text-[10px] text-gray-400">
            Showing state-level aggregate data
          </p>
        )}
      </div>

      {/* ── System-wide KPIs ─────────────────────────────────────────── */}
      <div>
        <DashSectionHeader
          title="System Overview"
          action={
            <div className="flex items-center gap-2">
              <Link
                to="/admin/users"
                className="text-[11px] text-brand-600 hover:underline"
              >
                Manage users →
              </Link>
            </div>
          }
        />
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <DashStatCard
            label="Registered Users"
            value={totalUsers}
            color="brand"
            loading={userMetaLoading}
            sub="All roles"
          />
          <DashStatCard
            label="Active Reports"
            value={total}
            color={critical > 0 ? "red" : "brand"}
            loading={dashLoad}
            sub={selectedDistrict || "State-wide"}
          />
          <DashStatCard
            label="Pending"
            value={pending}
            color="amber"
            loading={dashLoad}
            sub="Awaiting action"
          />
          <DashStatCard
            label="Critical"
            value={critical}
            color="red"
            loading={dashLoad}
            sub="Highest priority"
          />
        </div>
      </div>

      {/* ── Governance KPIs ──────────────────────────────────────────── */}
      {(govLoading || govKpis) && (
        <div>
          <DashSectionHeader
            title="Governance Analytics"
            action={
              govErr ? (
                <span className="text-[11px] text-red-500">{govErr}</span>
              ) : (
                <Link
                  to="/analytics"
                  className="text-[11px] text-brand-600 hover:underline"
                >
                  Full analytics →
                </Link>
              )
            }
          />
          <div className="card mt-2 p-4">
            {govLoading ? (
              <div className="flex items-center justify-center py-6">
                <Spinner size="md" />
              </div>
            ) : govKpis ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {govKpis.avgResponseTimeHours != null && (
                  <div className="rounded-xl bg-gray-50 p-3">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
                      Avg Response Time
                    </p>
                    <p className="mt-1 text-2xl font-black text-gray-800">
                      {govKpis.avgResponseTimeHours.toFixed(1)}h
                    </p>
                  </div>
                )}
                {govKpis.verificationRate != null && (
                  <div className="rounded-xl bg-gray-50 p-3">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
                      Verification Rate
                    </p>
                    <p className="mt-1 text-2xl font-black text-gray-800">
                      {(govKpis.verificationRate * 100).toFixed(1)}%
                    </p>
                  </div>
                )}
                {govKpis.totalReports != null && (
                  <div className="rounded-xl bg-gray-50 p-3">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
                      Total Reports
                    </p>
                    <p className="mt-1 text-2xl font-black text-gray-800">
                      {govKpis.totalReports}
                    </p>
                  </div>
                )}
                {govKpis.resolvedReports != null && (
                  <div className="rounded-xl bg-gray-50 p-3">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
                      Resolved
                    </p>
                    <p className="mt-1 text-2xl font-black text-gray-800">
                      {govKpis.resolvedReports}
                    </p>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {dashErr && (
        <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          Dashboard error: {dashErr}
        </div>
      )}

      {/* ── Refresh toolbar ───────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3">
        <RefreshedPill ts={dash?.generatedAt} />
        <button
          onClick={() => {
            fetchDashboard(selectedDistrict);
            fetchSystemStats();
          }}
          disabled={dashLoad}
          className="btn-ghost inline-flex items-center gap-1 px-3 py-1.5 text-xs"
        >
          <HiRefresh
            className={`h-3.5 w-3.5 ${dashLoad ? "animate-spin" : ""}`}
          />
          Refresh
        </button>
      </div>

      {/* ── Risk + AI summary ─────────────────────────────────────────── */}
      {selectedDistrict && (
        <div>
          <DashSectionHeader
            title={`Risk Assessment — ${selectedDistrict}`}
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
              district={selectedDistrict}
              className="lg:col-span-2"
            />
          </div>
        </div>
      )}

      {!selectedDistrict && (
        <div>
          <DashSectionHeader title="State-Level AI Situation Report" />
          <div className="mt-2">
            <AISummaryPanel
              reports={reports}
              loading={dashLoad}
              district={null}
            />
          </div>
        </div>
      )}

      {/* ── Field operations (camps + resources) ─────────────────────── */}
      <div>
        <DashSectionHeader title="Field Operations" />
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
              {selectedDistrict
                ? `Reports — ${selectedDistrict}`
                : "All reports — state-wide"}
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] text-gray-400">
              <span className="live-pulse status-dot bg-green-500" />
              Real-time
            </span>
          </div>
          <ReportList district={selectedDistrict || undefined} />
        </div>
      </div>

      {/* ── Admin shortcuts ───────────────────────────────────────────── */}
      <div>
        <DashSectionHeader title="Administration" />
        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Link
            to="/admin/users"
            className="card flex items-center gap-3 p-4 transition hover:bg-gray-50"
          >
            <HiOutlineUsers className="h-6 w-6 text-brand-500 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-gray-800">
                User Management
              </p>
              <p className="text-[11px] text-gray-400">Manage roles & access</p>
            </div>
          </Link>
          <Link
            to="/admin/audit-logs"
            className="card flex items-center gap-3 p-4 transition hover:bg-gray-50"
          >
            <HiOutlineClock className="h-6 w-6 text-amber-500 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-gray-800">Audit Logs</p>
              <p className="text-[11px] text-gray-400">Review system actions</p>
            </div>
          </Link>
          <Link
            to="/analytics"
            className="card flex items-center gap-3 p-4 transition hover:bg-gray-50"
          >
            <HiOutlineChartBar className="h-6 w-6 text-violet-500 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-gray-800">Analytics</p>
              <p className="text-[11px] text-gray-400">
                Governance KPIs & simulations
              </p>
            </div>
          </Link>
        </div>
      </div>
    </div>
  );
}
