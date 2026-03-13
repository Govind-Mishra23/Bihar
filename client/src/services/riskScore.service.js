import api from "@/services/axios.instance";

/**
 * riskScoreApi
 * ────────────
 * Thin wrappers for the /risk-scores routes.
 *
 * Risk score response shape (from RiskScore model):
 *   {
 *     scopeType,       // "DISTRICT" | "BLOCK"
 *     scopeId,         // ObjectId
 *     compositeScore,  // 0–100 float
 *     riskLevel,       // "VERY_LOW" | "LOW" | "MODERATE" | "HIGH" | "CRITICAL"
 *     scores: {
 *       disasterFrequency,  // 0–100 (weight 30%)
 *       casualtyRate,       // 0–100 (weight 25%)
 *       resourceShortage,   // 0–100 (weight 20%)
 *       campCapacityStrain, // 0–100 (weight 15%)
 *       responseLatency,    // 0–100 (weight 10%)
 *     },
 *     inputs: {
 *       disasterFreqRaw, totalCasualties, criticalResources,
 *       campStrainRaw, avgLatencyHours
 *     },
 *     trendDirection,  // "IMPROVING" | "DETERIORATING" | "STABLE"
 *     previousScore,
 *     deltaScore,
 *     calculatedAt,    // ISO timestamp
 *     triggeredBy,     // "CRON" | "MANUAL" | "EVENT"
 *   }
 */
export const riskScoreApi = {
  /** GET /risk-scores/district/:districtId — DISTRICT_OFFICER+ */
  getForDistrict: (districtId) =>
    api.get(`/risk-scores/district/${encodeURIComponent(districtId)}`),

  /** GET /risk-scores/block/:blockId — BLOCK_OFFICER+ */
  getForBlock: (blockId) =>
    api.get(`/risk-scores/block/${encodeURIComponent(blockId)}`),

  /** GET /risk-scores/top?limit=N — DISTRICT_OFFICER+ */
  getTopAreas: (limit = 10) =>
    api.get("/risk-scores/top", { params: { limit } }),

  /** POST /risk-scores/compute/block/:blockId — STATE_ADMIN */
  triggerCompute: (blockId) =>
    api.post(`/risk-scores/compute/block/${encodeURIComponent(blockId)}`),
};
