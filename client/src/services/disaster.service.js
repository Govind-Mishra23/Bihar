import api from './axios.instance';

/**
 * disasterApi — wrapper for /disasters/* endpoints.
 *
 * All methods return the full Axios response:
 *   response.data.data  = the backend payload
 *   response.data.meta  = pagination meta (for list)
 */
export const disasterApi = {
  /**
   * GET /disasters
   * Scoped to the calling user's jurisdiction by the server.
   *
   * @param {object} params
   * @param {string}  [params.type]
   * @param {string}  [params.severity]
   * @param {string}  [params.status]
   * @param {string}  [params.districtId]
   * @param {string}  [params.blockId]
   * @param {number}  [params.page=1]
   * @param {number}  [params.limit=20]
   * @param {string}  [params.sortBy='createdAt']
   * @param {string}  [params.order='desc']
   */
  list(params = {}) {
    return api.get('/disasters', { params });
  },

  /**
   * GET /disasters/summary
   * Scoped aggregate counts by status/severity.
   */
  getSummary() {
    return api.get('/disasters/summary');
  },

  /**
   * GET /disasters/:id
   * @param {string} id  MongoDB ObjectId
   */
  getById(id) {
    return api.get(`/disasters/${id}`);
  },

  /**
   * POST /disasters
   * Any authenticated user (VOLUNTEER+) may report a disaster.
   *
   * @param {object} payload
   * @param {string}   payload.title
   * @param {string}   payload.description
   * @param {string}   payload.type        — FLOOD | EARTHQUAKE | CYCLONE | …
   * @param {string}   [payload.severity]  — LOW | MODERATE | HIGH | CRITICAL
   * @param {object}   payload.location
   * @param {number[]}   payload.location.coordinates  — [longitude, latitude]
   * @param {string}     [payload.location.address]
   * @param {string}     [payload.location.village]
   * @param {string}     [payload.location.panchayat]
   * @param {string}     payload.location.blockId
   * @param {string}     payload.location.districtId
   * @param {object}   [payload.casualties]
   * @param {number}     [payload.casualties.dead]
   * @param {number}     [payload.casualties.injured]
   * @param {number}     [payload.casualties.missing]
   * @param {number}     [payload.casualties.displaced]
   */
  create(payload) {
    return api.post('/disasters', payload);
  },

  /**
   * POST /disasters/:id/field-update
   * FIELD_OFFICER+ only.
   *
   * @param {string} id
   * @param {string} note  — 5–1000 characters
   */
  addFieldUpdate(id, note) {
    return api.post(`/disasters/${id}/field-update`, { note });
  },

  /**
   * PATCH /disasters/:id/status
   * BLOCK_OFFICER+ only.
   *
   * @param {string} id
   * @param {object} payload
   * @param {string}   payload.status  — DRAFT | ACTIVE | ESCALATED | CONTAINED | CLOSED
   * @param {string}   [payload.note]
   */
  updateStatus(id, payload) {
    return api.patch(`/disasters/${id}/status`, payload);
  },
};

export default disasterApi;
