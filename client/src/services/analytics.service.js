/**
 * analytics.service.js
 * HTTP helpers for the analytics API endpoints introduced in Phase 33.
 *
 * POST /analytics/simulate   – disaster-impact simulation (client-side math + backend explanation)
 * POST /analytics/optimize   – resource movement optimisation across districts
 * GET  /analytics/governance – governance KPI dashboard
 */
import api from "./axios.instance";

export const analyticsApi = {
  /**
   * Run a server-side simulation with explanation text.
   * @param {{ baseInputs: object, changes: object }} payload
   */
  simulate(payload) {
    return api.post("/analytics/simulate", payload);
  },

  /**
   * Compute optimal resource movements across districts.
   * @param {{ districts: Array<{ districtId: string, riskScore: number, resources: object }> }} payload
   */
  optimize(payload) {
    return api.post("/analytics/optimize", payload);
  },

  /**
   * Fetch governance KPIs.
   * @param {{ district?: string, from?: string, to?: string, groupBy?: string }} params
   */
  governance(params = {}) {
    return api.get("/analytics/governance", { params });
  },
};

export default analyticsApi;
