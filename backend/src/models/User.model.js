'use strict';
/**
 * ════════════════════════════════════════════════════════════════════════════
 *  BDIRS — users Collection
 * ════════════════════════════════════════════════════════════════════════════
 *
 *  RELATIONSHIPS
 *  ─────────────
 *  User ──► District      (districtId)      many-to-one
 *  User ──► Block         (blockId)         many-to-one
 *  User ◄── Report        (reportedBy)      one-to-many
 *  User ◄── AuditLog      (actorId)         one-to-many
 *  User ◄── Notification  (userId)          one-to-many
 *
 *  EMBEDDED vs REFERENCED
 *  ───────────────────────
 *  • loginHistory  → embedded (max 5, very frequent reads, bounded size)
 *  • assignmentHistory → embedded (max ~20 lifetime entries, compliance need)
 *  • address / emergencyContact → embedded (always read with user, tiny size)
 *  • reports / notifications → referenced (unbounded growth, queried separately)
 */

const mongoose  = require('mongoose');
const bcrypt    = require('bcryptjs');
const config    = require('../config');
const { ROLES } = require('../config/roles');

/* ── Reusable sub-schemas ────────────────────────────────────────────────── */

const addressSchema = new mongoose.Schema(
  {
    line1:     { type: String, trim: true, maxlength: 200 },
    village:   { type: String, trim: true, maxlength: 100 },
    panchayat: { type: String, trim: true, maxlength: 100 },
    blockId:   { type: mongoose.Schema.Types.ObjectId, ref: 'Block'    },
    districtId:{ type: mongoose.Schema.Types.ObjectId, ref: 'District' },
    state:     { type: String, default: 'Bihar' },
    pincode:   { type: String, match: [/^\d{6}$/, 'Invalid pincode'] },
  },
  { _id: false }
);

const emergencyContactSchema = new mongoose.Schema(
  {
    name:         { type: String, trim: true, maxlength: 120 },
    relationship: { type: String, trim: true, maxlength: 50  },
    phone: {
      type:  String,
      match: [/^[6-9]\d{9}$/, 'Invalid phone number'],
    },
  },
  { _id: false }
);

/**
 * Immutable snapshot stored each time a user's role or district is changed.
 * Provides a compliance-grade trail inside the document itself.
 */
const assignmentSnapshotSchema = new mongoose.Schema(
  {
    role:       { type: String },
    districtId: { type: mongoose.Schema.Types.ObjectId },
    blockId:    { type: mongoose.Schema.Types.ObjectId },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    assignedAt: { type: Date, default: Date.now },
    reason:     { type: String, maxlength: 500 },
  },
  { _id: false }
);

/**
 * Last-5 login ring-buffer for suspicious access detection.
 * Trimmed to 5 on every save via pre('save').
 */
const loginEntrySchema = new mongoose.Schema(
  {
    ipAddress:  { type: String },
    userAgent:  { type: String },
    loggedInAt: { type: Date, default: Date.now },
    success:    { type: Boolean, default: true  },
    failReason: { type: String  },
  },
  { _id: false }
);

/* ── Main schema ─────────────────────────────────────────────────────────── */

