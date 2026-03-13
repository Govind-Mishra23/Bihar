import { NavLink } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { ROLES, hasMinimumRole } from "@/utils/constants";

/* ── Officer nav items (FIELD_OFFICER and above) ────────────────────── */
const NAV_ITEMS = [
  {
    to: "/dashboard",
    label: "Dashboard",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M4 6h16M4 12h8m-8 6h16"
        />
      </svg>
    ),
    roles: null, // visible to everyone
    end: true, // exact match for /dashboard
  },
  {
    to: "/dashboard/reports",
    label: "Reports",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        />
      </svg>
    ),
    roles: [ROLES.STATE_ADMIN, ROLES.DISTRICT_OFFICER, ROLES.BLOCK_OFFICER],
  },
  {
    to: "/reports/nearby",
    label: "Nearby Reports",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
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
    roles: [
      ROLES.VOLUNTEER,
      ROLES.CAMP_MANAGER,
      ROLES.FIELD_OFFICER,
      ROLES.BLOCK_OFFICER,
      ROLES.DISTRICT_OFFICER,
      ROLES.STATE_ADMIN,
    ],
  },
  {
    to: "/dashboard/camps",
    label: "Relief Camps",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 12l9-9 9 9M5 10v9a1 1 0 001 1h4v-5h4v5h4a1 1 0 001-1v-9"
        />
      </svg>
    ),
    roles: [ROLES.STATE_ADMIN, ROLES.DISTRICT_OFFICER],
  },
  {
    to: "/dashboard/resources",
    label: "Resources",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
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
    roles: [ROLES.STATE_ADMIN, ROLES.DISTRICT_OFFICER],
  },
  {
    to: "/risk-scores",
    label: "Risk Scores",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
        />
      </svg>
    ),
    roles: [ROLES.BLOCK_OFFICER, ROLES.DISTRICT_OFFICER, ROLES.STATE_ADMIN],
  },
  {
    to: "/analytics",
    label: "Analytics",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
        />
      </svg>
    ),
    roles: [ROLES.STATE_ADMIN, ROLES.DISTRICT_OFFICER],
  },
  {
    to: "/disasters",
    label: "Disasters",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M17.657 18.657A8 8 0 016.343 7.343S7 9 9 10c0-2 .5-5 2.986-7C14 5 16.09 5.777 17.656 7.343A7.975 7.975 0 0120 13a7.975 7.975 0 01-2.343 5.657z"
        />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9.879 16.121A3 3 0 1012.015 11L11 14H9c0 .768.293 1.536.879 2.121z"
        />
      </svg>
    ),
    roles: [
      ROLES.VOLUNTEER,
      ROLES.CAMP_MANAGER,
      ROLES.FIELD_OFFICER,
      ROLES.BLOCK_OFFICER,
      ROLES.DISTRICT_OFFICER,
      ROLES.STATE_ADMIN,
    ],
  },
  {
    to: "/relief-camps",
    label: "Camp Management",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 12l9-9 9 9M5 10v9a1 1 0 001 1h4v-5h4v5h4a1 1 0 001-1v-9"
        />
      </svg>
    ),
    roles: [
      ROLES.VOLUNTEER,
      ROLES.CAMP_MANAGER,
      ROLES.FIELD_OFFICER,
      ROLES.BLOCK_OFFICER,
      ROLES.DISTRICT_OFFICER,
      ROLES.STATE_ADMIN,
    ],
  },
  {
    to: "/resources",
    label: "Resource Mgmt",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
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
    roles: [
      ROLES.FIELD_OFFICER,
      ROLES.BLOCK_OFFICER,
      ROLES.DISTRICT_OFFICER,
      ROLES.STATE_ADMIN,
    ],
  },
  {
    to: "/admin/users",
    label: "User Mgmt",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M17 20h5v-2a4 4 0 00-5-3.87M9 20H4v-2a4 4 0 015-3.87m6-4.13a4 4 0 11-8 0 4 4 0 018 0zm6-2a3 3 0 11-6 0 3 3 0 016 0z"
        />
      </svg>
    ),
    roles: [ROLES.STATE_ADMIN],
  },
  {
    to: "/admin/audit-logs",
    label: "Audit Logs",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9 12h6m-6 4h6M5 8h14M5 8a2 2 0 01-2-2V5a2 2 0 012-2h14a2 2 0 012 2v1a2 2 0 01-2 2M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8"
        />
      </svg>
    ),
    roles: [ROLES.STATE_ADMIN],
  },
  {
    to: "/admin/health",
    label: "System Health",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
        />
      </svg>
    ),
    roles: [ROLES.STATE_ADMIN],
  },
  {
    to: "/settings/change-password",
    label: "Change Password",
    icon: (
      <svg
        className="h-4 w-4 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z"
        />
      </svg>
    ),
    roles: null, // visible to all authenticated officers
  },
];

