'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — AI Cache Service
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  PURPOSE
 *  ───────
 *  Wraps the AiCache MongoDB model with a clean, error-safe interface.
 *  ai.service.js uses this module exclusively — it never touches AiCache
 *  directly, so the persistence strategy can be swapped (Redis, etc.)
 *  without touching the classification logic.
 *
 *  TWO-LAYER CACHE ARCHITECTURE
 *  ─────────────────────────────
 *
 *  ai.service.js owns the in-memory L1 Map and calls this service for L2.
 *  This service is ONLY responsible for MongoDB I/O.
 *
 *  Read path (called by ai.service.js classifyReport):
 *    1. l2Get(key)           — query MongoDB by _id
 *    2. check expiresAt      — application-layer TTL check (in addition to
 *                              MongoDB TTL index, which has 60 s slippage)
 *    3. recordHit()          — atomic $inc hitCount, $set lastAccessedAt
 *    4. return result | null
 *
 *  Write path (called after Gemini/rules produces a result):
 *    1. l2Set(key, result, opts)  — upsert into MongoDB
 *
 *  Safe re-processing:
 *    - invalidate(key)           — delete one document + return true/false
 *    - invalidateByModel(modelId)— bulk delete by modelId (after upgrades)
 *    - invalidateAll()           — flush entire collection (admin only)
 *
 *  Observability:
 *    - getStats()               — aggregated metrics for /admin/ai-cache
 *
 *  ERROR SAFETY
 *  ────────────
 *  Every public method catches its own errors and either returns a safe
 *  default or rethrows only for mutation operations (invalidate*).
 *  This means a MongoDB outage degrades gracefully to L1-only caching
 *  rather than breaking the classification pipeline.
 */

const AiCache = require('../models/AiCache.model');
const logger  = require('../utils/logger');

// ─────────────────────────────────────────────────────────────────────────────
//  READ
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Read one entry from the MongoDB L2 cache.
 *
 * Performs an application-layer TTL check on `expiresAt` in addition to
 * relying on MongoDB's TTL background task — the sweep runs every ~60 s,
 * so expired documents can still be returned briefly after expiry.
 *
 * On a successful read, records a cache hit atomically (hitCount + lastAccess).
 *
 * @param   {string}          key  SHA-256 hex digest (document _id)
 * @returns {Promise<object|null>} Classification result, or null on miss/error
 */
