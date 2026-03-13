import axiosInstance from './axios.instance';

/**
 * infoApi — wrappers for public informational endpoints.
 * These routes require authentication but no specific role.
 */
export const infoApi = {
  /** GET /info/emergency-contacts */
  getEmergencyContacts: () =>
    axiosInstance.get('/info/emergency-contacts'),

  /**
   * GET /safety-guidance?type=FLOOD&severity=MEDIUM&location=
   * @param {string} type      – FLOOD | FIRE | EARTHQUAKE | CYCLONE | etc.
   * @param {string} severity  – LOW | MEDIUM | HIGH | CRITICAL (default MEDIUM)
   * @param {string} location  – optional location context string
   */
  getSafetyGuidance: (type = 'FLOOD', severity = 'MEDIUM', location = '') =>
    axiosInstance.get('/safety-guidance', { params: { type, severity, location } }),

  /**
   * GET /relief-camps/public?district=&status=
   * @param {object} params
   */
  getPublicCamps: (params = {}) =>
    axiosInstance.get('/relief-camps/public', { params }),

  /**
   * GET /info/area-activity?district=Supaul
   * Returns 24h report count + surge level for a district.
   * @param {string} district
   */
  getAreaActivity: (district) =>
    axiosInstance.get('/info/area-activity', { params: { district } }),
};

/**
 * notificationApi — wrappers for the user's in-app notifications.
 */
export const notificationApi = {
  /** GET /notifications/my?limit=20 */
  getMy: (limit = 20) =>
    axiosInstance.get('/notifications/my', { params: { limit } }),

  /** PATCH /notifications/my/:id/read */
  markRead: (id) =>
    axiosInstance.patch(`/notifications/my/${id}/read`),

  /** PATCH /notifications/my/read-all */
  markAllRead: () =>
    axiosInstance.patch('/notifications/my/read-all'),
};

