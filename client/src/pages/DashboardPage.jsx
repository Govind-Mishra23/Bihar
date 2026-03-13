import useAuth from "@/hooks/useAuth";
import { hasMinimumRole, ROLES } from "@/utils/constants";

import CitizenDashboard from "@/components/dashboard/CitizenDashboard";
import VolunteerDashboard from "@/components/dashboard/VolunteerDashboard";
import CampManagerDashboard from "@/components/dashboard/CampManagerDashboard";
import FieldOfficerDashboard from "@/components/dashboard/FieldOfficerDashboard";
import BlockOfficerDashboard from "@/components/dashboard/BlockOfficerDashboard";
import DistrictOfficerDashboard from "@/components/dashboard/DistrictOfficerDashboard";
import StateAdminDashboard from "@/components/dashboard/StateAdminDashboard";

/**
 * DashboardPage — role-aware entry point.
 *
 * Routing table (lowest → highest authority):
 *   PUBLIC           → CitizenDashboard
 *   VOLUNTEER        → VolunteerDashboard
 *   CAMP_MANAGER     → CampManagerDashboard
 *   FIELD_OFFICER    → FieldOfficerDashboard
 *   BLOCK_OFFICER    → BlockOfficerDashboard
 *   DISTRICT_OFFICER → DistrictOfficerDashboard
 *   STATE_ADMIN      → StateAdminDashboard
 */
export default function DashboardPage() {
  const { user } = useAuth();

  if (!hasMinimumRole(user?.role, ROLES.VOLUNTEER)) {
    return <CitizenDashboard />;
  }
  if (!hasMinimumRole(user?.role, ROLES.CAMP_MANAGER)) {
    return <VolunteerDashboard />;
  }
  if (!hasMinimumRole(user?.role, ROLES.FIELD_OFFICER)) {
    return <CampManagerDashboard />;
  }
  if (!hasMinimumRole(user?.role, ROLES.BLOCK_OFFICER)) {
    return <FieldOfficerDashboard />;
  }
  if (!hasMinimumRole(user?.role, ROLES.DISTRICT_OFFICER)) {
    return <BlockOfficerDashboard />;
  }
  if (!hasMinimumRole(user?.role, ROLES.STATE_ADMIN)) {
    return <DistrictOfficerDashboard />;
  }
  return <StateAdminDashboard />;
}
