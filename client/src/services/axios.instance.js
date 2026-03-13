import axios from 'axios';
import { API_BASE_URL, TOKEN_KEY } from '@/utils/constants';
import { tokenUpdaterRef } from '@/context/AuthContext';

/**
 * axiosInstance — pre-configured Axios client for all BDIRS API calls.
 *
 * INTERCEPTORS
 * ────────────
 * REQUEST:
 *   Attaches `Authorization: Bearer <token>` from localStorage on every
 *   outgoing request.  Using localStorage (not a closure) means the
 *   interceptor always sends the most-recent token even after a silent
 *   refresh updated the token between requests.
 *
 * RESPONSE (401 handling):
 *   When the server returns 401, the interceptor:
 *     1. Calls POST /auth/refresh (backend reads httpOnly refresh cookie).
 *     2. Calls tokenUpdaterRef.current(newToken) to update AuthContext state.
 *     3. Retries the original failed request with the new token.
 *     4. If the refresh itself fails (expired refresh token / revoked),
 *        clears the token and redirects the user to /login.
 *
 * The `_retry` flag on the original request config prevents infinite loops
 * when the refresh endpoint itself returns 401.
 */

const axiosInstance = axios.create({
  baseURL:         API_BASE_URL,
  timeout:         15_000,
  withCredentials: true,    // include httpOnly refresh token cookie
  headers: {
    'Content-Type': 'application/json',
    'Accept':       'application/json',
  },
});

// ── Request interceptor — attach access token ─────────────────────────────
axiosInstance.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (err) => Promise.reject(err)
);

// ── Response interceptor — silent token refresh on 401 ───────────────────
let _isRefreshing         = false;
let _refreshSubscribers   = [];

/** Queue failed requests until the refresh completes. */
function subscribeTokenRefresh(cb) {
  _refreshSubscribers.push(cb);
}

/** Replay all queued requests with the new token. */
function notifyRefreshSubscribers(newToken) {
  _refreshSubscribers.forEach((cb) => cb(newToken));
  _refreshSubscribers = [];
}

axiosInstance.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;

    // Only attempt refresh on 401, and only once per request (_retry guard)
    if (error.response?.status !== 401 || original._retry) {
      return Promise.reject(error);
    }

    // Don't retry the refresh endpoint itself
    if (original.url?.includes('/auth/refresh') || original.url?.includes('/auth/login')) {
      return Promise.reject(error);
    }

    original._retry = true;

    if (_isRefreshing) {
      // Another request already triggered a refresh — queue this one
      return new Promise((resolve) => {
        subscribeTokenRefresh((newToken) => {
          original.headers.Authorization = `Bearer ${newToken}`;
          resolve(axiosInstance(original));
        });
      });
    }

    _isRefreshing = true;

    try {
      const { data } = await axiosInstance.post('/auth/refresh');
      const newToken = data?.data?.accessToken;

      if (!newToken) throw new Error('No access token in refresh response');

      // Update AuthContext and localStorage
      if (tokenUpdaterRef.current) {
        tokenUpdaterRef.current(newToken);
      } else {
        localStorage.setItem(TOKEN_KEY, newToken);
      }

      notifyRefreshSubscribers(newToken);

      // Retry original request
      original.headers.Authorization = `Bearer ${newToken}`;
      return axiosInstance(original);
    } catch (refreshErr) {
      // Refresh failed — clear auth and redirect
      notifyRefreshSubscribers(null);
      if (tokenUpdaterRef.current) tokenUpdaterRef.current(null);
      else localStorage.removeItem(TOKEN_KEY);

      // Hard redirect (outside React Router context here)
      window.location.href = '/login?session=expired';
      return Promise.reject(refreshErr);
    } finally {
      _isRefreshing = false;
    }
  }
);

export default axiosInstance;
