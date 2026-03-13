'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — riskScores Collection
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  PURPOSE
 *  ───────
 *  Stores computed risk scores per Block and District.
 *  Recomputed by cron every 30 minutes from live Disaster/Resource/Camp data.
 *  Historical scores are kept (no upsert-overwrite) for trend analysis.
 *
 *  RELATIONSHIPS
 *  ─────────────
 *  RiskScore ──► Block / District  (scopeId via refPath)   many-to-one
 *
 *  SCORE ALGORITHM  (5 weighted inputs → 0–100 composite)
 *  ─────────────────
 *  disasterFrequency  30%  (active events in last 30 days)
 *  casualtyRate       25%  (dead + injured, normalised to 200)
 *  resourceShortage   20%  (% resources below 20% stock)
 *  campCapacityStrain 15%  (occupancy / capacity ratio)
 *  responseLatency    10%  (avg hours report→VERIFIED)
 */

const mongoose = require('mongoose');

const riskScoreSchema = new mongoose.Schema(
  {
    /* Scope */
    scopeType: {
      type:     String,
      enum:     ['BLOCK', 'DISTRICT'],
      required: true,
    },
    scopeId:   { type: mongoose.Schema.Types.ObjectId, required: true, refPath: 'scopeModel' },
    scopeModel:{ type: String, enum: ['Block', 'District'] },

    /* Score breakdown (0–100 each) */
    scores: {
      disasterFrequency:  { type: Number, default: 0, min: 0, max: 100 },
      casualtyRate:       { type: Number, default: 0, min: 0, max: 100 },
      resourceShortage:   { type: Number, default: 0, min: 0, max: 100 },
      campCapacityStrain: { type: Number, default: 0, min: 0, max: 100 },
      responseLatency:    { type: Number, default: 0, min: 0, max: 100 },
    },

    /* Composite weighted score (0–100) */
    compositeScore: { type: Number, required: true, min: 0, max: 100 },

    riskLevel: {
      type:  String,
      enum:  ['VERY_LOW', 'LOW', 'MODERATE', 'HIGH', 'CRITICAL'],
      required: true,
    },

    /* Raw inputs used for calculation */
    inputs: mongoose.Schema.Types.Mixed,

    calculatedAt: { type: Date, default: Date.now },

    /* ── Trend analysis ──────────────────────────────────────────── */
    /**
     * Set by the cron job by comparing to the most recent prior entry
     * for the same scopeId.
     *   IMPROVING     → compositeScore decreased vs previous
     *   DETERIORATING → compositeScore increased vs previous
     *   STABLE        → delta within ±2 points (noise threshold)
     */
    trendDirection: {
      type: String,
      enum: ['IMPROVING', 'DETERIORATING', 'STABLE'],
    },
    previousScore: { type: Number, min: 0, max: 100 },
    deltaScore:    { type: Number },  // positive = getting worse; negative = improving

    /* ── Metadata ────────────────────────────────────────────────── */
    /**
     * algorithmVersion allows future algorithm changes to be
     * distinguished in historical trend queries.
     */
    algorithmVersion: { type: String, default: '1.0' },
    triggeredBy:      { type: String, enum: ['CRON', 'MANUAL', 'EVENT'], default: 'CRON' },
  },
  { timestamps: true, versionKey: false }
);

riskScoreSchema.index({ scopeType:   1, scopeId: 1, calculatedAt: -1 });
riskScoreSchema.index({ riskLevel:   1 });
riskScoreSchema.index({ calculatedAt:-1 });
riskScoreSchema.index({ trendDirection: 1, riskLevel: 1 }, { sparse: true });

/* ── Static: latest score for a scope ───────────────────────────────────── */
riskScoreSchema.statics.latestForScope = function (scopeType, scopeId) {
  return this.findOne({ scopeType, scopeId }).sort({ calculatedAt: -1 }).lean();
};

module.exports = mongoose.model('RiskScore', riskScoreSchema);
