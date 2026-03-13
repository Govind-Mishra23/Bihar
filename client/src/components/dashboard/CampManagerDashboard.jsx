import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";

import useAuth from "@/hooks/useAuth";
import { reliefCampApi } from "@/services/reliefCamp.service";
import { extractError } from "@/utils/formatters";

import ReportList from "@/components/reports/ReportList";
import DashHeroCard from "@/components/dashboard/shared/DashHeroCard";
import DashStatCard from "@/components/dashboard/shared/DashStatCard";
import DashSectionHeader from "@/components/dashboard/shared/DashSectionHeader";
import DashCampTable from "@/components/dashboard/shared/DashCampTable";

import { HiRefresh, HiPlus } from "react-icons/hi";

/** Dashboard for CAMP_MANAGER role. */
export default function CampManagerDashboard() {
  const { user } = useAuth();

  const [camps, setCamps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchCamps = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = {};
      if (user?.district) params.district = user.district;
      if (user?.block) params.block = user.block;
      // listPublic — CAMP_MANAGER lacks FIELD_OFFICER+ RBAC needed by list()
      const res = await reliefCampApi.listPublic(params);
      setCamps(res.data?.data ?? []);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, [user?.district, user?.block]);

  useEffect(() => {
    fetchCamps();
  }, [fetchCamps]);

  const activeCamps = camps.filter((c) => c.status === "ACTIVE").length;
  const fullCamps = camps.filter((c) => c.status === "FULL").length;
  const totalOccupancy = camps.reduce(
    (s, c) => s + (c.currentOccupancy ?? 0),
    0,
  );
  const totalCapacity = camps.reduce((s, c) => s + (c.totalCapacity ?? 0), 0);
  const occupancyPct =
    totalCapacity > 0
      ? `${Math.round((totalOccupancy / totalCapacity) * 100)}%`
      : "—";

  const areaLabel = [user?.block, user?.district].filter(Boolean).join(", ");

  return (
    <div className="space-y-5">
      {/* Hero */}
      <DashHeroCard
        name={user?.name}
        roleLabel="Camp Manager"
        area={areaLabel}
        subtitle="Manage relief camps, track occupancy, log supply needs"
      />

      {/* Toolbar */}
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] text-gray-400">
          Camp Management · {areaLabel || "Your Area"}
        </p>
        <div className="flex items-center gap-2">
          <Link
            to="/relief-camps/new"
            className="btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
          >
            <HiPlus className="h-3.5 w-3.5" /> New Camp
          </Link>
          <button
            onClick={fetchCamps}
            disabled={loading}
            className="btn-ghost inline-flex items-center gap-1 px-3 py-1.5 text-xs"
          >
            <HiRefresh
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        </div>
      </div>

      {/* ── Stats ─────────────────────────────────────────────────────── */}
      <div>
        <DashSectionHeader title="Camp Overview" />
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <DashStatCard
            label="Total Camps"
            value={camps.length}
            color="brand"
            loading={loading}
          />
          <DashStatCard
            label="Active"
            value={activeCamps}
            color="green"
            loading={loading}
            sub="Open for intake"
          />
          <DashStatCard
            label="Full"
            value={fullCamps}
            color="red"
            loading={loading}
            sub="At capacity"
          />
          <DashStatCard
            label="Occupancy"
            value={occupancyPct}
            color="amber"
            loading={loading}
            sub={`${totalOccupancy} / ${totalCapacity}`}
          />
        </div>
      </div>

      {/* ── Camp list ─────────────────────────────────────────────────── */}
      <div>
        <DashSectionHeader
          title="My Camps"
          action={
            error ? (
              <span className="text-[11px] text-red-500">{error}</span>
            ) : (
              <Link
                to="/relief-camps"
                className="text-[11px] text-brand-600 hover:underline"
              >
                View all →
              </Link>
            )
          }
        />
        <div className="card mt-2 overflow-hidden">
          <DashCampTable camps={camps} loading={loading} error={error} />
        </div>
      </div>

      {/* ── Needs log shortcut ────────────────────────────────────────── */}
      <div className="rounded-2xl border border-amber-100 bg-amber-50 p-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-amber-900">
              Log Supply Needs
            </p>
            <p className="mt-0.5 text-[11px] text-amber-700">
              Running low on food, water, or medical supplies? Open a camp to
              log current needs.
            </p>
          </div>
          <Link
            to="/relief-camps"
            className="btn-ghost shrink-0 border border-amber-300 px-4 py-2 text-xs text-amber-800 hover:bg-amber-100"
          >
            Open Camps →
          </Link>
        </div>
      </div>

      {/* ── Report feed ───────────────────────────────────────────────── */}
      <div>
        <DashSectionHeader title="Incident Reports" />
        {user?.blockId ? (
          <div className="card mt-2 overflow-hidden">
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
              <p className="text-xs font-medium text-gray-700">
                Reports from your area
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
