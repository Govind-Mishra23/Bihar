import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";

import useAuth from "@/hooks/useAuth";
import { infoApi } from "@/services/info.service";
import { extractError } from "@/utils/formatters";

import ReportForm from "@/components/reports/ReportForm";
import ReportList from "@/components/reports/ReportList";
import DashHeroCard from "@/components/dashboard/shared/DashHeroCard";
import DashStatCard from "@/components/dashboard/shared/DashStatCard";
import DashSectionHeader from "@/components/dashboard/shared/DashSectionHeader";
import DashCampTable from "@/components/dashboard/shared/DashCampTable";

import {
  HiOutlineExclamationCircle,
  HiOutlineLightningBolt,
  HiRefresh,
  HiPlus,
  HiX,
} from "react-icons/hi";

const SURGE_COLOR = {
  HIGH: "red",
  MEDIUM: "amber",
  LOW: "green",
  NONE: "brand",
};

/** Dashboard for VOLUNTEER role. */
export default function VolunteerDashboard() {
  const { user } = useAuth();

  const [areaActivity, setAreaActivity] = useState(null);
  const [activityLoading, setActivityLoading] = useState(!!user?.district);
  const [activityErr, setActivityErr] = useState("");

  const [camps, setCamps] = useState([]);
  const [campsLoading, setCampsLoading] = useState(true);
  const [campsErr, setCampsErr] = useState("");

  const [showReportForm, setShowReportForm] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const fetchAll = useCallback(async () => {
    setRefreshing(true);

    // Area activity (district-scoped)
    if (user?.district) {
      setActivityLoading(true);
      setActivityErr("");
      infoApi
        .getAreaActivity(user.district)
        .then((res) => setAreaActivity(res.data?.data ?? null))
        .catch((err) => setActivityErr(extractError(err)))
        .finally(() => setActivityLoading(false));
    }

    // Public camp list
    setCampsLoading(true);
    setCampsErr("");
    const params = {};
    if (user?.district) params.district = user.district;
    infoApi
      .getPublicCamps(params)
      .then((res) => setCamps(res.data?.data ?? []))
      .catch((err) => setCampsErr(extractError(err)))
      .finally(() => {
        setCampsLoading(false);
        setRefreshing(false);
      });
  }, [user?.district]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const surgeLevel = areaActivity?.surgeLevel ?? "NONE";
  const reportCount24h = areaActivity?.reportCount ?? 0;
  const openCamps = camps.filter((c) => c.status === "ACTIVE").length;
  const areaLabel = [user?.block, user?.district].filter(Boolean).join(", ");

  return (
    <div className="space-y-5">
      {/* Hero */}
      <DashHeroCard
        name={user?.name}
        roleLabel="Volunteer"
        area={areaLabel}
        subtitle="Help your community — file reports, manage check-ins at relief camps"
      />

      {/* Toolbar */}
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] text-gray-400">
          Volunteer Operations · {areaLabel || "Your Area"}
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

      {/* ── Stat cards ────────────────────────────────────────────────── */}
      {user?.district && (
        <div>
          <DashSectionHeader
            title="Area Activity — 24h"
            action={
              activityErr ? (
                <span className="flex items-center gap-1 text-[11px] text-red-500">
                  <HiOutlineExclamationCircle className="h-3.5 w-3.5" />
                  {activityErr}
                </span>
              ) : null
            }
          />
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <DashStatCard
              label="Reports (24h)"
              value={reportCount24h}
              color="brand"
              loading={activityLoading}
            />
            <DashStatCard
              label="Surge Level"
              value={activityLoading ? null : surgeLevel}
              color={SURGE_COLOR[surgeLevel] ?? "brand"}
              loading={activityLoading}
              sub={user.district}
            />
            <DashStatCard
              label="Open Camps"
              value={campsLoading ? null : openCamps}
              color="green"
              loading={campsLoading}
              sub="Available now"
            />
          </div>
        </div>
      )}

      {/* ── Report incident ────────────────────────────────────────────── */}
      <div className="rounded-2xl border border-brand-100 bg-brand-50 p-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-brand-900">
              Report an Incident
            </p>
            <p className="mt-0.5 text-[11px] text-brand-600">
              Spotted flooding, trapped people, or damage? File a report.
            </p>
          </div>
          <button
            onClick={() => setShowReportForm((v) => !v)}
            className="btn-primary inline-flex shrink-0 items-center gap-1 px-4 py-2 text-xs"
          >
            {showReportForm ? (
              <>
                <HiX className="h-3.5 w-3.5" /> Close
              </>
            ) : (
              <>
                <HiPlus className="h-3.5 w-3.5" /> New Report
              </>
            )}
          </button>
        </div>

        {showReportForm && (
          <div className="mt-4 border-t border-brand-100 pt-4">
            <ReportForm onSuccess={() => setShowReportForm(false)} />
          </div>
        )}
      </div>

      {/* ── Nearby relief camps ────────────────────────────────────────── */}
      <div>
        <DashSectionHeader
          title="Nearby Relief Camps"
          action={
            <Link
              to="/relief-camps"
              className="text-[11px] text-brand-600 hover:underline"
            >
              View all →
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

      {/* ── Live report feed ───────────────────────────────────────────── */}
      <div>
        <DashSectionHeader title="Incident Report Feed" />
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
            assignment. Contact your supervisor to update your profile.
          </div>
        )}
      </div>
    </div>
  );
}
