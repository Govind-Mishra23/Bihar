'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — notifications Collection  (Notification model)
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  PURPOSE
 *  ───────
 *  Stores all platform notifications — from event alerts to role assignments.
 *  Supports three targeting modes (mutually exclusive):
 *    1. User-targeted      → userId is set         (e.g., "You've been assigned")
 *    2. Role-broadcast     → roleTarget is set      (e.g., "All FIELD_OFFICERs in Bhagalpur")
 *    3. System-wide        → no userId/roleTarget   (e.g., maintenance alert)
 *
 *  TTL
 *  ───
 *  expiresAt field drives a sparse TTL index.
 *  In-app notifications expire after 30 days; SMS/EMAIL don't expire.
 *
 *  DELIVERY PIPELINE
 *  ─────────────────
 *  PENDING → SENT → DELIVERED
 *         └──────→ FAILED  (retry or dead-letter)
 *
 *  RELATIONSHIPS
 *  ─────────────
 *  Notification ──► User      (userId)         many-to-one (targeted)
 *  Notification ──► Disaster  (eventId)        many-to-one (context)
 *  Notification ──► Report    (reportId)       many-to-one (context)
 */

const mongoose = require('mongoose');

/* ══════════════════════════════════════════════════════════════════════════
   MAIN SCHEMA
   ══════════════════════════════════════════════════════════════════════════ */
