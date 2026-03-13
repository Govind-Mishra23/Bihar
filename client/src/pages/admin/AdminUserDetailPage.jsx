import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  FiArrowLeft,
  FiShield,
  FiToggleLeft,
  FiToggleRight,
  FiSave,
  FiCheckCircle,
  FiXCircle,
  FiClock,
  FiMapPin,
  FiMail,
  FiPhone,
  FiUser,
  FiAlertTriangle,
} from "react-icons/fi";
import { adminApi } from "@/services/admin.service";
import Spinner from "@/components/ui/Spinner";
import { extractError, titleCase, formatDate } from "@/utils/formatters";
import { ROLES } from "@/utils/constants";

/* ── Helpers ───────────────────────────────────────────────────────── */
const ROLE_COLORS = {
  PUBLIC: "bg-gray-100 text-gray-700",
  VOLUNTEER: "bg-teal-100 text-teal-800",
  CAMP_MANAGER: "bg-cyan-100 text-cyan-800",
  FIELD_OFFICER: "bg-blue-100 text-blue-800",
  BLOCK_OFFICER: "bg-indigo-100 text-indigo-800",
  DISTRICT_OFFICER: "bg-purple-100 text-purple-800",
  STATE_ADMIN: "bg-rose-100 text-rose-800",
};

function RoleBadge({ role, large = false }) {
  const sz = large ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-[11px]";
  return (
    <span
      className={`inline-flex items-center rounded-full font-semibold ${sz} ${ROLE_COLORS[role] ?? "bg-gray-100 text-gray-700"}`}
    >
      {titleCase(role)}
    </span>
  );
}

function InfoRow({ label, children }) {
  return (
    <div className="flex items-start gap-3 py-2.5 border-b border-gray-50 last:border-0">
      <span className="w-36 shrink-0 text-xs font-medium text-gray-500">
        {label}
      </span>
      <span className="text-sm text-gray-800 flex-1">{children ?? "—"}</span>
    </div>
  );
}

const ASSIGNABLE_ROLES = [
  ROLES.PUBLIC,
  ROLES.VOLUNTEER,
  ROLES.CAMP_MANAGER,
  ROLES.FIELD_OFFICER,
  ROLES.BLOCK_OFFICER,
  ROLES.DISTRICT_OFFICER,
  // STATE_ADMIN intentionally excluded — backend rejects it too
];

/* ══════════════════════════════════════════════════════════════════════
   AdminUserDetailPage
   ══════════════════════════════════════════════════════════════════════ */
