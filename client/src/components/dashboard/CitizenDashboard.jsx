import {
  useState,
  useEffect,
  useCallback,
  useRef,
  lazy,
  Suspense,
} from "react";
import useAuth from "@/hooks/useAuth";
import { reportApi } from "@/services/report.service";
import { infoApi, notificationApi } from "@/services/info.service";
import { extractError } from "@/utils/formatters";
import ReportForm from "@/components/reports/ReportForm";
import Spinner from "@/components/ui/Spinner";
import {
  HiX,
  HiCheck,
  HiExclamation,
  HiDocumentText,
  HiRefresh,
  HiPhone,
  HiLocationMarker,
  HiMap,
  HiExternalLink,
} from "react-icons/hi";

const CampsMap = lazy(() => import("@/components/map/CampsMap"));

/* ═══════════════════════════════════════════════════════════════════════
   PURE UI HELPERS
   ═══════════════════════════════════════════════════════════════════════ */

const STATUS_STYLES = {
  PENDING: "bg-amber-100 text-amber-700 ring-amber-200",
  VERIFIED: "bg-blue-100  text-blue-700  ring-blue-200",
  ACTIONED: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  REJECTED: "bg-red-100   text-red-700   ring-red-200",
  DUPLICATE: "bg-gray-100  text-gray-600  ring-gray-200",
  CLOSED: "bg-gray-100  text-gray-500  ring-gray-200",
};

