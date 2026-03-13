import api from './axios.instance';

/**
 * adminApi — wrapper for /admin/* endpoints.
 * All routes require STATE_ADMIN (except /health which is STATE_ADMIN too).
 *
 * response.data.data = payload
 * response.data.meta = pagination meta (list endpoints)
 */
export const adminApi = {
  /* ── User management ──────────────────────────────────────────── */

  /**
   * GET /admin/users
   * @param {{ role?, districtId?, blockId?, page?, limit? }} params
   */
  listUsers(params = {}) {
    return api.get('/admin/users', { params });
  },

  /**
   * GET /admin/users/:id
   * @param {string} id
   */
  getUserById(id) {
    return api.get(`/admin/users/${id}`);
  },

  /**
   * PATCH /admin/users/:id/role
   * @param {string} id
   * @param {{ role: string, districtId?: string, blockId?: string }} payload
   */
  updateUserRole(id, payload) {
    return api.patch(`/admin/users/${id}/role`, payload);
  },

  /**
   * PATCH /admin/users/:id/toggle-status
   * Toggles isActive boolean — no body required.
   * @param {string} id
   */
  toggleUserStatus(id) {
    return api.patch(`/admin/users/${id}/toggle-status`);
  },

  /* ── Audit logs ───────────────────────────────────────────────── */

  /**
   * GET /admin/audit-logs
   * @param {{ actorId?, module?, action?, targetId?, severity?, status?, page?, limit? }} params
   */
  listAuditLogs(params = {}) {
    return api.get('/admin/audit-logs', { params });
  },

  /* ── System health ────────────────────────────────────────────── */

  /**
   * GET /admin/health
   */
  getHealth() {
    return api.get('/admin/health');
  },
};