async function l2Get(key) {
  try {
    const doc = await AiCache.findById(key)
      .select('result expiresAt modelId hitCount')
      .lean();

    if (!doc) return null;

    /* Application-layer TTL check — catches the ~60 s MongoDB sweep window */
    if (doc.expiresAt && new Date() > doc.expiresAt) {
      logger.debug(`[AI L2] Stale entry evicted (key=${key.slice(0, 12)}…)`);
      /* Fire-and-forget delete — don't block the read path */
      AiCache.findByIdAndDelete(key).catch((err) =>
        logger.warn(`[AI L2] Stale delete failed: ${err.message}`)
      );
      return null;
    }

    /* Atomic hit recording — does not block return */
    AiCache.recordHit(key).catch((err) =>
      logger.warn(`[AI L2] recordHit failed: ${err.message}`)
    );

    logger.debug(
      `[AI L2] Hit (key=${key.slice(0, 12)}…, model=${doc.modelId}, ` +
      `hits=${doc.hitCount + 1})`
    );
    return doc.result;
  } catch (err) {
    /* MongoDB unavailable or query error — degrade gracefully */
    logger.warn(`[AI L2] l2Get error (key=${key.slice(0, 12)}…): ${err.message}`);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  WRITE
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Write (upsert) a classification result into the MongoDB L2 cache.
 *
 * Uses `$setOnInsert` so concurrent writers for the same key will not
 * overwrite an already-written entry.  If two requests race through an L1
 * and L2 miss simultaneously: one wins the upsert, the other is a no-op.
 *
 * @param   {string} key              SHA-256 hex digest (document _id)
 * @param   {object} result           Validated classification result
 * @param   {object} [opts]
 * @param   {string} [opts.modelId]   Gemini model identifier
 * @param   {string} [opts.normalizedInput]  Normalised source text (for audit)
 * @returns {Promise<void>}
 */
async function l2Set(key, result, opts = {}) {
  try {
    await AiCache.upsertEntry(key, result, opts);
    logger.debug(
      `[AI L2] Written (key=${key.slice(0, 12)}…, ` +
      `type=${result?.disasterType}, source=${result?.source})`
    );
  } catch (err) {
    /* Swallow — a write failure is non-fatal; L1 still serves future hits */
    logger.warn(`[AI L2] l2Set error (key=${key.slice(0, 12)}…): ${err.message}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  SAFE RE-PROCESSING / INVALIDATION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Delete a single cache entry by its SHA-256 key.
 *
 * Use when a specific report must be re-classified (e.g. an officer marks the
 * AI result as incorrect and triggers re-analysis).  The caller is responsible
 * for also clearing the L1 in-memory entry via ai.service.clearCache() if
 * needed.
 *
 * @param   {string}           key  SHA-256 hex digest
 * @returns {Promise<boolean>}      true if a document was deleted, false otherwise
 * @throws  {Error}                 Re-throws MongoDB errors (caller must handle)
 */
async function invalidate(key) {
  const doc = await AiCache.findByIdAndDelete(key).lean();
  const deleted = !!doc;
  logger.info(`[AI L2] Invalidated key=${key.slice(0, 12)}… (found=${deleted})`);
  return deleted;
}

/**
 * Bulk-delete all cache entries produced by a specific model version.
 *
 * Use after a Gemini model upgrade to force re-classification with the
 * new model.  This affects ALL server instances simultaneously.
 *
 * @param   {string}           modelId  e.g. 'gemini-1.5-flash'
 * @returns {Promise<number>}           Number of documents deleted
 * @throws  {Error}                     Re-throws MongoDB errors
 */
async function invalidateByModel(modelId) {
  const { deletedCount } = await AiCache.deleteMany({ modelId });
  logger.info(`[AI L2] Invalidated ${deletedCount} entries for model=${modelId}`);
  return deletedCount;
}

/**
 * Delete ALL entries from the ai_cache collection.
 *
 * Admin-only operation — intended for use after a major model migration or
 * to reset results during testing.  Use with care in production.
 *
 * @returns {Promise<number>}  Number of documents deleted
 * @throws  {Error}            Re-throws MongoDB errors
 */
async function invalidateAll() {
  const { deletedCount } = await AiCache.deleteMany({});
  logger.info(`[AI L2] Full flush — deleted ${deletedCount} cache entries`);
  return deletedCount;
}

// ─────────────────────────────────────────────────────────────────────────────
//  OBSERVABILITY
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns aggregated metrics for the MongoDB L2 cache.
 * Used by the /admin/ai-cache health endpoint.
 *
 * Returns a safe default object if MongoDB is unavailable.
 *
 * @returns {Promise<object>}
 */
async function getStats() {
  try {
    const now    = new Date();
    const [agg]  = await AiCache.aggregate([
      {
        $group: {
          _id:          null,
          totalEntries: { $sum: 1 },
          totalHits:    { $sum: '$hitCount' },
          expiredCount: {
            $sum: { $cond: [{ $lte: ['$expiresAt', now] }, 1, 0] },
          },
          avgConfidence: { $avg: '$result.confidence' },
          bySource: {
            $push: '$result.source',
          },
          byModel: {
            $push: '$modelId',
          },
        },
      },
    ]);

    if (!agg) {
      return { totalEntries: 0, totalHits: 0, expiredCount: 0, bySource: {}, byModel: {} };
    }

    /* Tally source and model frequencies */
    const bySource = {};
    for (const s of agg.bySource ?? []) {
      bySource[s] = (bySource[s] ?? 0) + 1;
    }
    const byModel = {};
    for (const m of agg.byModel ?? []) {
      byModel[m] = (byModel[m] ?? 0) + 1;
    }

    return {
      totalEntries:  agg.totalEntries,
      totalHits:     agg.totalHits,
      expiredCount:  agg.expiredCount,
      avgConfidence: agg.avgConfidence != null
        ? Math.round(agg.avgConfidence * 100) / 100
        : null,
      bySource,
      byModel,
      ttlSeconds:    AiCache.MONGO_TTL_SECONDS,
    };
  } catch (err) {
    logger.warn(`[AI L2] getStats error: ${err.message}`);
    return { error: 'MongoDB unavailable', totalEntries: 0, totalHits: 0 };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  EXPORTS
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  l2Get,
  l2Set,
  invalidate,
  invalidateByModel,
  invalidateAll,
  getStats,
};
