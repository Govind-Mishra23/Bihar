import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { reliefCampApi } from "@/services/reliefCamp.service";
import Spinner from "@/components/ui/Spinner";
import { extractError, titleCase, formatDate } from "@/utils/formatters";
import { ROLES, hasMinimumRole } from "@/utils/constants";

/* ── Colour helpers ─────────────────────────────────────────────────── */
function campStatusCls(status) {
  const map = {
    SETTING_UP: {
      bg: "bg-gray-100",
      text: "text-gray-700",
      dot: "bg-gray-400",
    },
    ACTIVE: { bg: "bg-green-100", text: "text-green-800", dot: "bg-green-500" },
    FULL: { bg: "bg-red-100", text: "text-red-800", dot: "bg-red-500" },
    INACTIVE: {
      bg: "bg-slate-100",
      text: "text-slate-700",
      dot: "bg-slate-400",
    },
    CLOSING: {
      bg: "bg-orange-100",
      text: "text-orange-800",
      dot: "bg-orange-500",
    },
    CLOSED: { bg: "bg-slate-100", text: "text-slate-600", dot: "bg-slate-300" },
  };
  return (
    map[status] ?? {
      bg: "bg-gray-100",
      text: "text-gray-700",
      dot: "bg-gray-400",
    }
  );
}

const CAMP_STATUS_OPTIONS = [
  "SETTING_UP",
  "ACTIVE",
  "FULL",
  "INACTIVE",
  "CLOSING",
  "CLOSED",
];

/* ── Shared UI atoms ────────────────────────────────────────────────── */
function StatusBadge({ status, large = false }) {
  const cls = campStatusCls(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-medium ${
        large ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-xs"
      } ${cls.bg} ${cls.text}`}
    >
      <span className={`status-dot ${cls.dot}`} />
      {titleCase(status)}
    </span>
  );
}

function OccupancyBar({ current, total }) {
  const pct = total > 0 ? Math.min(100, (current / total) * 100) : 0;
  const barCls =
    pct >= 100
      ? "bg-red-500"
      : pct >= 80
        ? "bg-orange-500"
        : pct >= 60
          ? "bg-amber-500"
          : "bg-green-500";
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-32 overflow-hidden rounded-full bg-gray-200">
        <div
          className={`h-full rounded-full transition-all ${barCls}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-sm tabular-nums text-gray-600">
        {current}/{total}
        <span className="ml-1 text-xs text-gray-400">({Math.round(pct)}%)</span>
      </span>
    </div>
  );
}

function InfoRow({ label, value }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-gray-100 py-2 last:border-0">
      <dt className="min-w-[140px] text-xs font-medium text-gray-500">
        {label}
      </dt>
      <dd className="text-right text-sm text-gray-800">{value ?? "—"}</dd>
    </div>
  );
}

function SectionCard({ title, children }) {
  return (
    <div className="card">
      {title && (
        <h3 className="mb-4 text-sm font-semibold text-gray-700 uppercase tracking-wide">
          {title}
        </h3>
      )}
      {children}
    </div>
  );
}

/* ── Facility checklist ─────────────────────────────────────────────── */
const FACILITY_LABELS = {
  hasWater: "Drinking Water",
  hasFood: "Food Supply",
  hasMedical: "Medical Aid",
  hasSanitation: "Sanitation",
  hasPower: "Power/Electricity",
  hasInternet: "Internet",
  hasChildCare: "Child Care",
  hasWheelchairAccess: "Wheelchair Access",
};

