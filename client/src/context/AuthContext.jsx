import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";
import { authApi } from "@/services/auth.service";
import { TOKEN_KEY } from "@/utils/constants";

/**
 * AuthContext
 * ──────────────────────────────────────────────────────────────────────────
 * Single source of truth for authentication state across the application.
 *
 * WHAT IT MANAGES
 * ───────────────
 * • accessToken  — JWT stored in memory (via state) AND in localStorage as
 *                  a fallback for hard-refreshes.  Intentionally NOT using
 *                  an httpOnly cookie because we need the token client-side
 *                  for the Socket.io handshake.
 * • user         — lean user object returned by the backend login / getMe
 *                  endpoint: { _id, name, email, role, districtId, blockId }
 * • loading      — true while the bootstrap getMe call is in flight
 *                  (prevents a flash of the login page on hard refresh)
 *
 * TOKEN REFRESH
 * ─────────────
 * The refresh token lives in an httpOnly cookie (set by the backend).
 * The Axios interceptor in axios.instance.js calls /auth/refresh on 401,
 * and then calls AuthContext.setToken() to update in-memory state.
 * We expose setToken via a ref so the interceptor can call it without
 * creating a circular dependency on the context.
 *
 * USAGE
 * ─────
 * import { useAuth } from '@/hooks/useAuth';
 * const { user, login, logout, isAuthenticated } = useAuth();
 */
export const AuthContext = createContext(null);

/**
 * A ref that holds the most recent setToken function.
 * The Axios interceptor imports this ref to update the token after a
 * silent refresh without importing the context directly (avoids circular deps).
 */
export const tokenUpdaterRef = { current: null };

export function AuthProvider({ children }) {
  const navigate = useNavigate();

  // ── State ────────────────────────────────────────────────────────────────
  const [token, setTokenState] = useState(() =>
    localStorage.getItem(TOKEN_KEY),
  );
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // ── Internal helpers ─────────────────────────────────────────────────────

  /** Persist token to both state and localStorage. */
  const setToken = useCallback((newToken) => {
    if (newToken) {
      localStorage.setItem(TOKEN_KEY, newToken);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
    setTokenState(newToken);
  }, []);

  // Expose setToken via ref so the Axios interceptor can call it
  tokenUpdaterRef.current = setToken;

  // ── Bootstrap: rehydrate user from stored token on mount ─────────────────
  useEffect(() => {
    const stored = localStorage.getItem(TOKEN_KEY);
    if (!stored) {
      setLoading(false);
      return;
    }

    authApi
      .getMe()
      .then(({ data }) => {
        setUser(data.data);
        setTokenState(stored);
      })
      .catch(() => {
        // Token is invalid or expired — clear everything
        localStorage.removeItem(TOKEN_KEY);
        setTokenState(null);
      })
      .finally(() => setLoading(false));
  }, []); // run once on mount

  // ── Public API ───────────────────────────────────────────────────────────

  /**
   * Log in with email + password.
   * On success: stores token, sets user, navigates to dashboard.
   *
   * @throws {Error}  Re-throws API errors so the LoginPage can display them.
   */
  const login = useCallback(
    async (credentials) => {
      const { data } = await authApi.login(credentials);
      const { accessToken, user: loggedInUser } = data.data;
      setToken(accessToken);
      setUser(loggedInUser);
      return loggedInUser;
    },
    [setToken],
  );

  /**
   * Log out.
   * Calls the backend to invalidate the refresh token cookie, then clears
   * all local auth state and redirects to /login.
   */
  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Even if the backend call fails, clear local state
    } finally {
      setToken(null);
      setUser(null);
      navigate("/login", { replace: true });
    }
  }, [setToken, navigate]);

  // ── Derived values ────────────────────────────────────────────────────────
  const isAuthenticated = Boolean(token && user);

  /**
   * Check if the current user has at least one of the given roles.
   * @param  {string|string[]} roles
   * @returns {boolean}
   */
  const hasRole = useCallback(
    (roles) => {
      if (!user) return false;
      const list = Array.isArray(roles) ? roles : [roles];
      return list.includes(user.role);
    },
    [user],
  );

  const value = useMemo(
    () => ({
      user,
      token,
      loading,
      isAuthenticated,
      login,
      logout,
      hasRole,
      setUser,
      setToken,
    }),
    [user, token, loading, isAuthenticated, login, logout, hasRole, setToken],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
