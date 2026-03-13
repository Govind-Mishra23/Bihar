import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContext';

/**
 * useAuth — consume the AuthContext.
 *
 * Throws a helpful error if called outside <AuthProvider> so mistakes are
 * caught early in development rather than producing a mysterious null error.
 *
 * @returns {import('@/context/AuthContext').AuthContextValue}
 *
 * @example
 * const { user, isAuthenticated, logout } = useAuth();
 */
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be called inside <AuthProvider>');
  }
  return ctx;
}

export default useAuth;