const notificationSchema = new mongoose.Schema(
  {
    /* ── Targeting ────────────────────────────────────────────────── */
    /**
     * userId: direct notification to one user.
     * roleTarget: broadcast to all users with this role (within scope).
     * districtTarget: scope broadcast to a district.
     * blockTarget: scope broadcast to a block.
     * Only oneOf [userId, roleTarget+scope] should be set per notification.
     */
    userId:          { type: mongoose.Schema.Types.ObjectId, ref: 'User', sparse: true },
    roleTarget:      { type: String },                  // e.g. 'FIELD_OFFICER'
    districtTarget:  { type: mongoose.Schema.Types.ObjectId, ref: 'District', sparse: true },
    blockTarget:     { type: mongoose.Schema.Types.ObjectId, ref: 'Block',    sparse: true },

    /* ── Content ──────────────────────────────────────────────────── */
    type: {
      type:     String,
      required: [true, 'Notification type is required'],
      enum: {
        values: ['ALERT', 'UPDATE', 'ASSIGNMENT', 'SYSTEM', 'ESCALATION', 'REMINDER'],
        message: 'Invalid notification type: {VALUE}',
      },
    },

    /**
     * subType — granular categorisation within `type`.
     * Used for targeted filtering and frontend icon/colour selection.
     *
     * Threshold-alert subtypes:
     *   RESOURCE_LOW_STOCK      — quantityAvailable ≤ warningThreshold
     *   RESOURCE_CRITICAL_STOCK — quantityAvailable ≤ criticalThreshold
     *   CAMP_NEAR_CAPACITY      — occupancyPct ≥ 90%
     *   CAMP_AT_CAPACITY        — camp is fully occupied
     */
    subType: {
      type: String,
      enum: {
        values: [
          // Resource stock alerts
          'RESOURCE_LOW_STOCK',
          'RESOURCE_CRITICAL_STOCK',
          // Camp capacity alerts
          'CAMP_NEAR_CAPACITY',
          'CAMP_AT_CAPACITY',
          // Extensible: add more subtypes as new use-cases emerge
        ],
        message: 'Invalid notification subType: {VALUE}',
      },
      default: null,
    },
    title: {
      type:      String,
      required:  [true, 'Title is required'],
      maxlength: [200, 'Title too long'],
    },
    body: {
      type:      String,
      required:  [true, 'Body is required'],
      maxlength: [1000, 'Body too long'],
    },

    /* ── Priority ─────────────────────────────────────────────────── */
    priority: {
      type:    String,
      enum:    ['LOW', 'NORMAL', 'HIGH', 'URGENT'],
      default: 'NORMAL',
    },

    /* ── Channel ──────────────────────────────────────────────────── */
    channel: {
      type:    String,
      enum:    ['IN_APP', 'SMS', 'EMAIL', 'PUSH'],
      default: 'IN_APP',
    },

    /* ── Delivery status ──────────────────────────────────────────── */
    deliveryStatus: {
      type:    String,
      enum:    ['PENDING', 'SENT', 'DELIVERED', 'FAILED'],
      default: 'PENDING',
    },
    deliveredAt: { type: Date },
    failReason:  { type: String, maxlength: 500 },
    retryCount:  { type: Number, default: 0, min: 0, max: 5 },

    /* ── Read state (IN_APP only) ─────────────────────────────────── */
    isRead: { type: Boolean, default: false },
    readAt: { type: Date },

    /* ── Context links ────────────────────────────────────────────── */
    /**
     * eventId / reportId / resourceId / campId:
     * Allow the frontend to deep-link to the relevant entity when the
     * user taps the notification.  At most one of these is set per doc.
     */
    eventId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Disaster',   default: null },
    reportId:   { type: mongoose.Schema.Types.ObjectId, ref: 'Report',     default: null },
    resourceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Resource',   default: null },
    campId:     { type: mongoose.Schema.Types.ObjectId, ref: 'ReliefCamp', default: null },

    /* ── Action link ──────────────────────────────────────────────── */
    /**
     * actionUrl: relative front-end route, e.g. "/events/65abc.../detail"
     * Rendered as a CTA button in email templates.
     */
    actionUrl:   { type: String, maxlength: 500 },
    actionLabel: { type: String, maxlength: 100 },

    /* ── Sender ───────────────────────────────────────────────────── */
    /**
     * sentBy: null = system-generated (cron / event hook)
     */
    sentBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    /**
     * metadata — schema-free context bag for threshold alert details.
     * Stored so the frontend can render rich alert cards without a
     * secondary API call to fetch the entity.
     *
     * Resource alert example:
     *   { resourceType, district, quantityAvailable, totalQuantity,
     *     availabilityPct, alertLevel, warningPct, criticalPct }
     *
     * Camp alert example:
     *   { campName, district, currentOccupancy, totalCapacity,
     *     occupancyPct, availableSlots, campStatus }
     */
    metadata: { type: mongoose.Schema.Types.Mixed, default: null },
    /* ── TTL ──────────────────────────────────────────────────────── */
    /**
     * expiresAt is set by the application layer:
     *   • IN_APP  → Date.now() + 30 days
     *   • SMS/EMAIL → not set (no auto-expiry)
     * Sparse TTL index on this field auto-deletes expired docs.
     */
    expiresAt: { type: Date },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

/* ══════════════════════════════════════════════════════════════════════════
   INDEXES
   ══════════════════════════════════════════════════════════════════════════

   userId + isRead              → unread count badge; per-user inbox
   roleTarget + districtTarget  → broadcast fan-out query
   eventId                      → "all notifications for event X"
   deliveryStatus + createdAt   → retry queue / monitoring
   expiresAt                    → sparse TTL auto-cleanup
*/
notificationSchema.index({ userId:         1, isRead: 1, createdAt: -1 });
notificationSchema.index({ roleTarget:     1, districtTarget: 1 }, { sparse: true });
notificationSchema.index({ roleTarget:     1, blockTarget:    1 }, { sparse: true });
notificationSchema.index({ eventId:        1 }, { sparse: true });
notificationSchema.index({ reportId:       1 }, { sparse: true });
// Threshold-alert specific indexes
notificationSchema.index({ subType:        1, createdAt: -1 }, { sparse: true });
notificationSchema.index({ resourceId:     1, createdAt: -1 }, { sparse: true });
notificationSchema.index({ campId:         1, createdAt: -1 }, { sparse: true });
// Notification queue / monitoring
notificationSchema.index({ deliveryStatus: 1, createdAt: -1 });
notificationSchema.index({ createdAt:      -1 });
notificationSchema.index({ expiresAt:       1 }, { expireAfterSeconds: 0, sparse: true });

/* ── Pre-save: auto-set readAt when isRead flips true ───────────────────── */
notificationSchema.pre('save', function (next) {
  if (this.isModified('isRead') && this.isRead && !this.readAt) {
    this.readAt = new Date();
  }
  next();
});

/* ── Static: unread count for a user ─────────────────────────────────────── */
notificationSchema.statics.unreadCountForUser = function (userId) {
  return this.countDocuments({ userId, isRead: false });
};

/* ── Static: mark all as read for a user ─────────────────────────────────── */
notificationSchema.statics.markAllReadForUser = function (userId) {
  return this.updateMany(
    { userId, isRead: false },
    { $set: { isRead: true, readAt: new Date() } }
  );
};

module.exports = mongoose.model('Notification', notificationSchema);
