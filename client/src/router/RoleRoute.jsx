import { Navigate, Outlet } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import Spinner from "@/components/ui/Spinner";

/**
 * Extends ProtectedRoute with a role check.
 *
 * Usage:
 *   <Route element={<RoleRoute allowedRoles={["state_admin"]} />}>
 *     <Route path="/admin" element={<AdminPage />} />
 *   </Route>
 */
export default function RoleRoute({ allowedRoles = [] }) {
  const { isAuthenticated, loading, user } = useAuth();

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-100">
        <Spinner size="lg" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (!allowedRoles.includes(user?.role)) {
    return <Navigate to="/unauthorized" replace />;
  }

  return <Outlet />;
}
