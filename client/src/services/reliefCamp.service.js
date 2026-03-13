import api from './axios.instance';

/**
 * reliefCampApi — wrapper for /relief-camps/* endpoints.
 *
 * response.data.data = backend payload
 * response.data.meta = pagination meta (list only)
 */
export const reliefCampApi = {
  /**
   * GET /relief-camps
   * FIELD_OFFICER+. Scoped by the server.
   *
   * @param {object} params
   * @param {string}  [params.districtId]
   * @param {string}  [params.blockId]
   * @param {string}  [params.status]     SETTING_UP|ACTIVE|FULL|INACTIVE|CLOSING|CLOSED
   * @param {string}  [params.disasterId]
   * @param {number}  [params.page=1]
   * @param {number}  [params.limit=20]
   */
  list(params = {}) {
    return api.get('/relief-camps', { params });
  },

  /**
   * GET /relief-camps/public
   * Any authenticated user — returns minimal fields.
   */
  listPublic(params = {}) {
    return api.get('/relief-camps/public', { params });
  },

  /**
   * GET /relief-camps/summary/:districtId
   * DISTRICT_OFFICER+. Aggregate capacity summary grouped by status.
   *
   * @param {string} districtId  24-char ObjectId
   */
  getCapacitySummary(districtId) {
    return api.get(`/relief-camps/summary/${districtId}`);
  },

  /**
   * GET /relief-camps/:id
   * FIELD_OFFICER+. Full document incl. occupants & needsLog.
   *
   * @param {string} id
   */
  getById(id) {
    return api.get(`/relief-camps/${id}`);
  },

  /**
   * POST /relief-camps
   * CAMP_MANAGER+.
   *
   * @param {object} payload
   * @param {string}   payload.name
   * @param {string}   payload.address
   * @param {string}   payload.blockId       24-char hex
   * @param {string}   payload.districtId    24-char hex
   * @param {string}   [payload.disasterId]  24-char hex
   * @param {number}   payload.totalCapacity
   * @param {number[]} [payload.coordinates] [longitude, latitude]
   * @param {object}   [payload.facilities]
   */
  create(payload) {
    return api.post('/relief-camps', payload);
  },

  /**
   * PATCH /relief-camps/:id
   * CAMP_MANAGER+. Update status, capacity, or facilities.
   *
   * @param {string} id
   * @param {object} payload  { status?, totalCapacity?, facilities? }
   */
  update(id, payload) {
    return api.patch(`/relief-camps/${id}`, payload);
  },

  /**
   * POST /relief-camps/:id/check-in
   * VOLUNTEER+.
   *
   * @param {string} id
   * @param {object} payload
   * @param {string}   payload.name
   * @param {number}   [payload.age]
   * @param {string}   [payload.gender]       MALE|FEMALE|OTHER
   * @param {string}   [payload.phone]
   * @param {string}   [payload.medicalNeeds]
   */
  checkIn(id, payload) {
    return api.post(`/relief-camps/${id}/check-in`, payload);
  },

  /**
   * PATCH /relief-camps/:id/occupants/:oid/check-out
   * VOLUNTEER+.
   *
   * @param {string} campId
   * @param {string} occupantId
   */
  checkOut(campId, occupantId) {
    return api.patch(`/relief-camps/${campId}/occupants/${occupantId}/check-out`);
  },

  /**
   * POST /relief-camps/:id/needs
   * CAMP_MANAGER+.
   *
   * @param {string} id
   * @param {object} payload
   * @param {number}   payload.food
   * @param {number}   payload.water
   * @param {number}   payload.medical
   * @param {string}   [payload.note]
   */
  logNeeds(id, payload) {
    return api.post(`/relief-camps/${id}/needs`, payload);
  },
};

export default reliefCampApi;
