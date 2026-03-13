'use strict';
const Disaster  = require('../models/Disaster.model');
const ApiError  = require('../utils/ApiError');
const { ROLES } = require('../config/roles');
const { buildScopedQuery, DISASTER_FIELD_MAP } = require('../utils/scopeQuery');

const DisasterService = {

  /* ── Create ──────────────────────────────────────────────────────────── */
  async create(data, reportedBy) {
    const disaster = await Disaster.create({ ...data, reportedBy });
    return disaster;
  },

  /* ── List (with filters + pagination) ───────────────────────────────── */
  /**
   * @param {object}           params        Destructured from req.query
   * @param {Readonly<object>} scopeContext  From req[SCOPE_CONTEXT_KEY] — enforces
   *                                          geographic visibility via $and so that
   *                                          client-supplied params cannot override
   *                                          the server-side scope constraint.
   */
  async list({ type, severity, status, districtId, blockId, page, limit, sortBy, order }, scopeContext) {
    /* callerFilter = what the client explicitly asked to filter by.
       STATE_ADMIN may legitimately filter by any districtId / blockId.
       Lower roles will have their scope constraint ANDed in below. */
    const callerFilter = {};
    if (type)       callerFilter.type                       = type;
    if (severity)   callerFilter.severity                   = severity;
    if (status)     callerFilter.status                     = status;
    if (districtId) callerFilter['location.districtId']     = districtId;
    if (blockId)    callerFilter['location.blockId']        = blockId;

    /* Merge with server-enforced scope constraint using $and.
       If scopeContext is absent (unauthenticated fallback), callerFilter is used as-is. */
    const filter = scopeContext
      ? buildScopedQuery(callerFilter, scopeContext, DISASTER_FIELD_MAP)
      : callerFilter;

    const skip      = (page - 1) * limit;
    const sortOrder = order === 'asc' ? 1 : -1;

    const [data, total] = await Promise.all([
      Disaster.find(filter)
        .sort({ [sortBy]: sortOrder })
        .skip(skip)
        .limit(limit)
        .populate('reportedBy', 'name email role')
        .lean(),
      Disaster.countDocuments(filter),
    ]);

    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  },

  /* ── Get by ID ───────────────────────────────────────────────────────── */
  async getById(id) {
    const disaster = await Disaster.findById(id)
      .populate('reportedBy', 'name email role')
      .populate('verifiedBy',  'name email role')
      .lean();
    if (!disaster) throw ApiError.notFound('Disaster not found');
    return disaster;
  },

  /* ── Verify / update status (officer action) ─────────────────────────── */
  async updateStatus(id, { status, note }, officer) {
    const disaster = await Disaster.findById(id);
    if (!disaster) throw ApiError.notFound('Disaster not found');

    disaster.status = status;
    if (status === 'VERIFIED') disaster.verifiedBy = officer._id;

    if (note) {
      disaster.fieldUpdates.push({ officer: officer._id, note });
    }

    await disaster.save();
    return disaster;
  },

  /* ── Add field update ────────────────────────────────────────────────── */
  async addFieldUpdate(id, note, officerId) {
    const disaster = await Disaster.findByIdAndUpdate(
      id,
      { $push: { fieldUpdates: { officer: officerId, note } } },
      { new: true, runValidators: true }
    );
    if (!disaster) throw ApiError.notFound('Disaster not found');
    return disaster;
  },

  /* ── Nearby disasters (geospatial) ──────────────────────────────────── */
  async getNearby({ lng, lat, radiusKm = 50 }) {
    return Disaster.find({
      'location.location': {
        $near: {
          $geometry:    { type: 'Point', coordinates: [lng, lat] },
          $maxDistance: radiusKm * 1000,
        },
      },
      status: { $nin: ['CLOSED'] },
    }).lean();
  },

  /* ── Dashboard summary ───────────────────────────────────────────────── */
  /**
   * @param {Readonly<object>|null} scopeContext  From req[SCOPE_CONTEXT_KEY]
   *   Replaces the old `scopeFilter` object-spread pattern.
   *   Uses buildScopedQuery so the scope constraint is never overridable.
   */
  async getSummary(scopeContext = null) {
    /* An empty callerFilter means "no additional client-side constraints" —
       the scope constraint alone determines what the aggregation sees. */
    const baseFilter = scopeContext
      ? buildScopedQuery({}, scopeContext, DISASTER_FIELD_MAP)
      : {};
    return Disaster.aggregate([
      { $match: baseFilter },
      {
        $group: {
          _id:      '$status',
          count:    { $sum: 1 },
          dead:     { $sum: '$casualties.dead'      },
          injured:  { $sum: '$casualties.injured'   },
          displaced:{ $sum: '$casualties.displaced' },
        },
      },
    ]);
  },
};

module.exports = DisasterService;