/* ── Component ──────────────────────────────────────────────────────── */
export default function Sidebar() {
  const { user, logout, hasRole } = useAuth();
  const isCitizen = !hasMinimumRole(user?.role, ROLES.FIELD_OFFICER);

  return (
    <aside className="flex h-full w-56 shrink-0 flex-col bg-slate-800">
      {/* Brand */}
      <div className="flex h-14 items-center gap-2.5 border-b border-slate-700 px-4">
        <span className="rounded bg-brand-600 px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-widest text-white">
          BDIRS
        </span>
        <span className="text-[11px] leading-tight text-slate-400">
          Bihar Disaster
          <br />
          Response System
        </span>
      </div>

      {/* Navigation */}
      <nav
        className="flex-1 space-y-0.5 overflow-y-auto p-3 scrollbar-thin"
        aria-label="Sidebar navigation"
      >
        {isCitizen ? (
          /* ── Citizen nav ── */
          <>
            <NavLink
              to="/dashboard"
              end
              className={({ isActive }) =>
                `nav-link ${isActive ? "nav-link-active" : ""}`
              }
            >
              <svg
                className="h-4 w-4 shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.8}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3 12l9-9 9 9M5 10v9a1 1 0 001 1h4v-5h4v5h4a1 1 0 001-1v-9"
                />
              </svg>
              Home
            </NavLink>
            <NavLink
              to="/report"
              className={({ isActive }) =>
                `nav-link ${isActive ? "nav-link-active" : ""}`
              }
            >
              <svg
                className="h-4 w-4 shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.8}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
                />
              </svg>
              Report Incident
            </NavLink>
            <NavLink
              to="/settings/change-password"
              className={({ isActive }) =>
                `nav-link ${isActive ? "nav-link-active" : ""}`
              }
            >
              <svg
                className="h-4 w-4 shrink-0"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.8}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z"
                />
              </svg>
              Change Password
            </NavLink>
          </>
        ) : (
          /* ── Officer nav ── */
          NAV_ITEMS.map(({ to, label, icon, roles, end }) => {
            if (roles && !hasRole(roles)) return null;
            return (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `nav-link ${isActive ? "nav-link-active" : ""}`
                }
              >
                {icon}
                {label}
              </NavLink>
            );
          })
        )}
      </nav>

      {/* User info + sign-out ─────────────────────────────────────── */}
      <div className="border-t border-slate-700 p-3">
        <div className="mb-2 rounded px-2 py-1.5">
          <p className="truncate text-xs font-medium text-white">
            {user?.name ?? "—"}
          </p>
          <p className="truncate text-[10px] capitalize text-slate-400">
            {user?.role?.replace(/_/g, " ")}
            {user?.district ? ` · ${user.district}` : ""}
          </p>
        </div>
        <button
          onClick={logout}
          className="w-full rounded px-3 py-1.5 text-left text-xs text-slate-400 transition-colors hover:bg-slate-700 hover:text-white"
        >
          Sign out
        </button>
      </div>
    </aside>
  );
}
