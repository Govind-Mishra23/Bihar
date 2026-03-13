'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — ai_cache Collection
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  PURPOSE
 *  ───────
 *  Persistent L2 cache for Gemini classification results.  The in-memory Map
 *  inside ai.service.js is L1 (fast, bounded, process-local).  This collection
 *  is L2 — durable, shared across all server instances, and automatically
 *  expired by MongoDB's TTL background task.
 *
 *  LOOKUP CHAIN (classifyReport)
 *  ─────────────────────────────
 *
 *    ┌────────────────────────┐
 *    │  L1: in-memory Map     │ ← hit: return immediately  (~0ms)
 *    │  (6 h TTL, 500 cap)    │
 *    └──────────┬─────────────┘
 *               │ miss
 *    ┌──────────▼─────────────┐
 *    │  L2: MongoDB ai_cache  │ ← hit: populate L1, return (~2ms)
 *    │  (24 h TTL, TTL index) │
 *    └──────────┬─────────────┘
 *               │ miss
 *    ┌──────────▼─────────────┐
 *    │  Gemini API / Rules    │ → write to L1 + L2
 *    └────────────────────────┘
 *
 *  HASH STRATEGY
 *  ─────────────
 *  Key  = SHA-256(trim(lower(collapseWS(rawText))))
 *
 *  This is stored as the document `_id`.  Using `_id` as the key gives:
 *    • O(1) lookup via the primary _id index (no extra index needed)
 *    • Natural uniqueness guarantee — MongoDB rejects duplicate _id values
 *    • findOneAndUpdate with upsert = idempotent write-through
 *
 *  TTL EXPIRATION
 *  ──────────────
 *  MongoDB's TTL index on `createdAt` with expireAfterSeconds = 86 400 (24 h)
 *  runs a background sweep every ~60 s.  Documents are NOT deleted at the
 *  exact moment they expire — there is up to 60 s slippage, which is
 *  acceptable.  For exact invalidation, callers should also check
 *  `expiresAt` in application code.
 *
 *  SAFE RE-PROCESSING
 *  ──────────────────
 *  AiCacheService.invalidate(inputHash) deletes the MongoDB document AND
 *  clears the in-memory entry, forcing a fresh Gemini call on the next
 *  classifyReport() invocation.
 *  AiCacheService.invalidateByModel(modelId) bulk-deletes all entries
 *  produced by a specific model version — use after a Gemini model upgrade.
 *
 *  SCALABILITY NOTES
 *  ─────────────────
 *  • All instances share the same MongoDB collection → cache is cluster-wide.
 *  • `hitCount` / `lastAccessedAt` updated with `$inc` / `$set` inside an
 *    atomic findOneAndUpdate — no read-modify-write race.
 *  • Index on `modelId` supports bulk invalidation after model upgrades.
 *  • Index on `expiresAt` supports application-layer expiry checks that are
 *    faster than a collection scan.
 *  • The collection is intentionally small (< 50 KB per document) — the
 *    `normalizedInput` field (stored select:false) is capped at 2 000 chars.
 */

const mongoose = require('mongoose');

// ─────────────────────────────────────────────────────────────────────────────
//  CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * MongoDB TTL value — 24 hours.
 * The in-memory L1 cache uses a shorter 6 h window; documents that survive
 * past a process restart are still valid for the full 24 h window.
 */
const MONGO_TTL_SECONDS = 24 * 60 * 60;  // 86 400

// ─────────────────────────────────────────────────────────────────────────────
//  SCHEMA
// ─────────────────────────────────────────────────────────────────────────────