const userSchema = new mongoose.Schema(
  {
    /* ── Identity ─────────────────────────────────────────────────── */
    name: {
      type:      String,
      required:  [true, 'Name is required'],
      trim:      true,
      minlength: [2,   'Name too short'],
      maxlength: [120, 'Name too long'],
    },
    email: {
      type:      String,
      required:  [true, 'Email is required'],
      unique:    true,
      lowercase: true,
      trim:      true,
      match:     [/^\S+@\S+\.\S+$/, 'Invalid email address'],
    },
    phone: {
      type:   String,
      unique: true,
      sparse: true,   // allows multiple null (unregistered phone)
      match:  [/^[6-9]\d{9}$/, 'Invalid Indian mobile number'],
    },
    /**
     * SHA-256 of raw Aadhaar — NEVER store plaintext.
     * Used only for deduplication during VOLUNTEER onboarding.
     */
    aadhaarHash: {
      type:   String,
      select: false,
      sparse: true,
      unique: true,
    },
    profilePhoto: { type: String },  // CDN URL or S3 key

    /* ── Credentials ──────────────────────────────────────────────── */
    password: {
      type:      String,
      required:  [true, 'Password is required'],
      minlength: [8, 'Minimum 8 characters'],
      select:    false,
    },
    refreshToken:         { type: String, select: false },
    passwordResetToken:   { type: String, select: false },
    passwordResetExpires: { type: Date,   select: false },

    /* ── Role & Governance ────────────────────────────────────────── */
    role: {
      type:    String,
      enum:    { values: Object.values(ROLES), message: 'Invalid role: {VALUE}' },
      default: ROLES.PUBLIC,
    },
    /**
     * Geographic jurisdiction.
     * Validation rule: officer-level roles MUST have districtId.
     * block-level roles (BLOCK_OFFICER, FIELD_OFFICER, CAMP_MANAGER, VOLUNTEER)
     * SHOULD also have blockId but it's not always known at registration time.
     */
    districtId: {
      type: mongoose.Schema.Types.ObjectId,
      ref:  'District',
      validate: {
        validator(v) {
          const needsDistrict = [
            ROLES.BLOCK_OFFICER, ROLES.DISTRICT_OFFICER, ROLES.STATE_ADMIN,
            ROLES.FIELD_OFFICER, ROLES.CAMP_MANAGER, ROLES.VOLUNTEER,
          ];
          return !(needsDistrict.includes(this.role) && !v);
        },
        message: 'districtId required for officer-level roles',
      },
    },
    blockId: {
      type: mongoose.Schema.Types.ObjectId,
      ref:  'Block',
    },

    /* ── Volunteer-specific ───────────────────────────────────────── */
    skills: {
      /**
       * Searchable skill tags for volunteer dispatch.
       * Allowed values managed at application layer (not Mongoose enum)
       * so new skills can be added without a schema migration.
       * Examples: FIRST_AID, SWIMMING, BOAT_OPERATOR, COOKING, TRANSLATOR
       */
      type:    [{ type: String, trim: true, uppercase: true }],
      default: [],
      validate: {
        validator: (arr) => arr.length <= 20,
        message:   'Maximum 20 skills',
      },
    },
    isVerifiedVolunteer:   { type: Boolean, default: false  },
    volunteerIdNumber:     { type: String,  sparse: true, unique: true },

    /* ── Profile ──────────────────────────────────────────────────── */
    address:          addressSchema,
    emergencyContact: emergencyContactSchema,
    designation:      { type: String, maxlength: 100 },  // "SDO", "BDO", etc.
    department:       { type: String, maxlength: 100 },

    /* ── Account Lifecycle ────────────────────────────────────────── */
    isActive:        { type: Boolean, default: true  },
    isEmailVerified: { type: Boolean, default: false },
    isSuspended:     { type: Boolean, default: false },
    suspendedAt:     { type: Date,    select: false  },
    suspendReason:   { type: String,  select: false, maxlength: 500 },

    /* ── Activity ─────────────────────────────────────────────────── */
    lastLoginAt:  { type: Date },
    loginHistory: {
      type:    [loginEntrySchema],
      default: [],
      // Capped at last-5 via pre('save') hook
    },

    /* ── Audit ────────────────────────────────────────────────────── */
    assignmentHistory: {
      type:    [assignmentSnapshotSchema],
      default: [],
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  {
    timestamps:           true,
    versionKey:            '__v',   // required by optimisticConcurrency
    optimisticConcurrency: true,  // auto-increment __v, enables conflict detection
  }
);

/* ══════════════════════════════════════════════════════════════════════════
   INDEXES
   ══════════════════════════════════════════════════════════════════════════

   Index naming convention:  <collection>_<field(s)>_<direction>

   Rationale for each:
   ───────────────────
   email_1              → login lookup (unique, high cardinality)
   phone_1              → phone auth / dedup (sparse unique)
   role_1_districtId_1  → "all district officers in district X" dashboard query
   role_1_blockId_1     → "all field officers in block Y" dispatch query
   isActive_1_role_1    → "find all active volunteers" query
   skills_1             → "find volunteers with FIRST_AID skill" dispatch query
   districtId_1         → scoped queries across collections
   createdAt_-1         → default sort (newest users first in admin panel)
*/
userSchema.index({ email:       1 },               { unique: true });
userSchema.index({ phone:       1 },               { sparse: true });
userSchema.index({ role:        1, districtId: 1 });
userSchema.index({ role:        1, blockId:    1 });
userSchema.index({ isActive:    1, role:       1 });
userSchema.index({ skills:      1 },               { sparse: true });
userSchema.index({ districtId:  1 });
userSchema.index({ blockId:     1 });
userSchema.index({ createdAt:   -1 });
userSchema.index({ volunteerIdNumber: 1 },         { sparse: true, unique: true });

/* ── Pre-save hooks ──────────────────────────────────────────────────────── */

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, config.security.bcryptSaltRounds);
  next();
});

// Keep only last 5 login entries (ring-buffer behaviour)
userSchema.pre('save', function (next) {
  if (this.loginHistory.length > 5) {
    this.loginHistory = this.loginHistory.slice(-5);
  }
  next();
});

/* ── Instance methods ────────────────────────────────────────────────────── */

userSchema.methods.comparePassword = async function (candidate) {
  return bcrypt.compare(candidate, this.password);
};

userSchema.methods.toPublicJSON = function () {
  const obj = this.toObject();
  delete obj.password;
  delete obj.refreshToken;
  delete obj.passwordResetToken;
  delete obj.passwordResetExpires;
  delete obj.aadhaarHash;
  delete obj.suspendReason;
  delete obj.suspendedAt;
  return obj;
};

/* ── Static helpers ──────────────────────────────────────────────────────── */

userSchema.statics.findOfficersInDistrict = function (districtId, role) {
  const q = { districtId, isActive: true, isSuspended: false };
  if (role) q.role = role;
  return this.find(q).select('name email phone role blockId').lean();
};

userSchema.statics.findVolunteersWithSkill = function (blockId, skill) {
  return this.find({
    blockId,
    role:      ROLES.VOLUNTEER,
    skills:    skill,
    isActive:  true,
    isSuspended: false,
  }).select('name phone skills').lean();
};

/* ── Virtuals ────────────────────────────────────────────────────────────── */

userSchema.virtual('jurisdictionScope').get(function () {
  if (this.role === ROLES.STATE_ADMIN)      return 'STATE';
  if (this.role === ROLES.DISTRICT_OFFICER) return 'DISTRICT';
  return 'BLOCK';
});

module.exports = mongoose.model('User', userSchema);