function StatusBadge({ status }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-wide ring-1 ${STATUS_STYLES[status] ?? STATUS_STYLES.PENDING}`}
    >
      {status}
    </span>
  );
}

const STEPS = ["PENDING", "VERIFIED", "ACTIONED"];
function StatusTimeline({ status }) {
  const currentIndex = STEPS.indexOf(status);
  const isTerminal = ["REJECTED", "DUPLICATE", "CLOSED"].includes(status);
  return (
    <div className="mt-2 flex items-center gap-1.5">
      {isTerminal ? (
        <StatusBadge status={status} />
      ) : (
        STEPS.map((step, i) => (
          <div key={step} className="flex items-center gap-1.5">
            <div
              className={`flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-bold shadow-sm ${
                i < currentIndex
                  ? "bg-emerald-500 text-white"
                  : i === currentIndex
                    ? "bg-brand-600 text-white ring-2 ring-brand-200"
                    : "bg-gray-100 text-gray-400 ring-1 ring-gray-200"
              }`}
            >
              {i < currentIndex ? <HiCheck className="h-2.5 w-2.5" /> : i + 1}
            </div>
            <span
              className={`text-[10px] font-medium ${
                i === currentIndex
                  ? "text-brand-700"
                  : i < currentIndex
                    ? "text-emerald-600"
                    : "text-gray-400"
              }`}
            >
              {step.charAt(0) + step.slice(1).toLowerCase()}
            </span>
            {i < STEPS.length - 1 && (
              <div
                className={`h-px w-5 ${i < currentIndex ? "bg-emerald-400" : "bg-gray-200"}`}
              />
            )}
          </div>
        ))
      )}
    </div>
  );
}

/* ── Disaster tab config ─────────────────────────────────────────────── */
const DISASTER_TABS = [
  {
    type: "FLOOD",
    icon: "🌊",
    label: "Flood",
    color: "bg-sky-50",
    accent: "border-sky-400",
    textAccent: "text-sky-700",
  },
  {
    type: "FIRE",
    icon: "🔥",
    label: "Fire",
    color: "bg-orange-50",
    accent: "border-orange-400",
    textAccent: "text-orange-700",
  },
  {
    type: "EARTHQUAKE",
    icon: "🏚️",
    label: "Earthquake",
    color: "bg-yellow-50",
    accent: "border-yellow-400",
    textAccent: "text-yellow-700",
  },
  {
    type: "CYCLONE",
    icon: "🌀",
    label: "Cyclone",
    color: "bg-violet-50",
    accent: "border-violet-400",
    textAccent: "text-violet-700",
  },
  {
    type: "EPIDEMIC",
    icon: "🦠",
    label: "Epidemic",
    color: "bg-rose-50",
    accent: "border-rose-400",
    textAccent: "text-rose-700",
  },
];

const PRIORITY_STYLES = {
  IMMEDIATE: "bg-red-100 text-red-700 font-bold",
  IMPORTANT: "bg-amber-100 text-amber-700 font-semibold",
  GENERAL: "bg-gray-100 text-gray-600",
};

/* ── Surge / notification visual config ─────────────────────────────── */
const SURGE_CONFIG = {
  NONE: {
    bg: "from-emerald-50 to-green-50",
    border: "border-emerald-200",
    dot: "bg-emerald-400",
    text: "text-emerald-800",
    sub: "text-emerald-600",
    label: "Normal Activity",
  },
  LOW: {
    bg: "from-sky-50 to-blue-50",
    border: "border-sky-200",
    dot: "bg-sky-400",
    text: "text-sky-800",
    sub: "text-sky-600",
    label: "Slightly Elevated",
  },
  MODERATE: {
    bg: "from-amber-50 to-yellow-50",
    border: "border-amber-200",
    dot: "bg-amber-400",
    text: "text-amber-800",
    sub: "text-amber-600",
    label: "Moderate Activity",
  },
  HIGH: {
    bg: "from-orange-50 to-red-50",
    border: "border-orange-300",
    dot: "bg-orange-500",
    text: "text-orange-800",
    sub: "text-orange-700",
    label: "High Activity",
  },
  CRITICAL: {
    bg: "from-red-50 to-rose-50",
    border: "border-red-300",
    dot: "bg-red-500",
    text: "text-red-800",
    sub: "text-red-700",
    label: "Critical Surge",
  },
};

const NOTIF_PRIORITY_CONFIG = {
  URGENT: {
    bar: "bg-red-500",
    badge: "bg-red-100 text-red-700 ring-red-200",
    icon: "🚨",
    bg: "bg-red-50    border-red-200",
  },
  HIGH: {
    bar: "bg-orange-400",
    badge: "bg-orange-100 text-orange-700 ring-orange-200",
    icon: "⚠️",
    bg: "bg-orange-50 border-orange-200",
  },
  NORMAL: {
    bar: "bg-blue-400",
    badge: "bg-blue-100 text-blue-700 ring-blue-200",
    icon: "ℹ️",
    bg: "bg-blue-50   border-blue-200",
  },
  LOW: {
    bar: "bg-gray-300",
    badge: "bg-gray-100 text-gray-600 ring-gray-200",
    icon: "📌",
    bg: "bg-gray-50   border-gray-200",
  },
};

/* ── Section label ───────────────────────────────────────────────────── */
function SectionLabel({ children, action }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-gray-400">
        {children}
      </h2>
      {action}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════
   CitizenDashboard
   ═══════════════════════════════════════════════════════════════════════ */
export default function CitizenDashboard() {
  const { user } = useAuth();

  /* ── Report form & list ──────────────────────────────────────────── */
  const [showForm, setShowForm] = useState(false);
  const [lastReportType, setLastReportType] = useState(null); // contextual guidance
  const [reports, setReports] = useState([]);
  const [loadingReports, setLoadingReports] = useState(true);
  const [reportsErr, setReportsErr] = useState("");

  /* ── Notifications ───────────────────────────────────────────────── */
  const [notifications, setNotifications] = useState([]);
  const [dismissedIds, setDismissedIds] = useState(() => {
    try {
      return new Set(
        JSON.parse(sessionStorage.getItem("dismissed_notifs") ?? "[]"),
      );
    } catch {
      return new Set();
    }
  });

  /* ── Area activity (surge) ───────────────────────────────────────── */
  const [areaActivity, setAreaActivity] = useState(null);

  /* ── Safety guidance ─────────────────────────────────────────────── */
  const [activeTip, setActiveTip] = useState(0);
  const [guidance, setGuidance] = useState(null);
  const [loadingGuidance, setLoadingGuidance] = useState(false);
  const [guidanceErr, setGuidanceErr] = useState("");
  const fetchedTabsRef = useRef({});

  /* ── Emergency contacts ──────────────────────────────────────────── */
  const [contacts, setContacts] = useState([]);
  const [loadingContacts, setLoadingContacts] = useState(true);
  const [contactsErr, setContactsErr] = useState("");

  /* ── Relief camps ────────────────────────────────────────────────── */
  const [camps, setCamps] = useState([]);
  const [loadingCamps, setLoadingCamps] = useState(true);
  const [campsErr, setCampsErr] = useState("");
  const [userCoords, setUserCoords] = useState(null); // { lat, lng }
  const [locLoading, setLocLoading] = useState(false);
  const [showMap, setShowMap] = useState(false);

  /* ── Fetchers ────────────────────────────────────────────────────── */
  const fetchMyReports = useCallback(async () => {
    setLoadingReports(true);
    setReportsErr("");
    try {
      const res = await reportApi.list({ limit: 5, sort: "-createdAt" });
      setReports(res.data?.data?.reports ?? res.data?.data ?? []);
    } catch (err) {
      setReportsErr(extractError(err));
    } finally {
      setLoadingReports(false);
    }
  }, []);

  const fetchGuidance = useCallback(async (tabIndex) => {
    const disasterType = DISASTER_TABS[tabIndex].type;
    if (fetchedTabsRef.current[disasterType]) {
      setGuidance(fetchedTabsRef.current[disasterType]);
      return;
    }
    setLoadingGuidance(true);
    setGuidanceErr("");
    try {
      const res = await infoApi.getSafetyGuidance(disasterType, "MEDIUM");
      const data = res.data?.data;
      fetchedTabsRef.current[disasterType] = data;
      setGuidance(data);
    } catch (err) {
      setGuidanceErr(extractError(err));
    } finally {
      setLoadingGuidance(false);
    }
  }, []);

  const fetchContacts = useCallback(async () => {
    setLoadingContacts(true);
    setContactsErr("");
    try {
      const res = await infoApi.getEmergencyContacts();
      setContacts(res.data?.data ?? []);
    } catch (err) {
      setContactsErr(extractError(err));
    } finally {
      setLoadingContacts(false);
    }
  }, []);

  const fetchCamps = useCallback(async () => {
    setLoadingCamps(true);
    setCampsErr("");
    try {
      const params = {};
      if (user?.district) params.district = user.district;
      const res = await infoApi.getPublicCamps(params);
      setCamps(res.data?.data ?? []);
    } catch (err) {
      setCampsErr(extractError(err));
    } finally {
      setLoadingCamps(false);
    }
  }, [user?.district]);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await notificationApi.getMy(10);
      setNotifications(res.data?.data ?? []);
    } catch {
      // silent — non-critical
    }
  }, []);

  const fetchAreaActivity = useCallback(async () => {
    if (!user?.district) return;
    try {
      const res = await infoApi.getAreaActivity(user.district);
      setAreaActivity(res.data?.data ?? null);
    } catch {
      // silent
    }
  }, [user?.district]);

  /* ── Geolocation ─────────────────────────────────────────────────── */
  const requestLocation = useCallback(() => {
    if (!navigator.geolocation) return;
    setLocLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocLoading(false);
      },
      () => setLocLoading(false),
      { timeout: 8000 },
    );
  }, []);

  /* ── Effects ─────────────────────────────────────────────────────── */
  useEffect(() => {
    fetchMyReports();
  }, [fetchMyReports]);
  useEffect(() => {
    fetchContacts();
  }, [fetchContacts]);
  useEffect(() => {
    fetchCamps();
  }, [fetchCamps]);
  useEffect(() => {
    fetchGuidance(0);
  }, [fetchGuidance]);
  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);
  useEffect(() => {
    fetchAreaActivity();
  }, [fetchAreaActivity]);

  // Auto-refresh notifications every 60 s
  useEffect(() => {
    const id = setInterval(fetchNotifications, 60_000);
    return () => clearInterval(id);
  }, [fetchNotifications]);

  /* ── Contextual guidance: after submit, switch to that disaster tab ─ */
  useEffect(() => {
    if (!lastReportType) return;
    const idx = DISASTER_TABS.findIndex((t) => t.type === lastReportType);
    if (idx !== -1) {
      setActiveTip(idx);
      fetchGuidance(idx);
    }
  }, [lastReportType, fetchGuidance]);

  /* ── Tab switch ──────────────────────────────────────────────────── */
  const handleTabChange = (i) => {
    setActiveTip(i);
    fetchGuidance(i);
  };

  /* ── Dismiss notification ────────────────────────────────────────── */
  const dismissNotif = (id) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      try {
        sessionStorage.setItem("dismissed_notifs", JSON.stringify([...next]));
      } catch {}
      return next;
    });
    notificationApi.markRead(id).catch(() => {});
  };

  const activeTab = DISASTER_TABS[activeTip];
  const visibleNotifs = notifications.filter(
    (n) =>
      !dismissedIds.has(n._id) &&
      (n.priority === "URGENT" || n.priority === "HIGH" || n.type === "ALERT"),
  );
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-6 pb-6">
      {/* EMERGENCY ALERT BANNERS */}
      {visibleNotifs.length > 0 && (
        <div className="space-y-2">
          {visibleNotifs.map((n) => {
            const cfg =
              NOTIF_PRIORITY_CONFIG[n.priority] ?? NOTIF_PRIORITY_CONFIG.NORMAL;
            return (
              <div
                key={n._id}
                className={`relative flex items-start gap-3 overflow-hidden rounded-xl border px-4 py-3.5 pr-10 shadow-sm ${cfg.bg}`}
              >
                <div
                  className={`absolute left-0 top-0 h-full w-1.5 rounded-l-xl ${cfg.bar}`}
                />
                <span className="mt-0.5 shrink-0 text-lg">{cfg.icon}</span>
                <div className="min-w-0 flex-1 pl-1">
                  <p className="text-sm font-bold text-gray-900">{n.title}</p>
                  <p className="mt-0.5 text-xs text-gray-600">{n.body}</p>
                </div>
                <button
                  onClick={() => dismissNotif(n._id)}
                  className="absolute right-3 top-3 rounded-full p-1 text-gray-400 transition hover:bg-white/60 hover:text-gray-700"
                  aria-label="Dismiss"
                >
                  <HiX className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* WELCOME HERO CARD */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-600 via-indigo-600 to-violet-700 p-6 shadow-xl shadow-brand-500/20">
        <div className="pointer-events-none absolute -right-10 -top-10 h-52 w-52 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-8 -left-8 h-40 w-40 rounded-full bg-white/5 blur-2xl" />
        <div className="relative flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-widest text-white/60">
              Bihar Disaster Response System
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-white">
              Welcome, {user?.name?.split(" ")[0] ?? "Citizen"}
            </h1>
            <p className="mt-1 text-sm text-white/70">
              Citizen Portal{user?.district ? ` · ${user.district}` : ""}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                onClick={() => setShowForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-brand-700 shadow-sm transition hover:bg-brand-50 active:scale-95"
              >
                <HiExclamation className="h-3.5 w-3.5" />
                {showForm ? "Cancel Report" : "Report Incident"}
              </button>
              {unreadCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-3 py-1.5 text-xs font-semibold text-white ring-1 ring-white/30">
                  🔔 {unreadCount} new alert{unreadCount > 1 ? "s" : ""}
                </span>
              )}
            </div>
          </div>
          <div className="hidden shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20 sm:flex h-16 w-16">
            <HiDocumentText className="h-8 w-8 text-white/80" />
          </div>
        </div>
      </div>

      {/* REPORT FORM (collapsible) */}
      {showForm && (
        <div className="overflow-hidden rounded-2xl border border-brand-100 bg-white shadow-sm">
          <div className="flex items-center gap-2 border-b border-brand-100 bg-brand-50 px-5 py-3">
            <HiExclamation className="h-4 w-4 text-brand-600" />
            <p className="text-sm font-semibold text-brand-800">
              Report a Disaster Incident
            </p>
            <p className="ml-1 text-xs text-brand-500">
              — every report helps officials respond faster
            </p>
          </div>
          <div className="p-5">
            <ReportForm
              onSuccess={(submittedType) => {
                setShowForm(false);
                setLastReportType(submittedType ?? null);
                fetchMyReports();
                fetchAreaActivity();
              }}
            />
          </div>
        </div>
      )}

      {/* AREA ACTIVITY STRIP */}
      {user?.district &&
        areaActivity &&
        (() => {
          const cfg =
            SURGE_CONFIG[areaActivity.surgeLevel] ?? SURGE_CONFIG.NONE;
          return (
            <div
              className={`flex items-center gap-3 overflow-hidden rounded-xl border bg-gradient-to-r px-4 py-3.5 ${cfg.bg} ${cfg.border}`}
            >
              <span className="relative flex h-3 w-3 shrink-0">
                <span
                  className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${cfg.dot}`}
                />
                <span
                  className={`relative inline-flex h-3 w-3 rounded-full ${cfg.dot}`}
                />
              </span>
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-bold ${cfg.text}`}>
                  {cfg.label} — {areaActivity.district}
                </p>
                <p className={`mt-0.5 text-xs ${cfg.sub}`}>
                  {areaActivity.count24h} reports in the last 24h
                  {areaActivity.previous24h > 0 && (
                    <span className="ml-1 opacity-60">
                      (prev: {areaActivity.previous24h})
                    </span>
                  )}
                </p>
              </div>
              {(areaActivity.surgeLevel === "HIGH" ||
                areaActivity.surgeLevel === "CRITICAL") && (
                <span
                  className={`shrink-0 rounded-full bg-white/60 px-2.5 py-1 text-[10px] font-bold ring-1 ring-current ${cfg.text}`}
                >
                  Officers Alerted ⚡
                </span>
              )}
            </div>
          );
        })()}

      {/* MY RECENT REPORTS */}
      <div>
        <SectionLabel
          action={
            <button
              onClick={fetchMyReports}
              className="flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1 text-[11px] font-semibold text-brand-600 transition hover:bg-brand-100"
            >
              <HiRefresh className="h-3 w-3" />
              Refresh
            </button>
          }
        >
          My Recent Reports
        </SectionLabel>
        <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
          {loadingReports ? (
            <div className="flex items-center justify-center py-10">
              <Spinner size="sm" />
            </div>
          ) : reportsErr ? (
            <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 ring-1 ring-red-100">
                <HiExclamation className="h-6 w-6 text-red-400" />
              </div>
              <p className="text-sm text-red-500">{reportsErr}</p>
              <button
                onClick={fetchMyReports}
                className="rounded-full bg-brand-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
              >
                Retry
              </button>
            </div>
          ) : reports.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 px-4 py-10">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-50 ring-1 ring-gray-100 text-2xl">
                📋
              </div>
              <div className="text-center">
                <p className="text-sm font-semibold text-gray-700">
                  No reports yet
                </p>
                <p className="mt-1 text-xs text-gray-400">
                  Help your community — submit your first incident report.
                </p>
              </div>
              <button
                onClick={() => setShowForm(true)}
                className="mt-1 rounded-full bg-brand-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
              >
                Submit First Report
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-gray-50">
              {reports.map((r, idx) => (
                <li
                  key={r._id}
                  className="group flex gap-4 px-5 py-4 transition hover:bg-gray-50/70"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-bold text-gray-500 ring-1 ring-gray-200 transition-colors group-hover:bg-brand-50 group-hover:text-brand-700 group-hover:ring-brand-200">
                    {idx + 1}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-gray-900">
                        {r.disasterType?.replace(/_/g, " ") ?? "Incident"}
                        {r.district ? (
                          <span className="ml-1.5 text-xs font-normal text-gray-400">
                            · {r.district}
                          </span>
                        ) : null}
                      </p>
                      <time className="shrink-0 text-[10px] text-gray-400">
                        {new Date(r.createdAt).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                        })}
                      </time>
                    </div>
                    {r.status === "ACTIONED" &&
                      r.verificationLog?.length > 0 && (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-100">
                          ✅ Response team dispatched
                        </span>
                      )}
                    {r.status === "VERIFIED" && (
                      <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 ring-1 ring-blue-100">
                        🔍 Confirmed — under review
                      </span>
                    )}
                    {r.rawText && (
                      <p className="mt-1 line-clamp-1 text-xs text-gray-500">
                        {r.rawText}
                      </p>
                    )}
                    <StatusTimeline status={r.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* SAFETY GUIDANCE + EMERGENCY CONTACTS (2-col grid) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Safety Guide — 2/3 */}
        <div className="lg:col-span-2">
          <SectionLabel
            action={
              lastReportType && (
                <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 text-[10px] font-bold text-brand-600 ring-1 ring-brand-200">
                  ↑ Based on your report
                </span>
              )
            }
          >
            Safety Guidance
          </SectionLabel>
          <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="flex overflow-x-auto border-b border-gray-100 scrollbar-none">
              {DISASTER_TABS.map((tab, i) => (
                <button
                  key={tab.type}
                  onClick={() => handleTabChange(i)}
                  className={`relative flex shrink-0 items-center justify-center gap-1.5 px-4 py-3 text-[11px] font-semibold transition-colors ${
                    activeTip === i
                      ? `${tab.textAccent} bg-white`
                      : "text-gray-500 hover:bg-gray-50 hover:text-gray-700"
                  }`}
                >
                  <span className="text-sm">{tab.icon}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                  {activeTip === i && (
                    <span
                      className={`absolute bottom-0 left-0 h-0.5 w-full rounded-full ${tab.accent.replace("border-", "bg-")}`}
                    />
                  )}
                </button>
              ))}
            </div>
            <div className={`min-h-[180px] p-5 ${activeTab.color}`}>
              {loadingGuidance ? (
                <div className="flex items-center justify-center py-10">
                  <Spinner size="sm" />
                </div>
              ) : guidanceErr ? (
                <div className="flex flex-col items-center gap-3 py-6 text-center">
                  <p className="text-xs text-red-500">{guidanceErr}</p>
                  <button
                    onClick={() => fetchGuidance(activeTip)}
                    className="rounded-full bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Retry
                  </button>
                </div>
              ) : guidance?.instructions?.length > 0 ? (
                <>
                  <div className="mb-4 flex items-center gap-2">
                    <span className="text-xl">{activeTab.icon}</span>
                    <p className={`text-sm font-bold ${activeTab.textAccent}`}>
                      {activeTab.label} Safety — General Guidance
                    </p>
                    {guidance.source === "GEMINI" && (
                      <span className="ml-auto rounded-full bg-white/70 px-2 py-0.5 text-[9px] font-semibold text-gray-500 ring-1 ring-gray-200">
                        AI
                      </span>
                    )}
                  </div>
                  <ul className="space-y-3">
                    {guidance.instructions.map((item) => (
                      <li key={item.step} className="flex items-start gap-3">
                        <span
                          className={`mt-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[8px] font-black tracking-wide ${
                            PRIORITY_STYLES[item.priority] ??
                            PRIORITY_STYLES.GENERAL
                          }`}
                        >
                          {item.priority?.slice(0, 3)}
                        </span>
                        <div>
                          <p className="text-xs font-medium text-gray-800">
                            {item.text}
                          </p>
                          {item.hindi && (
                            <p className="mt-0.5 text-[10px] italic text-gray-500">
                              {item.hindi}
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                  {guidance.disclaimer && (
                    <p className="mt-4 border-t border-gray-200/50 pt-3 text-[10px] italic text-gray-400">
                      {guidance.disclaimer}
                    </p>
                  )}
                </>
              ) : (
                <p className="py-6 text-center text-xs text-gray-400">
                  No guidance available for this disaster type.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Emergency Contacts — 1/3 */}
        <div>
          <SectionLabel>Emergency Contacts</SectionLabel>
          <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            {loadingContacts ? (
              <div className="flex items-center justify-center py-8">
                <Spinner size="sm" />
              </div>
            ) : contactsErr ? (
              <div className="flex flex-col items-center gap-1 px-4 py-6 text-center">
                <p className="text-xs text-red-500">{contactsErr}</p>
                <button
                  onClick={fetchContacts}
                  className="mt-1 text-[11px] font-semibold text-brand-600 hover:underline"
                >
                  Retry
                </button>
              </div>
            ) : contacts.length === 0 ? (
              <p className="px-4 py-4 text-xs text-gray-400">
                No contacts available.
              </p>
            ) : (
              <ul className="divide-y divide-gray-50">
                {contacts.map((c) => (
                  <li
                    key={c.number}
                    className="flex items-center justify-between px-4 py-3 transition hover:bg-gray-50"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-100 text-base">
                        {c.icon}
                      </span>
                      <span className="text-xs font-medium text-gray-700">
                        {c.label}
                      </span>
                    </div>
                    <a
                      href={`tel:${c.number}`}
                      className="flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700 ring-1 ring-brand-100 transition hover:bg-brand-600 hover:text-white hover:ring-brand-600"
                    >
                      <HiPhone className="h-3 w-3" />
                      {c.number}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* ACTIVE RELIEF CAMPS */}
      <div>
        <SectionLabel
          action={
            <div className="flex items-center gap-2">
              {userCoords ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                  <HiLocationMarker className="h-3 w-3" /> Sorted by distance
                </span>
              ) : (
                <button
                  onClick={requestLocation}
                  disabled={locLoading}
                  className="flex items-center gap-1 rounded-full bg-gray-100 px-3 py-1 text-[11px] font-semibold text-gray-600 transition hover:bg-gray-200 disabled:opacity-50"
                >
                  <HiLocationMarker className="h-3 w-3" />
                  {locLoading ? "Locating…" : "Sort by nearest"}
                </button>
              )}
              <button
                onClick={() => setShowMap((v) => !v)}
                className={`flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                  showMap
                    ? "bg-brand-600 text-white hover:bg-brand-700"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                <HiMap className="h-3 w-3" />
                {showMap ? "Hide Map" : "Show Map"}
              </button>
              <button
                onClick={fetchCamps}
                className="flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1 text-[11px] font-semibold text-brand-600 transition hover:bg-brand-100"
              >
                <HiRefresh className="h-3 w-3" />
                Refresh
              </button>
            </div>
          }
        >
          Active Relief Camps
        </SectionLabel>

        {/* ── Leaflet map ─────────────────────────────────────── */}
        {showMap && !loadingCamps && camps.length > 0 && (
          <Suspense
            fallback={
              <div className="flex h-[320px] items-center justify-center rounded-2xl border border-gray-100 bg-white shadow-sm">
                <Spinner size="sm" />
              </div>
            }
          >
            <CampsMap camps={camps} userCoords={userCoords} />
          </Suspense>
        )}

        {loadingCamps ? (
          <div className="flex items-center justify-center rounded-2xl border border-gray-100 bg-white py-10 shadow-sm">
            <Spinner size="sm" />
          </div>
        ) : campsErr ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-gray-100 bg-white px-4 py-8 text-center shadow-sm">
            <p className="text-sm text-red-500">{campsErr}</p>
            <button
              onClick={fetchCamps}
              className="rounded-full bg-brand-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
            >
              Retry
            </button>
          </div>
        ) : camps.length === 0 ? (
          <div className="flex items-start gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 shadow-sm">
            <span className="shrink-0 text-3xl">🏕️</span>
            <div>
              <p className="text-sm font-bold text-amber-800">
                No active camps registered
              </p>
              <p className="mt-1 text-xs leading-relaxed text-amber-700">
                For emergency shelter, call Bihar SDRF helpline{" "}
                <a href="tel:1070" className="font-black underline">
                  1070
                </a>{" "}
                or contact the district collector&apos;s office.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[...camps]
              .map((camp) => {
                let distKm = null;
                if (userCoords && camp.geoLocation?.coordinates?.length === 2) {
                  const [lng, lat] = camp.geoLocation.coordinates;
                  const R = 6371;
                  const dLat = ((lat - userCoords.lat) * Math.PI) / 180;
                  const dLng = ((lng - userCoords.lng) * Math.PI) / 180;
                  const a =
                    Math.sin(dLat / 2) ** 2 +
                    Math.cos((userCoords.lat * Math.PI) / 180) *
                      Math.cos((lat * Math.PI) / 180) *
                      Math.sin(dLng / 2) ** 2;
                  distKm = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
                }
                return { ...camp, distKm };
              })
              .sort((a, b) =>
                a.distKm != null && b.distKm != null ? a.distKm - b.distKm : 0,
              )
              .map((camp) => {
                const occupancyPct =
                  camp.totalCapacity > 0
                    ? Math.round(
                        (camp.currentOccupancy / camp.totalCapacity) * 100,
                      )
                    : 0;
                const isFull = camp.status === "FULL";
                const isAccepting = camp.status === "ACTIVE";
                const foodAvail = camp.foodStock?.current > 0;
                const medAvail = camp.medicalStock?.current > 0;
                return (
                  <div
                    key={camp._id}
                    className="flex flex-col gap-3 overflow-hidden rounded-2xl border border-gray-100 bg-white p-4 shadow-sm transition hover:border-gray-200 hover:shadow-md"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold leading-tight text-gray-900">
                        {camp.name}
                      </p>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[9px] font-black tracking-wide ring-1 ${
                            isFull
                              ? "bg-red-50 text-red-700 ring-red-200"
                              : isAccepting
                                ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                                : "bg-gray-100 text-gray-500 ring-gray-200"
                          }`}
                        >
                          {isFull ? "FULL" : isAccepting ? "OPEN" : camp.status}
                        </span>
                        {camp.distKm != null && (
                          <span className="text-[10px] font-semibold text-brand-600">
                            {camp.distKm < 1
                              ? `${Math.round(camp.distKm * 1000)} m`
                              : `${camp.distKm.toFixed(1)} km`}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
                      <HiLocationMarker className="h-3 w-3 shrink-0 text-gray-400" />
                      {[camp.block, camp.district].filter(Boolean).join(", ")}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                          foodAvail
                            ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                            : "bg-gray-50 text-gray-400 opacity-60 ring-1 ring-gray-200"
                        }`}
                      >
                        🍽️ Food
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                          medAvail
                            ? "bg-blue-50 text-blue-700 ring-1 ring-blue-200"
                            : "bg-gray-50 text-gray-400 opacity-60 ring-1 ring-gray-200"
                        }`}
                      >
                        ⚕️ Medical
                      </span>
                    </div>
                    <div>
                      <div className="mb-1.5 flex justify-between text-[10px] font-medium">
                        <span className="text-gray-500">Capacity</span>
                        <span
                          className={
                            occupancyPct >= 90
                              ? "font-bold text-red-600"
                              : occupancyPct >= 70
                                ? "text-amber-600"
                                : "text-gray-600"
                          }
                        >
                          {camp.currentOccupancy ?? 0} /{" "}
                          {camp.totalCapacity ?? "?"}
                          <span className="ml-1 text-gray-400">
                            ({occupancyPct}%)
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
                        <div
                          className={`h-2 rounded-full transition-all duration-500 ${
                            occupancyPct >= 90
                              ? "bg-red-500"
                              : occupancyPct >= 70
                                ? "bg-amber-400"
                                : "bg-emerald-500"
                          }`}
                          style={{ width: `${Math.min(occupancyPct, 100)}%` }}
                        />
                      </div>
                    </div>
                    {/* Directions button — only if camp has coordinates */}
                    {camp.geoLocation?.coordinates?.length === 2 &&
                      (() => {
                        const [lng, lat] = camp.geoLocation.coordinates;
                        const url = userCoords
                          ? `https://www.google.com/maps/dir/${userCoords.lat},${userCoords.lng}/${lat},${lng}`
                          : `https://www.google.com/maps/dir//${lat},${lng}`;
                        return (
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2 text-xs font-bold text-white transition hover:bg-blue-700"
                          >
                            <HiExternalLink className="h-3.5 w-3.5" />
                            Get Directions
                          </a>
                        );
                      })()}
                  </div>
                );
              })}
          </div>
        )}
      </div>

      {/* NOTIFICATIONS INBOX */}
      {notifications.length > 0 && (
        <div>
          <SectionLabel
            action={
              <button
                onClick={() =>
                  notificationApi
                    .markAllRead()
                    .then(fetchNotifications)
                    .catch(() => {})
                }
                className="rounded-full bg-gray-100 px-3 py-1 text-[11px] font-semibold text-gray-600 transition hover:bg-gray-200"
              >
                Mark all read
              </button>
            }
          >
            Alerts &amp; Updates
          </SectionLabel>
          <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <ul className="divide-y divide-gray-50">
              {notifications.map((n) => {
                const cfg =
                  NOTIF_PRIORITY_CONFIG[n.priority] ??
                  NOTIF_PRIORITY_CONFIG.NORMAL;
                return (
                  <li
                    key={n._id}
                    className={`relative flex items-start gap-3 px-5 py-4 transition hover:bg-gray-50 ${n.isRead ? "opacity-60" : ""}`}
                  >
                    <div
                      className={`absolute bottom-3 left-0 top-3 w-0.5 rounded-r-full ${cfg.bar}`}
                    />
                    <span className="mt-0.5 shrink-0 text-base">
                      {cfg.icon}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-gray-900">
                          {n.title}
                        </p>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[9px] font-bold ring-1 ${cfg.badge}`}
                        >
                          {n.priority}
                        </span>
                        {!n.isRead && (
                          <span className="h-2 w-2 rounded-full bg-brand-500 ring-2 ring-brand-100" />
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-gray-500">{n.body}</p>
                      <p className="mt-1 text-[10px] text-gray-400">
                        {new Date(n.createdAt).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                    {!n.isRead && (
                      <button
                        onClick={() =>
                          notificationApi
                            .markRead(n._id)
                            .then(fetchNotifications)
                            .catch(() => {})
                        }
                        className="shrink-0 rounded-full bg-gray-100 px-2.5 py-1 text-[10px] font-semibold text-gray-500 transition hover:bg-brand-50 hover:text-brand-600"
                      >
                        Read
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
