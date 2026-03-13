import api from './axios.instance';

/**
 * resourceApi — wrapper for /resources/* endpoints.
 *
 * response.data.data = backend payload
 * response.data.meta = pagination meta (list only)
 */
export const resourceApi = {
  /**
   * GET /resources
   * FIELD_OFFICER+. Scoped by server jurisdiction.
   *
   * @param {object} params
   * @param {string}  [params.resourceType]
   * @param {string}  [params.district]
   * @param {string}  [params.block]
   * @param {string}  [params.status]
   * @param {string}  [params.alertLevel]  OK|WARNING|CRITICAL
   * @param {number}  [params.page=1]
   * @param {number}  [params.limit=20]
   */
  list(params = {}) {
    return api.get('/resources', { params });
  },

  /**
   * GET /resources/summary/:districtId
   * DISTRICT_OFFICER+. Aggregated by resourceType.
   *
   * @param {string} districtId  24-char ObjectId
   */
  getSummary(districtId) {
    return api.get(`/resources/summary/${districtId}`);
  },

  /**
   * GET /resources/:id
   * FIELD_OFFICER+. Full document incl. allocations & movementHistory.
   *
   * @param {string} id
   */
  getById(id) {
    return api.get(`/resources/${id}`);
  },

  /**
   * POST /resources
   * BLOCK_OFFICER+.
   *
   * @param {object} payload
   * @param {string}   payload.name
   * @param {string}   payload.type         BOAT | FOOD_PACKET | …
   * @param {number}   payload.totalQty     integer ≥ 1
   * @param {string}   [payload.unit]       unit | litre | kg | packet | …
   * @param {string}   [payload.condition]  GOOD | FAIR | DAMAGED
   * @param {string}   payload.districtId
   * @param {string}   [payload.blockId]
   */
  create(payload) {
    return api.post('/resources', payload);
  },

  /**
   * PATCH /resources/:id
   * BLOCK_OFFICER+.
   *
   * @param {string} id
   * @param {object} payload  name?, condition?, totalQty?, availableQty?
   */
  update(id, payload) {
    return api.patch(`/resources/${id}`, payload);
  },

  /**
   * POST /resources/:id/allocate
   * BLOCK_OFFICER+.
   *
   * @param {string} id
   * @param {object} payload
   * @param {string}   payload.disasterId  24-char ObjectId (required)
   * @param {string}   [payload.campId]    24-char ObjectId
   * @param {number}   payload.quantity    integer ≥ 1
   * @param {string}   [payload.note]
   */
  allocate(id, payload) {
    return api.post(`/resources/${id}/allocate`, payload);
  },

  /**
   * POST /resources/:id/deallocate
   * BLOCK_OFFICER+.
   *
   * @param {string} id
   * @param {object} payload
   * @param {string}   payload.allocationId  24-char ObjectId
   * @param {string}   [payload.note]
   */
  deallocate(id, payload) {
    return api.post(`/resources/${id}/deallocate`, payload);
  },

  /**
   * POST /resources/:id/transfer
   * DISTRICT_OFFICER+.
   *
   * @param {string} id
   * @param {object} payload
   * @param {string}   payload.toDistrict      Destination district name
   * @param {string}   [payload.toDistrictId]  24-char ObjectId
   * @param {number}   payload.quantity        integer ≥ 1
   * @param {string}   [payload.note]
   * @param {string}   [payload.destResourceId] 24-char ObjectId
   */
  transfer(id, payload) {
    return api.post(`/resources/${id}/transfer`, payload);
  },
};