const aiCacheSchema = new mongoose.Schema(
  {
    /**
     * _id IS the cache key.
     *
     * SHA-256 hex digest of the normalised input text.
     * Using _id avoids a redundant unique index — the primary index
     * on _id gives O(1) lookup for free.
     *
     * Generation:
     *   crypto.createHash('sha256')
     *         .update(text.trim().toLowerCase().replace(/\s+/g, ' '))
     *         .digest('hex')
     */
    _id: {
      type:    String,
      match:   [/^[0-9a-f]{64}$/, '_id must be a 64-char hex digest'],
    },

    /**
     * Full classification result from ai.service.js.
     *
     * Stored as Mixed so no schema migrations are needed if the output
     * contract gains new optional fields.  _validateOutput() in ai.service.js
     * enforces the contract at the application layer before this is written.
     *
     * Shape (reference — not enforced by Mongoose):
     * {
     *   disasterType:      string   (e.g. 'FLOOD')
     *   severity:          string   ('LOW'|'MEDIUM'|'HIGH'|'CRITICAL')
     *   urgencyScore:      number   (integer 0–10)
     *   extractedKeywords: string[]
     *   shortSummary:      string
     *   confidence:        number   (0.0–1.0)
     *   source:            string   ('GEMINI'|'RULE_BASED'|'FALLBACK_STUB')
     *   analyzedAt:        Date
     * }
     */
    result: {
      type:     mongoose.Schema.Types.Mixed,
      required: true,
    },

    /**
     * Which AI model produced this entry.
     * Indexed to support bulk invalidation after model upgrades:
     *   AiCacheService.invalidateByModel('gemini-1.5-flash')
     */
    modelId: {
      type:    String,
      default: 'gemini-1.5-flash',
      index:   true,
    },

    /**
     * Application-layer expiry timestamp.
     *
     * The MongoDB TTL index on `createdAt` handles background deletion.
     * This field lets the service layer also perform an eager expiry check
     * on read without waiting for MongoDB's 60 s sweep.
     *
     * Set to: createdAt + MONGO_TTL_SECONDS * 1000 ms
     * Indexed for efficient application-layer range queries.
     */
    expiresAt: {
      type:  Date,
      index: true,
    },

    /**
     * Number of times this cache entry has been returned to callers.
     * Useful for identifying high-frequency inputs and sizing cache capacity.
     * Updated atomically via $inc on each hit.
     */
    hitCount: {
      type:    Number,
      default: 0,
      min:     0,
    },

    /**
     * Timestamp of the last cache hit.
     * Updated atomically on each hit — lets operators identify stale entries
     * that are taking space but never being accessed.
     */
    lastAccessedAt: {
      type: Date,
    },

    /**
     * The original normalised input text — stored for debugging, auditing,
     * and AI re-training data collection.
     *
     * Excluded from all default projections (select: false) — it can be
     * up to 2 000 chars and is never needed during normal classification.
     * Fetch explicitly: AiCache.findById(key).select('+normalizedInput')
     */
    normalizedInput: {
      type:      String,
      maxlength: 2000,
      select:    false,
    },
  },
  {
    /**
     * `timestamps: true` adds:
     *   createdAt — Date document was first inserted (used by TTL index)
     *   updatedAt — Date document was last modified
     */
    timestamps:  true,
    collection:  'ai_cache',
    versionKey:  false,
  }
);

// ─────────────────────────────────────────────────────────────────────────────
//  INDEXES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * TTL index — MongoDB background task deletes documents when:
 *   createdAt + 86 400 seconds < NOW
 *
 * The sweep runs approximately every 60 seconds, so there may be up to
 * 60 s of slippage.  Application code uses `expiresAt` for exact checks.
 *
 * Changing expireAfterSeconds requires an index rebuild:
 *   db.ai_cache.dropIndex('createdAt_ttl')
 *   then restart the app to let Mongoose recreate it.
 */
aiCacheSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: MONGO_TTL_SECONDS, name: 'createdAt_ttl' }
);

// ─────────────────────────────────────────────────────────────────────────────
//  STATICS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Record a cache hit — atomically increment hitCount and update lastAccessedAt.
 * Returns the updated document (with full result field).
 *
 * @param   {string}         id   SHA-256 cache key
 * @returns {Promise<object|null>}
 */
aiCacheSchema.statics.recordHit = function recordHit(id) {
  return this.findByIdAndUpdate(
    id,
    { $inc: { hitCount: 1 }, $set: { lastAccessedAt: new Date() } },
    { new: true, projection: { result: 1, expiresAt: 1, modelId: 1 } }
  ).lean();
};

/**
 * Write a new cache entry (upsert — safe to call even if a concurrent request
 * already wrote the same key).
 *
 * @param {string} id              SHA-256 cache key
 * @param {object} result          Validated classification result
 * @param {object} [opts]
 * @param {string} [opts.modelId]  Override model identifier
 * @param {string} [opts.normalizedInput] Store original normalised text
 * @returns {Promise<void>}
 */
aiCacheSchema.statics.upsertEntry = function upsertEntry(id, result, opts = {}) {
  const ttlMs     = MONGO_TTL_SECONDS * 1000;
  const now       = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);

  const doc = {
    result,
    expiresAt,
    modelId:  opts.modelId       ?? 'gemini-1.5-flash',
    lastAccessedAt: now,
  };
  if (opts.normalizedInput) doc.normalizedInput = opts.normalizedInput;

  return this.findByIdAndUpdate(
    id,
    { $setOnInsert: doc, $inc: { hitCount: 0 } },
    { upsert: true, new: false }
  ).lean();
};

// ─────────────────────────────────────────────────────────────────────────────
//  EXPORTS
// ─────────────────────────────────────────────────────────────────────────────

const AiCache = mongoose.model('AiCache', aiCacheSchema);

module.exports = AiCache;
module.exports.MONGO_TTL_SECONDS = MONGO_TTL_SECONDS;
