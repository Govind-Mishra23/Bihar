import axiosInstance from './axios.instance';

/**
 * reportApi — wrapper for /reports/* endpoints.
 *
 * All params are passed through to Axios; all methods return the full
 * Axios response (response.data.data = the backend payload).
 */
export const reportApi = {
  /**
   * GET /reports
   * Fetch the paginated report list (scoped by the server to the calling
   * user's jurisdiction).
   *
   * @param  {object} params  URL query params
   * @param  {string}  [params.district]
   * @param  {string}  [params.status]     PENDING | VERIFIED | ACTIONED | …
   * @param  {string}  [params.severity]   LOW | MEDIUM | HIGH | CRITICAL
   * @param  {string}  [params.disasterType]
   * @param  {number}  [params.page=1]
   * @param  {number}  [params.limit=25]
   * @param  {string}  [params.sort='-createdAt']
   */
  list: (params = {}) =>
    axiosInstance.get('/reports', { params }),

  /**
   * GET /reports/:id
   * @param  {string} id
   */
  getById: (id) =>
    axiosInstance.get(`/reports/${id}`),

  /**
   * POST /reports
   * Submit a new disaster report.
   *
   * @param  {object} payload
   * @param  {string}   payload.disasterType
   * @param  {string}   payload.rawText
   * @param  {string}   payload.severity        default: 'MEDIUM'
   * @param  {string}   payload.district
   * @param  {string}   payload.block
   * @param  {object}   payload.geoLocation     GeoJSON Point
   * @param  {number[]}   payload.geoLocation.coordinates  [lng, lat]
   */
  submit: (payload) =>
    axiosInstance.post('/reports', payload),

  /**
   * PATCH /reports/:id/status
   * Update report status (BLOCK_OFFICER and above).
   *
   * @param  {string}  id
   * @param  {object}  payload
   * @param  {string}  payload.status   VERIFIED | ACTIONED | REJECTED | …
   * @param  {string}  [payload.note]
   */
  updateStatus: (id, payload) =>
    axiosInstance.patch(`/reports/${id}/status`, payload),

  /**
   * PATCH /reports/:id/assign
   * Assign a report to a field officer.
   *
   * @param  {string}  id
   * @param  {object}  payload
   * @param  {string}  payload.officerId
   */
  assign: (id, payload) =>
    axiosInstance.patch(`/reports/${id}/assign`, payload),

  /**
   * GET /reports/nearby
   * Active reports within a radius from a coordinate point.
   *
   * @param  {object} params
   * @param  {number}   params.lat        centre latitude  (required)
   * @param  {number}   params.lng        centre longitude (required)
   * @param  {number}   [params.radiusKm=10]  search radius (0.1 – 100)
   * @param  {string}   [params.severity]     filter to single tier
   * @param  {number}   [params.limit=50]     max results
   */
  nearby: (params = {}) =>
    axiosInstance.get('/reports/nearby', { params }),
};
