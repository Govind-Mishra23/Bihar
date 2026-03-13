import { Routes, Route, Navigate } from "react-router-dom";
import ProtectedRoute from "./ProtectedRoute";
import RoleRoute from "./RoleRoute";
import LoginPage from "@/pages/LoginPage";
import RegisterPage from "@/pages/RegisterPage";
import PublicReportPage from "@/pages/PublicReportPage";
import DashboardPage from "@/pages/DashboardPage";
import AnalyticsPage from "@/pages/AnalyticsPage";
import DisasterListPage from "@/pages/disasters/DisasterListPage";
import DisasterDetailPage from "@/pages/disasters/DisasterDetailPage";
import CreateDisasterPage from "@/pages/disasters/CreateDisasterPage";
import ReliefCampListPage from "@/pages/reliefCamps/ReliefCampListPage";
import CreateCampPage from "@/pages/reliefCamps/CreateCampPage";
import CampDetailPage from "@/pages/reliefCamps/CampDetailPage";
import CampSummaryPage from "@/pages/reliefCamps/CampSummaryPage";
import ResourceListPage from "@/pages/resources/ResourceListPage";
import CreateResourcePage from "@/pages/resources/CreateResourcePage";
import ResourceDetailPage from "@/pages/resources/ResourceDetailPage";
import ResourceSummaryPage from "@/pages/resources/ResourceSummaryPage";
import AdminUsersPage from "@/pages/admin/AdminUsersPage";
import AdminUserDetailPage from "@/pages/admin/AdminUserDetailPage";
import AdminAuditLogPage from "@/pages/admin/AdminAuditLogPage";
import AdminHealthPage from "@/pages/admin/AdminHealthPage";
import ReportDetailPage from "@/pages/reports/ReportDetailPage";
import NearbyReportsPage from "@/pages/reports/NearbyReportsPage";
import RiskScorePage from "@/pages/riskScores/RiskScorePage";
import ForgotPasswordPage from "@/pages/auth/ForgotPasswordPage";
import ResetPasswordPage from "@/pages/auth/ResetPasswordPage";
import ChangePasswordPage from "@/pages/auth/ChangePasswordPage";
import AppShell from "@/components/layout/AppShell";
import { ROLES } from "@/utils/constants";

