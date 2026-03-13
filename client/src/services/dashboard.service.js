import api from "@/services/axios.instance";

/**
 * dashboardApi
 * ────────────
 * Thin wrapper around GET /api/v1/dashboard/district
 *
 * Response shape:
 *   {
 *     generatedAt, district,
 *     reports:         { total, byStatus, bySeverity, topCritical }
 *     camps:           { summary, list }
 *     resourceAlerts:  { counts, byType }
 *     boats:           { totalAvailable, byType }
 *     recentActivities: [ ... ]
 *   }
 */
export const dashboardApi = {
  /**
   * DISTRICT_OFFICER — district is inferred from JWT, no param needed.
   * STATE_ADMIN      — must supply the district name explicitly.
   */
  getDistrict: (district) =>
    api.get("/dashboard/district", {
      params: district ? { district } : undefined,
    }),
};
