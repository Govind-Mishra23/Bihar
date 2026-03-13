import { useState, useEffect, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  FiUsers,
  FiSearch,
  FiFilter,
  FiChevronLeft,
  FiChevronRight,
  FiCheckCircle,
  FiXCircle,
  FiUserCheck,
  FiUserX,
  FiEye,
} from "react-icons/fi";
import { adminApi } from "@/services/admin.service";
import Spinner from "@/components/ui/Spinner";
import { extractError, titleCase, formatDate } from "@/utils/formatters";
import { ROLES } from "@/utils/constants";

/* ── Role badge colour map ─────────────────────────────────────────── */
const ROLE_COLORS = {
  PUBLIC: "bg-gray-100 text-gray-700",
  VOLUNTEER: "bg-teal-100 text-teal-800",
  CAMP_MANAGER: "bg-cyan-100 text-cyan-800",
  FIELD_OFFICER: "bg-blue-100 text-blue-800",
  BLOCK_OFFICER: "bg-indigo-100 text-indigo-800",
  DISTRICT_OFFICER: "bg-purple-100 text-purple-800",
  STATE_ADMIN: "bg-rose-100 text-rose-800",
};

function RoleBadge({ role }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${ROLE_COLORS[role] ?? "bg-gray-100 text-gray-700"}`}
    >
      {titleCase(role)}
    </span>
  );
}

function StatusDot({ active }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs ${active ? "text-green-700" : "text-red-600"}`}
    >
      <span
        className={`status-dot ${active ? "bg-green-500" : "bg-red-400"}`}
      />
      {active ? "Active" : "Suspended"}
    </span>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   AdminUsersPage
   ══════════════════════════════════════════════════════════════════════ */
export default function AdminUsersPage() {
  const navigate = useNavigate();

  const [users, setUsers] = useState([]);
  const [meta, setMeta] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  /* filters */
  const [role, setRole] = useState("");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = { page, limit: 20 };
      if (role) params.role = role;
      if (search) params.search = search; // backend may not support text search yet — passed anyway
      const res = await adminApi.listUsers(params);
      setUsers(res.data?.data ?? []);
      setMeta(
        res.data?.meta ?? { page: 1, limit: 20, total: 0, totalPages: 1 },
      );
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, [role, search, page]);

  useEffect(() => {
    setPage(1);
  }, [role, search]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    setSearch(searchInput.trim());
  }

  const ALL_ROLES = [
    ROLES.PUBLIC,
    ROLES.VOLUNTEER,
    ROLES.CAMP_MANAGER,
    ROLES.FIELD_OFFICER,
    ROLES.BLOCK_OFFICER,
    ROLES.DISTRICT_OFFICER,
    ROLES.STATE_ADMIN,
  ];

  return (
    <div className="page-container space-y-5">
      {/* ── Header ─────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FiUsers className="h-5 w-5 text-brand-600" />
          <h1 className="text-xl font-bold text-gray-900">User Management</h1>
          {meta.total > 0 && (
            <span className="ml-1 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-700">
              {meta.total}
            </span>
          )}
        </div>
      </div>

      {/* ── Filters ────────────────────────────────────────────── */}
      <div className="card flex flex-wrap items-center gap-3 p-3">
        {/* Search */}
        <form
          onSubmit={handleSearchSubmit}
          className="flex items-center gap-1.5"
        >
          <div className="relative">
            <FiSearch className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search name / email"
              className="input h-8 pl-8 text-xs w-52"
            />
          </div>
          <button type="submit" className="btn h-8 px-3 text-xs">
            Search
          </button>
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setSearchInput("");
              }}
              className="text-xs text-gray-400 hover:text-gray-700"
            >
              Clear
            </button>
          )}
        </form>

        {/* Role filter */}
        <div className="flex items-center gap-1.5">
          <FiFilter className="h-3.5 w-3.5 text-gray-400" />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="input h-8 text-xs"
          >
            <option value="">All Roles</option>
            {ALL_ROLES.map((r) => (
              <option key={r} value={r}>
                {titleCase(r)}
              </option>
            ))}
          </select>
        </div>

        <button onClick={fetchUsers} className="btn h-8 px-3 text-xs ml-auto">
          Refresh
        </button>
      </div>

      {/* ── Error ──────────────────────────────────────────────── */}
      {error && (
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {/* ── Table ──────────────────────────────────────────────── */}
      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Spinner size="lg" />
        </div>
      ) : users.length === 0 ? (
        <div className="card py-12 text-center text-sm text-gray-400">
          No users found.
        </div>
      ) : (
        <div className="card overflow-hidden p-0">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Name
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Email / Phone
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Role
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  District
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Status
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Joined
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {users.map((u) => (
                <tr
                  key={u._id}
                  className="cursor-pointer hover:bg-gray-50 transition-colors"
                  onClick={() => navigate(`/admin/users/${u._id}`)}
                >
                  <td className="px-5 py-3 font-medium text-gray-900">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                        {u.name?.[0]?.toUpperCase() ?? "?"}
                      </span>
                      <span>{u.name}</span>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-gray-600">
                    <div className="text-xs">{u.email}</div>
                    {u.phone && (
                      <div className="text-[11px] text-gray-400">{u.phone}</div>
                    )}
                  </td>
                  <td className="px-5 py-3">
                    <RoleBadge role={u.role} />
                  </td>
                  <td className="px-5 py-3 text-xs text-gray-600">
                    {u.district ?? "—"}
                  </td>
                  <td className="px-5 py-3">
                    <StatusDot active={u.isActive} />
                  </td>
                  <td className="px-5 py-3 text-xs text-gray-500 tabular-nums">
                    {formatDate(u.createdAt, "date")}
                  </td>
                  <td
                    className="px-5 py-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Link
                      to={`/admin/users/${u._id}`}
                      className="inline-flex items-center gap-1 text-xs text-brand-600 hover:text-brand-800"
                    >
                      <FiEye className="h-3.5 w-3.5" /> View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Pagination ─────────────────────────────────────────── */}
      {meta.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-gray-500">
          <span>
            Showing {(meta.page - 1) * meta.limit + 1}–
            {Math.min(meta.page * meta.limit, meta.total)} of {meta.total}
          </span>
          <div className="flex items-center gap-1">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="btn h-7 w-7 p-0 disabled:opacity-40"
            >
              <FiChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-2 tabular-nums">
              {page} / {meta.totalPages}
            </span>
            <button
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="btn h-7 w-7 p-0 disabled:opacity-40"
            >
              <FiChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