export default function AppRouter() {
  return (
    <Routes>
      {/* ── Public routes ──────────────────────────────────────────── */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/report" element={<PublicReportPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      {/* ── Protected routes — all nested inside AppShell ──────────── */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          {/* Dashboard — available to every authenticated role */}
          <Route path="/dashboard" element={<DashboardPage />} />

          {/* Account settings — available to all authenticated users */}
          <Route
            path="/settings/change-password"
            element={<ChangePasswordPage />}
          />

          {/* District & state officer routes */}
          <Route
            element={
              <RoleRoute
                allowedRoles={[
                  ROLES.STATE_ADMIN,
                  ROLES.DISTRICT_OFFICER,
                  ROLES.BLOCK_OFFICER,
                ]}
              />
            }
          >
            <Route
              path="/dashboard/reports"
              element={<DashboardPage tab="reports" />}
            />
            <Route
              path="/dashboard/camps"
              element={<DashboardPage tab="camps" />}
            />
            <Route
              path="/dashboard/resources"
              element={<DashboardPage tab="resources" />}
            />
          </Route>

          {/* State-admin-only */}
          <Route element={<RoleRoute allowedRoles={[ROLES.STATE_ADMIN]} />}>
            <Route
              path="/dashboard/risks"
              element={<DashboardPage tab="risks" />}
            />
          </Route>

          {/* Analytics — District Officer and above */}
          <Route
            element={
              <RoleRoute
                allowedRoles={[ROLES.STATE_ADMIN, ROLES.DISTRICT_OFFICER]}
              />
            }
          >
            <Route path="/analytics" element={<AnalyticsPage />} />
          </Route>

          {/* Disasters — VOLUNTEER and above (list + detail are open to all roles,
              create is gated per backend; field-update/status are gated per backend) */}
          <Route
            element={
              <RoleRoute
                allowedRoles={[
                  ROLES.VOLUNTEER,
                  ROLES.CAMP_MANAGER,
                  ROLES.FIELD_OFFICER,
                  ROLES.BLOCK_OFFICER,
                  ROLES.DISTRICT_OFFICER,
                  ROLES.STATE_ADMIN,
                ]}
              />
            }
          >
            <Route path="/disasters" element={<DisasterListPage />} />
            <Route path="/disasters/new" element={<CreateDisasterPage />} />
            <Route path="/disasters/:id" element={<DisasterDetailPage />} />
          </Route>

          {/* Relief Camps — VOLUNTEER+ for list/detail; manager-gated actions inside pages */}
          <Route
            element={
              <RoleRoute
                allowedRoles={[
                  ROLES.VOLUNTEER,
                  ROLES.CAMP_MANAGER,
                  ROLES.FIELD_OFFICER,
                  ROLES.BLOCK_OFFICER,
                  ROLES.DISTRICT_OFFICER,
                  ROLES.STATE_ADMIN,
                ]}
              />
            }
          >
            <Route path="/relief-camps" element={<ReliefCampListPage />} />
            <Route path="/relief-camps/new" element={<CreateCampPage />} />
            {/* summary MUST come before :id to avoid param conflict */}
            <Route
              path="/relief-camps/summary/:districtId"
              element={<CampSummaryPage />}
            />
            <Route path="/relief-camps/:id" element={<CampDetailPage />} />
          </Route>

          {/* Resources — FIELD_OFFICER+ for list/detail; tighter role checks inside pages */}
          <Route
            element={
              <RoleRoute
                allowedRoles={[
                  ROLES.FIELD_OFFICER,
                  ROLES.BLOCK_OFFICER,
                  ROLES.DISTRICT_OFFICER,
                  ROLES.STATE_ADMIN,
                ]}
              />
            }
          >
            <Route path="/resources" element={<ResourceListPage />} />
            <Route path="/resources/new" element={<CreateResourcePage />} />
            {/* summary MUST come before :id to avoid param conflict */}
            <Route
              path="/resources/summary/:districtId"
              element={<ResourceSummaryPage />}
            />
            <Route path="/resources/:id" element={<ResourceDetailPage />} />
          </Route>

          {/* Risk Scores — DISTRICT_OFFICER+ (leaderboard), BLOCK_OFFICER+ (block lookup),
              STATE_ADMIN (recompute) — role checks are inside the page */}
          <Route
            element={
              <RoleRoute
                allowedRoles={[
                  ROLES.BLOCK_OFFICER,
                  ROLES.DISTRICT_OFFICER,
                  ROLES.STATE_ADMIN,
                ]}
              />
            }
          >
            <Route path="/risk-scores" element={<RiskScorePage />} />
          </Route>

          {/* Admin — STATE_ADMIN only */}
          <Route element={<RoleRoute allowedRoles={[ROLES.STATE_ADMIN]} />}>
            <Route path="/admin/users" element={<AdminUsersPage />} />
            <Route path="/admin/users/:id" element={<AdminUserDetailPage />} />
            <Route path="/admin/audit-logs" element={<AdminAuditLogPage />} />
            <Route path="/admin/health" element={<AdminHealthPage />} />
          </Route>

          {/* Reports — VOLUNTEER+ for list/detail; officer actions gated inside pages.
              /reports/nearby MUST be declared before /reports/:id to avoid param conflict. */}
          <Route
            element={
              <RoleRoute
                allowedRoles={[
                  ROLES.VOLUNTEER,
                  ROLES.CAMP_MANAGER,
                  ROLES.FIELD_OFFICER,
                  ROLES.BLOCK_OFFICER,
                  ROLES.DISTRICT_OFFICER,
                  ROLES.STATE_ADMIN,
                ]}
              />
            }
          >
            <Route path="/reports/nearby" element={<NearbyReportsPage />} />
            <Route path="/reports/:id" element={<ReportDetailPage />} />
          </Route>
        </Route>
      </Route>

      {/* ── Utility pages ──────────────────────────────────────────── */}
      <Route
        path="/unauthorized"
        element={
          <div className="flex h-screen flex-col items-center justify-center gap-4 bg-gray-100">
            <div className="card p-8 text-center">
              <p className="text-3xl font-black text-red-600">403</p>
              <h1 className="mt-1 text-base font-semibold text-gray-800">
                Access Denied
              </h1>
              <p className="mt-1 text-xs text-gray-500">
                You don&apos;t have permission to view this page.
              </p>
              <a
                href="/dashboard"
                className="mt-4 inline-block text-xs text-brand-600 hover:underline"
              >
                Back to Dashboard →
              </a>
            </div>
          </div>
        }
      />

      {/* Redirects */}
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