function FacilitiesGrid({ facilities = {} }) {
  return (
    <ul className="grid grid-cols-2 gap-1.5">
      {Object.entries(FACILITY_LABELS).map(([key, label]) => {
        const enabled = !!facilities[key];
        return (
          <li key={key} className="flex items-center gap-1.5 text-xs">
            <span
              className={`inline-block h-4 w-4 shrink-0 rounded-full text-center leading-4 text-[10px] font-bold ${
                enabled
                  ? "bg-green-100 text-green-700"
                  : "bg-gray-100 text-gray-400"
              }`}
            >
              {enabled ? "✓" : "✕"}
            </span>
            <span className={enabled ? "text-gray-700" : "text-gray-400"}>
              {label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/* ── Check-in form ──────────────────────────────────────────────────── */
function CheckInForm({ campId, onSuccess }) {
  const [form, setForm] = useState({
    name: "",
    age: "",
    gender: "",
    phone: "",
    medicalNeeds: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const set = (field) => (e) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (form.name.trim().length < 2) {
      setError("Name must be at least 2 characters.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const payload = { name: form.name.trim() };
      if (form.age) payload.age = Number(form.age);
      if (form.gender) payload.gender = form.gender;
      if (form.phone.trim()) payload.phone = form.phone.trim();
      if (form.medicalNeeds.trim())
        payload.medicalNeeds = form.medicalNeeds.trim();

      await reliefCampApi.checkIn(campId, payload);
      setForm({ name: "", age: "", gender: "", phone: "", medicalNeeds: "" });
      onSuccess();
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Full Name <span className="text-red-500">*</span>
          </label>
          <input
            required
            value={form.name}
            onChange={set("name")}
            placeholder="Occupant name"
            className="input w-full"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Age
          </label>
          <input
            type="number"
            min={0}
            max={120}
            value={form.age}
            onChange={set("age")}
            placeholder="e.g. 35"
            className="input w-full"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Gender
          </label>
          <select
            value={form.gender}
            onChange={set("gender")}
            className="input w-full"
          >
            <option value="">Not specified</option>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
            <option value="OTHER">Other</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Phone
          </label>
          <input
            type="tel"
            value={form.phone}
            onChange={set("phone")}
            placeholder="10-digit number"
            className="input w-full"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Medical Needs
          </label>
          <input
            value={form.medicalNeeds}
            onChange={set("medicalNeeds")}
            placeholder="e.g. Diabetic"
            className="input w-full"
          />
        </div>
      </div>
      <button
        type="submit"
        disabled={submitting}
        className="btn-primary w-full"
      >
        {submitting ? "Checking In…" : "Check In Occupant"}
      </button>
    </form>
  );
}

/* ── Log Needs form ─────────────────────────────────────────────────── */
function LogNeedsForm({ campId, onSuccess }) {
  const [form, setForm] = useState({
    food: "",
    water: "",
    medical: "",
    note: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const set = (field) => (e) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const food = Number(form.food);
    const water = Number(form.water);
    const medical = Number(form.medical);
    if (
      isNaN(food) ||
      food < 0 ||
      isNaN(water) ||
      water < 0 ||
      isNaN(medical) ||
      medical < 0
    ) {
      setError("Food, water, and medical values must be 0 or more.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const payload = { food, water, medical };
      if (form.note.trim()) payload.note = form.note.trim();
      await reliefCampApi.logNeeds(campId, payload);
      setForm({ food: "", water: "", medical: "", note: "" });
      onSuccess();
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      )}
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Meals (count) <span className="text-red-500">*</span>
          </label>
          <input
            required
            type="number"
            min={0}
            value={form.food}
            onChange={set("food")}
            placeholder="0"
            className="input w-full"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Water (litres) <span className="text-red-500">*</span>
          </label>
          <input
            required
            type="number"
            min={0}
            value={form.water}
            onChange={set("water")}
            placeholder="0"
            className="input w-full"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Medical Kits <span className="text-red-500">*</span>
          </label>
          <input
            required
            type="number"
            min={0}
            value={form.medical}
            onChange={set("medical")}
            placeholder="0"
            className="input w-full"
          />
        </div>
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Note (optional)
        </label>
        <textarea
          value={form.note}
          onChange={set("note")}
          rows={2}
          placeholder="Any additional notes…"
          className="input w-full resize-none"
        />
      </div>
      <button
        type="submit"
        disabled={submitting}
        className="btn-primary w-full"
      >
        {submitting ? "Logging…" : "Log Daily Needs"}
      </button>
    </form>
  );
}

/* ── Update Status form ─────────────────────────────────────────────── */
function UpdateStatusForm({ campId, currentStatus, onSuccess }) {
  const [status, setStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!status) return;
    setError("");
    setSubmitting(true);
    try {
      await reliefCampApi.update(campId, { status });
      setStatus("");
      onSuccess();
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      )}
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          New Status
        </label>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="input w-full"
        >
          <option value="">Select…</option>
          {CAMP_STATUS_OPTIONS.filter((s) => s !== currentStatus).map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </select>
      </div>
      <button
        type="submit"
        disabled={submitting || !status}
        className="btn-primary w-full"
      >
        {submitting ? "Updating…" : "Update Status"}
      </button>
    </form>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   Main page
   ══════════════════════════════════════════════════════════════════════ */
export default function CampDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const isVolunteer = hasMinimumRole(user?.role, ROLES.VOLUNTEER);
  const isCampManager = hasMinimumRole(user?.role, ROLES.CAMP_MANAGER);

  const [camp, setCamp] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [coLoading, setCoLoading] = useState(""); // occupantId being checked out

  /* ── Fetch ─────────────────────────────────────────────────────── */
  const fetchCamp = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await reliefCampApi.getById(id);
      setCamp(res.data?.data ?? res.data);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchCamp();
  }, [fetchCamp]);

  /* ── Check-out ─────────────────────────────────────────────────── */
  const handleCheckOut = async (occupantId) => {
    if (!window.confirm("Check out this occupant?")) return;
    setCoLoading(occupantId);
    try {
      await reliefCampApi.checkOut(id, occupantId);
      fetchCamp();
    } catch (err) {
      alert(extractError(err));
    } finally {
      setCoLoading("");
    }
  };

  /* ── Loading / error states ────────────────────────────────────── */
  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  if (error || !camp) {
    return (
      <div className="page-container">
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {error || "Camp not found."}
        </p>
        <button
          onClick={() => navigate("/relief-camps")}
          className="btn mt-3 text-sm"
        >
          ← Back to Camps
        </button>
      </div>
    );
  }

  const activeOccupants = (camp.occupants ?? []).filter((o) => !o.checkedOutAt);
  const checkedOutCount = (camp.occupants ?? []).filter(
    (o) => !!o.checkedOutAt,
  ).length;
  const canCheckIn = isVolunteer && camp.status === "ACTIVE";

  return (
    <div className="page-container space-y-6">
      {/* ── Page header ──────────────────────────────────────────── */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button
            onClick={() => navigate("/relief-camps")}
            className="mb-2 flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800 transition-colors"
          >
            <svg
              className="h-3 w-3"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M15 19l-7-7 7-7"
              />
            </svg>
            Back to Camps
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-bold text-gray-900">
              {camp.campName ?? camp.name}
            </h1>
            {camp.campCode && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-mono text-slate-600">
                {camp.campCode}
              </span>
            )}
            <StatusBadge status={camp.status} large />
          </div>
          <p className="mt-1 text-sm text-gray-500">{camp.address}</p>
        </div>

        <OccupancyBar
          current={camp.currentOccupancy ?? 0}
          total={camp.totalCapacity ?? 0}
        />
      </div>

      {/* ── Main grid ────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* ── Left / centre (2 cols) ─────────────────────────────── */}
        <div className="space-y-6 lg:col-span-2">
          {/* Camp info */}
          <SectionCard title="Camp Details">
            <dl>
              <InfoRow label="District" value={camp.district} />
              <InfoRow label="Block" value={camp.block} />
              <InfoRow label="Total Capacity" value={camp.totalCapacity} />
              <InfoRow
                label="Current Occupancy"
                value={camp.currentOccupancy ?? 0}
              />
              <InfoRow
                label="Vulnerable Occupants"
                value={camp.vulnerableOccupancy ?? 0}
              />
              {camp.disasterId && (
                <InfoRow
                  label="Linked Disaster"
                  value={
                    typeof camp.disasterId === "object"
                      ? (camp.disasterId.title ?? camp.disasterId._id)
                      : camp.disasterId
                  }
                />
              )}
              <InfoRow label="Manager" value={camp.managedBy?.name ?? "—"} />
              <InfoRow
                label="Last Updated"
                value={formatDate(camp.updatedAt)}
              />
            </dl>
          </SectionCard>

          {/* Occupants table */}
          <SectionCard title={`Active Occupants (${activeOccupants.length})`}>
            {activeOccupants.length === 0 ? (
              <p className="py-4 text-center text-sm text-gray-400">
                No active occupants.
              </p>
            ) : (
              <div className="-mx-px overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 text-left text-xs text-gray-500">
                      <th className="pb-2 pr-4 font-medium">Name</th>
                      <th className="pb-2 pr-4 font-medium">Age / Gender</th>
                      <th className="pb-2 pr-4 font-medium">Vulnerable</th>
                      <th className="pb-2 pr-4 font-medium">Checked In</th>
                      {isVolunteer && (
                        <th className="pb-2 font-medium">Action</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {activeOccupants.map((o) => (
                      <tr
                        key={o._id}
                        className="border-b border-gray-50 last:border-0 hover:bg-gray-50 transition-colors"
                      >
                        <td className="py-2 pr-4">
                          <span className="font-medium text-gray-900">
                            {o.name}
                          </span>
                          {o.medicalConditions?.length > 0 && (
                            <span className="ml-1.5 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] text-red-700">
                              Medical
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-4 text-gray-500">
                          {o.age ?? "—"} /{" "}
                          {o.gender ? titleCase(o.gender) : "—"}
                        </td>
                        <td className="py-2 pr-4">
                          {o.isVulnerable ? (
                            <span className="text-xs text-orange-600 font-medium">
                              Yes
                            </span>
                          ) : (
                            <span className="text-xs text-gray-400">No</span>
                          )}
                        </td>
                        <td className="py-2 pr-4 text-xs text-gray-500">
                          {formatDate(o.checkedInAt, "datetime")}
                        </td>
                        {isVolunteer && (
                          <td className="py-2">
                            <button
                              onClick={() => handleCheckOut(o._id)}
                              disabled={coLoading === o._id}
                              className="rounded-md border border-gray-300 px-2 py-0.5 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-40 transition-colors"
                            >
                              {coLoading === o._id
                                ? "Checking out…"
                                : "Check Out"}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {checkedOutCount > 0 && (
              <p className="mt-2 text-xs text-gray-400">
                {checkedOutCount} occupant{checkedOutCount !== 1 ? "s" : ""}{" "}
                previously checked out.
              </p>
            )}
          </SectionCard>

          {/* Check-in form */}
          {isVolunteer && (
            <SectionCard title="Check In Occupant">
              {canCheckIn ? (
                <CheckInForm campId={id} onSuccess={fetchCamp} />
              ) : (
                <p className="text-sm text-gray-400">
                  Check-in is only available when the camp status is{" "}
                  <span className="font-medium text-gray-600">ACTIVE</span>.
                  Current status: <StatusBadge status={camp.status} />
                </p>
              )}
            </SectionCard>
          )}

          {/* Needs log history */}
          <SectionCard title="Daily Needs Log">
            {!camp.needsLog?.length ? (
              <p className="py-4 text-center text-sm text-gray-400">
                No needs logged yet.
              </p>
            ) : (
              <div className="space-y-3 divide-y divide-gray-100">
                {[...camp.needsLog].reverse().map((entry) => (
                  <div key={entry._id} className="pt-3 first:pt-0">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-gray-500">
                        {formatDate(entry.date, "date")}
                      </span>
                      {entry.isAlertSent && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-medium text-red-700">
                          Alert Sent
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 grid grid-cols-3 gap-2">
                      <div className="rounded-lg bg-amber-50 px-3 py-1.5 text-center">
                        <p className="text-xs text-amber-600">Meals</p>
                        <p className="text-base font-bold text-amber-700">
                          {entry.meals ?? 0}
                        </p>
                      </div>
                      <div className="rounded-lg bg-blue-50 px-3 py-1.5 text-center">
                        <p className="text-xs text-blue-600">Water (L)</p>
                        <p className="text-base font-bold text-blue-700">
                          {entry.waterLitres ?? 0}
                        </p>
                      </div>
                      <div className="rounded-lg bg-green-50 px-3 py-1.5 text-center">
                        <p className="text-xs text-green-600">Med Kits</p>
                        <p className="text-base font-bold text-green-700">
                          {entry.medicalKits ?? 0}
                        </p>
                      </div>
                    </div>
                    {entry.note && (
                      <p className="mt-1 text-xs text-gray-500 italic">
                        {entry.note}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>

        {/* ── Right sidebar (1 col) ──────────────────────────────── */}
        <div className="space-y-6">
          {/* Facilities */}
          <SectionCard title="Facilities">
            <FacilitiesGrid facilities={camp.facilities} />
          </SectionCard>

          {/* Stock levels */}
          {(camp.foodStock || camp.medicalStock) && (
            <SectionCard title="Stock Levels">
              {camp.foodStock && (
                <div className="mb-3">
                  <div className="flex justify-between text-xs text-gray-500 mb-1">
                    <span>Food Stock</span>
                    <span>
                      {camp.foodStock.current ?? 0} /{" "}
                      {camp.foodStock.capacity ?? 0} {camp.foodStock.unit ?? ""}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200">
                    <div
                      className="h-full rounded-full bg-amber-400"
                      style={{
                        width: `${
                          camp.foodStock.capacity > 0
                            ? Math.min(
                                100,
                                (camp.foodStock.current /
                                  camp.foodStock.capacity) *
                                  100,
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}
              {camp.medicalStock && (
                <div>
                  <div className="flex justify-between text-xs text-gray-500 mb-1">
                    <span>Medical Stock</span>
                    <span>
                      {camp.medicalStock.current ?? 0} /{" "}
                      {camp.medicalStock.capacity ?? 0}{" "}
                      {camp.medicalStock.unit ?? ""}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200">
                    <div
                      className="h-full rounded-full bg-green-400"
                      style={{
                        width: `${
                          camp.medicalStock.capacity > 0
                            ? Math.min(
                                100,
                                (camp.medicalStock.current /
                                  camp.medicalStock.capacity) *
                                  100,
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </SectionCard>
          )}

          {/* Log daily needs (CAMP_MANAGER+) */}
          {isCampManager && (
            <SectionCard title="Log Daily Needs">
              <LogNeedsForm campId={id} onSuccess={fetchCamp} />
            </SectionCard>
          )}

          {/* Update status (CAMP_MANAGER+) */}
          {isCampManager && (
            <SectionCard title="Update Camp Status">
              <UpdateStatusForm
                campId={id}
                currentStatus={camp.status}
                onSuccess={fetchCamp}
              />
            </SectionCard>
          )}

          {/* Status history */}
          {camp.statusHistory?.length > 0 && (
            <SectionCard title="Status History">
              <ol className="space-y-2">
                {[...camp.statusHistory].reverse().map((h, i) => {
                  const cls = campStatusCls(h.status);
                  return (
                    <li key={i} className="flex items-start gap-2 text-xs">
                      <span
                        className={`mt-0.5 inline-block h-2 w-2 shrink-0 rounded-full ${cls.dot}`}
                      />
                      <span>
                        <span className={`font-medium ${cls.text}`}>
                          {titleCase(h.status)}
                        </span>
                        {h.changedAt && (
                          <span className="ml-1 text-gray-400">
                            {formatDate(h.changedAt, "datetime")}
                          </span>
                        )}
                        {h.note && (
                          <p className="mt-0.5 text-gray-400 italic">
                            {h.note}
                          </p>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </SectionCard>
          )}
        </div>
      </div>
    </div>
  );
}