export default function AdminUserDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  /* role update form */
  const [newRole, setNewRole] = useState("");
  const [newDistrictId, setNewDistrictId] = useState("");
  const [newBlockId, setNewBlockId] = useState("");
  const [roleSubmitting, setRoleSubmitting] = useState(false);
  const [roleError, setRoleError] = useState("");
  const [roleSuccess, setRoleSuccess] = useState("");

  /* status toggle */
  const [toggling, setToggling] = useState(false);
  const [toggleMsg, setToggleMsg] = useState("");

  const fetchUser = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await adminApi.getUserById(id);
      const u = res.data?.data ?? res.data;
      setUser(u);
      setNewRole(u.role ?? "");
      setNewDistrictId(u.districtId ?? "");
      setNewBlockId(u.blockId ?? "");
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchUser();
  }, [fetchUser]);

  /* ── Role update ─────────────────────────────────────────────── */
  async function handleRoleUpdate(e) {
    e.preventDefault();
    setRoleSubmitting(true);
    setRoleError("");
    setRoleSuccess("");
    try {
      const payload = { role: newRole };
      if (newDistrictId) payload.districtId = newDistrictId;
      if (newBlockId) payload.blockId = newBlockId;
      const res = await adminApi.updateUserRole(id, payload);
      const updated = res.data?.data ?? res.data;
      setUser((prev) => ({ ...prev, ...updated }));
      setRoleSuccess(`Role updated to ${titleCase(newRole)}`);
      setTimeout(() => setRoleSuccess(""), 3000);
    } catch (err) {
      setRoleError(extractError(err));
    } finally {
      setRoleSubmitting(false);
    }
  }

  /* ── Status toggle ───────────────────────────────────────────── */
  async function handleToggleStatus() {
    setToggling(true);
    setToggleMsg("");
    try {
      const res = await adminApi.toggleUserStatus(id);
      const result = res.data?.data ?? res.data;
      setUser((prev) => ({ ...prev, isActive: result.isActive }));
      setToggleMsg(result.isActive ? "User activated." : "User suspended.");
      setTimeout(() => setToggleMsg(""), 3000);
    } catch (err) {
      setToggleMsg(extractError(err));
    } finally {
      setToggling(false);
    }
  }

  /* ── Render ──────────────────────────────────────────────────── */
  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  if (error || !user) {
    return (
      <div className="page-container">
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {error || "User not found."}
        </p>
        <button
          onClick={() => navigate("/admin/users")}
          className="btn mt-3 text-sm"
        >
          ← Back to Users
        </button>
      </div>
    );
  }

  return (
    <div className="page-container space-y-6">
      {/* ── Header ─────────────────────────────────────────────── */}
      <div>
        <button
          onClick={() => navigate("/admin/users")}
          className="mb-2 flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800 transition-colors"
        >
          <FiArrowLeft className="h-3 w-3" /> Back to Users
        </button>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-xl font-bold text-brand-700">
              {user.name?.[0]?.toUpperCase() ?? "?"}
            </span>
            <div>
              <h1 className="text-xl font-bold text-gray-900">{user.name}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <RoleBadge role={user.role} large />
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${user.isActive ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}
                >
                  <span
                    className={`status-dot ${user.isActive ? "bg-green-500" : "bg-red-400"}`}
                  />
                  {user.isActive ? "Active" : "Suspended"}
                </span>
              </div>
            </div>
          </div>

          {/* Toggle button */}
          <button
            onClick={handleToggleStatus}
            disabled={toggling}
            className={`btn flex items-center gap-1.5 text-sm ${user.isActive ? "border-red-300 text-red-600 hover:bg-red-50" : "border-green-300 text-green-700 hover:bg-green-50"}`}
          >
            {toggling ? (
              <Spinner size="sm" />
            ) : user.isActive ? (
              <>
                <FiUserX className="h-4 w-4" /> Suspend User
              </>
            ) : (
              <>
                <FiCheckCircle className="h-4 w-4" /> Activate User
              </>
            )}
          </button>
        </div>
        {toggleMsg && (
          <p className="mt-2 text-xs text-green-700">{toggleMsg}</p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* ── Left: user details ────────────────────────────────── */}
        <div className="lg:col-span-2 space-y-6">
          {/* Profile */}
          <div className="card">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-700">
              <FiUser className="h-4 w-4" /> Profile
            </h2>
            <InfoRow label="Full Name">{user.name}</InfoRow>
            <InfoRow label="Email">
              <span className="flex items-center gap-1.5">
                <FiMail className="h-3.5 w-3.5 text-gray-400" /> {user.email}
              </span>
            </InfoRow>
            <InfoRow label="Phone">
              {user.phone ? (
                <span className="flex items-center gap-1.5">
                  <FiPhone className="h-3.5 w-3.5 text-gray-400" />
                  {user.phone}
                </span>
              ) : (
                "—"
              )}
            </InfoRow>
            <InfoRow label="Designation">{user.designation}</InfoRow>
            <InfoRow label="Department">{user.department}</InfoRow>
            <InfoRow label="District">
              {user.district ? (
                <span className="flex items-center gap-1.5">
                  <FiMapPin className="h-3.5 w-3.5 text-gray-400" />
                  {user.district}
                </span>
              ) : (
                "—"
              )}
            </InfoRow>
            <InfoRow label="Block">{user.block ?? "—"}</InfoRow>
            <InfoRow label="Email Verified">
              {user.isEmailVerified ? (
                <span className="flex items-center gap-1 text-green-700">
                  <FiCheckCircle className="h-3.5 w-3.5" /> Yes
                </span>
              ) : (
                <span className="flex items-center gap-1 text-red-600">
                  <FiXCircle className="h-3.5 w-3.5" /> No
                </span>
              )}
            </InfoRow>
            <InfoRow label="Last Login">
              <span className="flex items-center gap-1.5">
                <FiClock className="h-3.5 w-3.5 text-gray-400" />
                {user.lastLoginAt ? formatDate(user.lastLoginAt) : "Never"}
              </span>
            </InfoRow>
            <InfoRow label="Joined">
              {formatDate(user.createdAt, "date")}
            </InfoRow>
          </div>

          {/* Assignment history */}
          {user.assignmentHistory?.length > 0 && (
            <div className="card">
              <h2 className="mb-3 text-sm font-semibold text-gray-700">
                Assignment History
              </h2>
              <div className="space-y-2">
                {[...user.assignmentHistory].reverse().map((entry, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-3 rounded-lg bg-gray-50 p-3 text-xs"
                  >
                    <FiShield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-400" />
                    <div>
                      <span className="font-medium text-gray-800">
                        {titleCase(entry.role)}
                      </span>
                      {entry.reason && (
                        <p className="mt-0.5 text-gray-500">{entry.reason}</p>
                      )}
                      <p className="mt-0.5 text-gray-400">
                        {formatDate(entry.assignedAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Volunteer skills */}
          {user.skills?.length > 0 && (
            <div className="card">
              <h2 className="mb-3 text-sm font-semibold text-gray-700">
                Volunteer Skills
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {user.skills.map((skill) => (
                  <span
                    key={skill}
                    className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs text-blue-700"
                  >
                    {titleCase(skill)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ── Right: actions ────────────────────────────────────── */}
        <div className="space-y-4">
          {/* Update Role */}
          <form onSubmit={handleRoleUpdate} className="card space-y-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-700">
              <FiShield className="h-4 w-4 text-brand-500" /> Change Role &
              Jurisdiction
            </h2>

            {user.role === ROLES.STATE_ADMIN && (
              <p className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
                <FiAlertTriangle className="h-3.5 w-3.5 shrink-0" />
                STATE_ADMIN role cannot be reassigned via this UI.
              </p>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Role
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  className="input w-full text-sm"
                  disabled={user.role === ROLES.STATE_ADMIN}
                >
                  {ASSIGNABLE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {titleCase(r)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  District ID <span className="text-gray-400">(ObjectId)</span>
                </label>
                <input
                  value={newDistrictId}
                  onChange={(e) => setNewDistrictId(e.target.value)}
                  placeholder="24-char ObjectId"
                  className="input w-full text-sm"
                  disabled={user.role === ROLES.STATE_ADMIN}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  Block ID <span className="text-gray-400">(optional)</span>
                </label>
                <input
                  value={newBlockId}
                  onChange={(e) => setNewBlockId(e.target.value)}
                  placeholder="24-char ObjectId (optional)"
                  className="input w-full text-sm"
                  disabled={user.role === ROLES.STATE_ADMIN}
                />
              </div>
            </div>

            {roleError && (
              <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">
                {roleError}
              </p>
            )}
            {roleSuccess && (
              <p className="rounded bg-green-50 px-3 py-2 text-xs text-green-700">
                {roleSuccess}
              </p>
            )}

            <button
              type="submit"
              disabled={roleSubmitting || user.role === ROLES.STATE_ADMIN}
              className="btn-primary flex w-full items-center justify-center gap-1.5 text-sm disabled:opacity-50"
            >
              {roleSubmitting ? (
                <Spinner size="sm" />
              ) : (
                <FiSave className="h-4 w-4" />
              )}
              Save Role
            </button>
          </form>

          {/* Audit log shortcut */}
          <div className="card">
            <h2 className="mb-2 text-sm font-semibold text-gray-700">
              Related Logs
            </h2>
            <Link
              to={`/admin/audit-logs?actorId=${user._id}`}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-medium text-brand-700 hover:bg-brand-100 transition-colors"
            >
              View Audit Logs for this User →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
