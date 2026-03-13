import axiosInstance from './axios.instance';

/**
 * authApi — wrapper for /auth/* endpoints.
 *
 * All methods return the full Axios response so callers can access
 * response.data.data (the backend's ApiResponse envelope).
 */
export const authApi = {
  /**
   * POST /auth/login
   * @param  {{ email: string, password: string }} credentials
   */
  login: (credentials) =>
    axiosInstance.post('/auth/login', credentials),

  /**
   * POST /auth/register
   * @param  {object} payload
   */
  register: (payload) =>
    axiosInstance.post('/auth/register', payload),

  /**
   * GET /auth/me
   * Returns the currently authenticated user.
   */
  getMe: () =>
    axiosInstance.get('/auth/me'),

  /**
   * POST /auth/refresh
   * Exchanges the httpOnly refresh cookie for a new access token.
   * Called automatically by the Axios interceptor — generally not
   * needed directly by application code.
   */
  refreshToken: () =>
    axiosInstance.post('/auth/refresh'),

  /**
   * POST /auth/logout
   * Invalidates the server-side refresh token.
   */
  logout: () =>
    axiosInstance.post('/auth/logout'),

  /**
   * POST /auth/forgot-password
   * Always returns 200 with a generic message (anti-enumeration).
   * @param  {string} email
   */
  forgotPassword: (email) =>
    axiosInstance.post('/auth/forgot-password', { email }),

  /**
   * POST /auth/reset-password
   * @param  {{ token: string, newPassword: string }} payload
   */
  resetPassword: (payload) =>
    axiosInstance.post('/auth/reset-password', payload),

  /**
   * PATCH /auth/change-password
   * @param  {{ currentPassword: string, newPassword: string }} payload
   * Side-effect: nulls refreshToken on server → invalidates all other sessions.
   */
  changePassword: (payload) =>
    axiosInstance.patch('/auth/change-password', payload),
};
