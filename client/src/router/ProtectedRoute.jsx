import { Navigate, Outlet, useLocation } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import Spinner from "@/components/ui/Spinner";

/**
 * Wraps any set of routes that require authentication.
 * Shows a full-page spinner while auth is bootstrapping (avoids flash to /login).
 * Stores the attempted URL in location state so LoginPage can redirect back.
 */
export default function ProtectedRoute() {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-100">
        <Spinner size="lg" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}
