'use strict';
const AuditLog = require('../models/AuditLog.model');

const AuditService = {

  async list({ actorId, module, action, targetId, severity, status, page = 1, limit = 50 }) {
    const filter = {};
    if (actorId)  filter.actorId  = actorId;
    if (module)   filter.module   = module;
    if (action)   filter.action   = action;
    if (targetId) filter.targetId = targetId;
    if (severity) filter.severity = severity;
    if (status)   filter.status   = status;

    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      AuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  },

  async getById(id) {
    return AuditLog.findById(id).lean();
  },

  /**
   * HTTP-request audit write.
   * Called by the audit() middleware automatically — direct usage only needed
   * for edge cases that bypass Express middleware (e.g. WebSocket handlers).
   *
   * @param {object} opts
   * @param {string} opts.action        Screaming-snake event label
   * @param {string} opts.module        Domain label
   * @param {object} [opts.before]      Changed-field old values (from computeDiff)
   * @param {object} [opts.after]       Changed-field new values (from computeDiff)
   * @param {string} [opts.severity]    LOW | MEDIUM | HIGH | CRITICAL
   * @param {string} [opts.ipAddress]   Caller IP
   * @param {string} [opts.userAgent]   Caller User-Agent
   * @param {string} [opts.requestId]   X-Request-Id from the HTTP request
   */
  async write({
    actorId, actorRole, actorEmail,
    action, module,
    targetId, targetModel,
    before, after,
    severity  = 'MEDIUM',
    message,
    status    = 'SUCCESS',
    errorCode,
    ipAddress,
    userAgent,
    requestId,
  } = {}) {
    return AuditLog.create({
      actorId, actorRole, actorEmail,
      action, module,
      targetId, targetModel,
      before, after,
      severity, message, status, errorCode,
      ipAddress, userAgent, requestId,
    });
  },

  /**
   * Non-HTTP (server-side) audit write for cron jobs, seed scripts, and
   * background workers that never go through an Express route.
   *
   * Automatically marks actorId as null and actorRole as 'SYSTEM'.
   *
   * Usage in riskScore.job.js:
   *   await AuditService.writeSystemEvent({
   *     action:      'RISK_SCORE_RECOMPUTED',
   *     module:      'RISK_SCORE',
   *     targetId:    blockId,
   *     targetModel: 'Block',
   *     after:       { compositeScore: 72, riskLevel: 'HIGH' },
   *     message:     'Cron recomputed risk score for block',
   *   });
   */
  async writeSystemEvent({
    action, module,
    targetId, targetModel,
    before, after,
    severity = 'LOW',
    message,
    status   = 'SUCCESS',
    errorCode,
  } = {}) {
    return AuditLog.create({
      actorId:   null,
      actorRole: 'SYSTEM',
      action,
      module,
      targetId, targetModel,
      before, after,
      severity, message, status, errorCode,
      method: 'CRON',
    });
  },
};

module.exports = AuditService;
