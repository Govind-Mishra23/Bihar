'use strict';
const mongoose   = require('mongoose');
const Disaster   = require('../models/Disaster.model');
const Resource   = require('../models/Resource.model');
const ReliefCamp = require('../models/ReliefCamp.model');
const RiskScore  = require('../models/RiskScore.model');
const logger     = require('../utils/logger');

/**
 * Weight configuration for composite score (must sum to 1.0).
 */
const WEIGHTS = {
  disasterFrequency:  0.30,
  casualtyRate:       0.25,
  resourceShortage:   0.20,
  campCapacityStrain: 0.15,
  responseLatency:    0.10,
};

/**
 * Maps a raw number to a 0–100 normalised score using min–max scaling.
 */
const normalise = (value, min, max) => {
  if (max === min) return 0;
  return Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
};

/**
 * Converts a composite score to a risk level label.
 */
const scoreToLevel = (score) => {
  if (score >= 80) return 'CRITICAL';
  if (score >= 60) return 'HIGH';
  if (score >= 40) return 'MODERATE';
  if (score >= 20) return 'LOW';
  return 'VERY_LOW';
};

const RiskScoreService = {

  /**
   * Compute and persist risk score for a single block-level scope.
   * @param {string} blockId
   */
  async computeForBlock(blockId) {
    const bid = mongoose.Types.ObjectId.createFromHexString(blockId);
    const last30Days = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    // ── Raw inputs ──────────────────────────────────────────────────────
    const [disasters, resources, camps] = await Promise.all([
      Disaster.find({ 'location.blockId': bid, createdAt: { $gte: last30Days } }).lean(),
      Resource.find({ blockId: bid, isActive: true }).lean(),
      ReliefCamp.find({ blockId: bid, status: { $in: ['ACTIVE', 'FULL'] } }).lean(),
    ]);

    // (A) Disaster frequency
    const disasterFreqRaw  = disasters.length;

    // (B) Casualty rate
    const totalCasualties  = disasters.reduce(
      (s, d) => s + (d.casualties?.dead ?? 0) + (d.casualties?.injured ?? 0), 0
    );

    // (C) Resource shortage: % of resources critically low (availableQty < 20% of total)
    const criticalResources = resources.filter(
      (r) => r.totalQty > 0 && r.availableQty / r.totalQty < 0.2
    ).length;
    const resourceShortageRaw = resources.length
      ? (criticalResources / resources.length) * 100
      : 0;

    // (D) Camp capacity strain
    const totalCapacity   = camps.reduce((s, c) => s + c.totalCapacity,    0);
    const totalOccupancy  = camps.reduce((s, c) => s + c.currentOccupancy, 0);
    const campStrainRaw   = totalCapacity > 0
      ? (totalOccupancy / totalCapacity) * 100
      : 0;

    // (E) Response latency: avg hours from report to VERIFIED
    const verifiedDisasters = disasters.filter((d) => d.verifiedBy && d.updatedAt);
    const avgLatencyHours   = verifiedDisasters.length
      ? verifiedDisasters.reduce((s, d) => {
          const diff = (new Date(d.updatedAt) - new Date(d.createdAt)) / 3_600_000;
          return s + diff;
        }, 0) / verifiedDisasters.length
      : 0;

    // ── Normalise to 0–100 ──────────────────────────────────────────────
    const scores = {
      disasterFrequency:  normalise(disasterFreqRaw,   0, 20),
      casualtyRate:       normalise(totalCasualties,   0, 200),
      resourceShortage:   resourceShortageRaw,
      campCapacityStrain: campStrainRaw,
      responseLatency:    normalise(avgLatencyHours,   0, 72),
    };

    // ── Weighted composite ──────────────────────────────────────────────
    const compositeScore = Object.entries(WEIGHTS).reduce(
      (sum, [key, w]) => sum + scores[key] * w, 0
    );

    const riskLevel = scoreToLevel(compositeScore);

    const record = await RiskScore.findOneAndUpdate(
      { scopeType: 'BLOCK', scopeId: bid },
      {
        scopeType:      'BLOCK',
        scopeId:        bid,
        scopeModel:     'Block',
        scores,
        compositeScore: Math.round(compositeScore * 10) / 10,
        riskLevel,
        inputs:         { disasterFreqRaw, totalCasualties, criticalResources, campStrainRaw, avgLatencyHours },
        calculatedAt:   new Date(),
      },
      { upsert: true, new: true }
    );

    logger.debug(`[RiskScore] Block ${blockId} → ${riskLevel} (${compositeScore.toFixed(1)})`);
    return record;
  },

  async getForScope(scopeType, scopeId) {
    return RiskScore.findOne({ scopeType, scopeId }).sort({ calculatedAt: -1 }).lean();
  },

  async getTopRiskAreas(limit = 10) {
    return RiskScore.find({ scopeType: 'BLOCK' })
      .sort({ compositeScore: -1 })
      .limit(limit)
      .lean();
  },
};

module.exports = RiskScoreService;
