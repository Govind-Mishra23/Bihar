'use strict';
const cron             = require('node-cron');
const mongoose         = require('mongoose');
const RiskScoreService = require('../services/riskScore.service');
const AuditService     = require('../services/audit.service');
const logger           = require('../utils/logger');

/**
 * Cron: Recompute risk scores for all blocks with recent activity.
 * Schedule: every 30 minutes.
 */
const riskScoreJob = cron.schedule('*/30 * * * *', async () => {
  logger.info('[CronJob] Risk score recomputation started');

  try {
    // Find all distinct blockIds that have at least one non-closed disaster
    const activeBlockIds = await require('../models/Disaster.model').distinct(
      'location.blockId',
      { status: { $nin: ['CLOSED'] } }
    );

    if (!activeBlockIds.length) {
      logger.info('[CronJob] No active blocks found — skipping');
      return;
    }

    const results = await Promise.allSettled(
      activeBlockIds.map((bid) => RiskScoreService.computeForBlock(bid.toString()))
    );

    const succeeded = results.filter((r) => r.status === 'fulfilled').length;
    const failed    = results.filter((r) => r.status === 'rejected').length;

    logger.info(`[CronJob] Risk scores updated — success: ${succeeded}, failed: ${failed}`);

    await AuditService.write({
      actorRole: 'SYSTEM',
      action:    'RISK_SCORES_RECOMPUTED',
      module:    'RISK_SCORE',
      message:   `Recomputed ${succeeded}/${activeBlockIds.length} block scores`,
    });
  } catch (err) {
    logger.error(`[CronJob] Risk score job failed: ${err.message}`);
  }
}, { scheduled: false });   // start() called from server.js

module.exports = { riskScoreJob };
