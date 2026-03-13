import { useLocation, useMatch } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import useSocket from "@/hooks/useSocket";
import NotificationBell from "./NotificationBell";

/* ── Static breadcrumb map ─────────────────────────────────────────── */
const CRUMBS = {
  "/dashboard": ["Dashboard"],
  "/dashboard/reports": ["Dashboard", "Reports"],
  "/dashboard/camps": ["Dashboard", "Relief Camps"],
  "/dashboard/resources": ["Dashboard", "Resources"],
  "/dashboard/risks": ["Dashboard", "Risk Scores"],
  "/disasters": ["Disasters"],
  "/disasters/new": ["Disasters", "Report New"],
  "/relief-camps": ["Camp Management"],
  "/relief-camps/new": ["Camp Management", "New Camp"],
  "/resources": ["Resource Mgmt"],
  "/resources/new": ["Resource Mgmt", "New Resource"],
  "/reports/nearby": ["Reports", "Nearby Map"],
  "/risk-scores": ["Risk Scores"],
  "/admin/users": ["Admin", "Users"],
  "/admin/audit-logs": ["Admin", "Audit Logs"],
  "/admin/health": ["Admin", "System Health"],
  "/settings/change-password": ["Settings", "Change Password"],
};

export default function TopBar() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { connected } = useSocket(); // live connection dot

  // Dynamic crumb for /disasters/:id
  const disasterDetailMatch = useMatch("/disasters/:id");
  // Dynamic crumbs for /relief-camps/:id and /relief-camps/summary/:districtId
  const campDetailMatch = useMatch("/relief-camps/:id");
  const campSummaryMatch = useMatch("/relief-camps/summary/:districtId");
  // Dynamic crumbs for /resources/:id and /resources/summary/:districtId
  const resourceDetailMatch = useMatch("/resources/:id");
  const resourceSummaryMatch = useMatch("/resources/summary/:districtId");
  // Dynamic crumbs for /admin/users/:id
  const adminUserDetailMatch = useMatch("/admin/users/:id");
  // Dynamic crumbs for /reports/:id
  const reportDetailMatch = useMatch("/reports/:id");

  let crumbs = CRUMBS[pathname];
  if (!crumbs) {
    if (disasterDetailMatch) {
      crumbs = ["Disasters", "Detail"];
    } else if (campSummaryMatch) {
      crumbs = ["Camp Management", "District Summary"];
    } else if (campDetailMatch) {
      crumbs = ["Camp Management", "Camp Detail"];
    } else if (resourceSummaryMatch) {
      crumbs = ["Resource Mgmt", "District Summary"];
    } else if (resourceDetailMatch) {
      crumbs = ["Resource Mgmt", "Resource Detail"];
    } else if (adminUserDetailMatch) {
      crumbs = ["Admin", "User Detail"];
    } else if (reportDetailMatch) {
      crumbs = ["Reports", "Report Detail"];
    } else {
      crumbs = ["Dashboard"];
    }
  }

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-gray-200 bg-white px-6 shadow-[0_1px_0_0_theme(colors.gray.200)]">
      {/* Breadcrumb */}
      <nav
        className="flex items-center gap-1.5 text-sm"
        aria-label="Breadcrumb"
      >
        {crumbs.map((crumb, i) => (
          <span key={crumb} className="flex items-center gap-1.5">
            {i > 0 && <span className="text-gray-300">/</span>}
            <span
              className={
                i === crumbs.length - 1
                  ? "font-medium text-gray-900"
                  : "text-gray-400"
              }
            >
              {crumb}
            </span>
          </span>
        ))}
      </nav>

      {/* Right cluster */}
      <div className="flex items-center gap-4">
        {/* District pill */}
        {user?.district && (
          <span className="hidden items-center gap-1.5 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 text-[11px] text-gray-600 sm:inline-flex">
            <span className="status-dot bg-green-500" />
            {user.district}
          </span>
        )}

        {/* Notification bell */}
        <NotificationBell />

        {/* Live connection dot */}
        <span className="inline-flex items-center gap-1 text-[11px] text-gray-400">
          <span
            className={`status-dot ${
              connected ? "live-pulse bg-green-500" : "bg-gray-300"
            }`}
          />
          {connected ? "Live" : "Connecting…"}
        </span>
      </div>
    </header>
  );
}
