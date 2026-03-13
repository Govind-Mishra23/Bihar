import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { resourceApi } from "@/services/resource.service";
import { disasterApi } from "@/services/disaster.service";
import Spinner from "@/components/ui/Spinner";
import { extractError, titleCase, formatDate } from "@/utils/formatters";
import { ROLES, hasMinimumRole } from "@/utils/constants";

/* ── Colours (same as list page) ────────────────────────────────────── */
function resourceStatusCls(status) {
  const map = {
    AVAILABLE: {
      bg: "bg-green-100",
      text: "text-green-800",
      dot: "bg-green-500",
    },
    PARTIALLY_DEPLOYED: {
      bg: "bg-blue-100",
      text: "text-blue-800",
      dot: "bg-blue-500",
    },
    FULLY_DEPLOYED: {
      bg: "bg-orange-100",
      text: "text-orange-800",
      dot: "bg-orange-500",
    },
    DEPLETED: { bg: "bg-red-100", text: "text-red-800", dot: "bg-red-500" },
    RESERVED: {
      bg: "bg-purple-100",
      text: "text-purple-800",
      dot: "bg-purple-500",
    },
    IN_TRANSIT: { bg: "bg-sky-100", text: "text-sky-800", dot: "bg-sky-500" },
    MAINTENANCE: {
      bg: "bg-amber-100",
      text: "text-amber-800",
      dot: "bg-amber-500",
    },
    DECOMMISSIONED: {
      bg: "bg-slate-100",
      text: "text-slate-600",
      dot: "bg-slate-300",
    },
    EXPIRED: {
      bg: "bg-slate-100",
      text: "text-slate-600",
      dot: "bg-slate-300",
    },
  };
  return (
    map[status] ?? {
      bg: "bg-gray-100",
      text: "text-gray-700",
      dot: "bg-gray-400",
    }
  );
}

function alertCls(level) {
  return level === "CRITICAL"
    ? { bg: "bg-red-100", text: "text-red-700", dot: "bg-red-500" }
    : level === "WARNING"
      ? { bg: "bg-amber-100", text: "text-amber-700", dot: "bg-amber-500" }
      : { bg: "bg-green-100", text: "text-green-700", dot: "bg-green-500" };
}

function conditionCls(c) {
  return c === "GOOD"
    ? "text-green-700"
    : c === "FAIR"
      ? "text-amber-700"
      : c === "DAMAGED"
        ? "text-red-700"
        : "text-gray-500";
}

/* ── Shared atoms ──────────────────────────────────────────────────── */
function StatusBadge({ status, large = false }) {
  const cls = resourceStatusCls(status);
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
        <h3 className="mb-4 text-sm font-semibold uppercase tracking-wide text-gray-700">
          {title}
        </h3>
      )}
      {children}
    </div>
  );
}

function QtyBlock({ label, value, color = "gray" }) {
  const colorMap = {
    green: "bg-green-50  text-green-800  border-green-200",
    blue: "bg-blue-50   text-blue-800   border-blue-200",
    orange: "bg-orange-50 text-orange-800 border-orange-200",
    gray: "bg-gray-50   text-gray-700   border-gray-200",
  };
  return (
    <div
      className={`rounded-xl border px-4 py-3 text-center ${colorMap[color]}`}
    >
      <p className="text-xs opacity-70">{label}</p>
      <p className="mt-0.5 text-2xl font-extrabold tabular-nums">{value}</p>
    </div>
  );
}

/* ── Allocate form ─────────────────────────────────────────────────── */
function AllocateForm({ resource, onSuccess }) {
  const [form, setForm] = useState({
    disasterId: "",
    campId: "",
    quantity: "",
    note: "",
  });
  const [disasters, setDisasters] = useState([]);
  const [loadingDis, setLoadingDis] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    disasterApi
      .list({ status: "ACTIVE", limit: 50 })
      .then((r) => setDisasters(r.data?.data ?? []))
      .catch(() => setDisasters([]))
      .finally(() => setLoadingDis(false));
  }, []);

  const set = (f) => (e) => setForm((p) => ({ ...p, [f]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const qty = Number(form.quantity);
    if (!form.disasterId) {
      setError("Select a disaster.");
      return;
    }
    if (!Number.isInteger(qty) || qty < 1) {
      setError("Quantity must be at least 1.");
      return;
    }
    if (qty > resource.quantityAvailable) {
      setError(`Only ${resource.quantityAvailable} units available.`);
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const payload = { disasterId: form.disasterId, quantity: qty };
      if (form.campId.trim()) payload.campId = form.campId.trim();
      if (form.note.trim()) payload.note = form.note.trim();
      await resourceApi.allocate(resource._id, payload);
      setForm({ disasterId: "", campId: "", quantity: "", note: "" });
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
          Disaster <span className="text-red-500">*</span>
        </label>
        {loadingDis ? (
          <div className="flex items-center gap-2 text-xs text-gray-400">
            <Spinner size="sm" /> Loading active disasters…
          </div>
        ) : (
          <select
            value={form.disasterId}
            onChange={set("disasterId")}
            className="input w-full"
          >
            <option value="">Select disaster…</option>
            {disasters.map((d) => (
              <option key={d._id} value={d._id}>
                {d.title} ({d.type})
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Quantity <span className="text-red-500">*</span>
          </label>
          <input
            type="number"
            min={1}
            max={resource.quantityAvailable}
            value={form.quantity}
            onChange={set("quantity")}
            placeholder={`max ${resource.quantityAvailable}`}
            className="input w-full"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Camp ID <span className="text-gray-400">(optional)</span>
          </label>
          <input
            value={form.campId}
            onChange={set("campId")}
            placeholder="24-char ObjectId"
            className="input w-full font-mono text-xs"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Note
        </label>
        <textarea
          value={form.note}
          onChange={set("note")}
          rows={2}
          placeholder="Allocation reason…"
          className="input w-full resize-none"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="btn-primary w-full"
      >
        {submitting ? "Allocating…" : "Allocate Resources"}
      </button>
    </form>
  );
}

/* ── Transfer form ─────────────────────────────────────────────────── */
function TransferForm({ resource, onSuccess }) {
  const [form, setForm] = useState({
    toDistrict: "",
    toDistrictId: "",
    quantity: "",
    note: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const set = (f) => (e) => setForm((p) => ({ ...p, [f]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (form.toDistrict.trim().length < 2) {
      setError("Destination district name is required (min. 2 chars).");
      return;
    }
    const qty = Number(form.quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      setError("Quantity must be at least 1.");
      return;
    }
    if (qty > resource.quantityAvailable) {
      setError(`Only ${resource.quantityAvailable} units available.`);
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const payload = { toDistrict: form.toDistrict.trim(), quantity: qty };
      if (form.toDistrictId.trim())
        payload.toDistrictId = form.toDistrictId.trim();
      if (form.note.trim()) payload.note = form.note.trim();
      await resourceApi.transfer(resource._id, payload);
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
          Destination District <span className="text-red-500">*</span>
        </label>
        <input
          value={form.toDistrict}
          onChange={set("toDistrict")}
          placeholder="e.g. Patna"
          className="input w-full"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Quantity <span className="text-red-500">*</span>
          </label>
          <input
            type="number"
            min={1}
            max={resource.quantityAvailable}
            value={form.quantity}
            onChange={set("quantity")}
            placeholder={`max ${resource.quantityAvailable}`}
            className="input w-full"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Dest. District ID <span className="text-gray-400">(optional)</span>
          </label>
          <input
            value={form.toDistrictId}
            onChange={set("toDistrictId")}
            placeholder="24-char ObjectId"
            className="input w-full font-mono text-xs"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Note / authorisation ref
        </label>
        <textarea
          value={form.note}
          onChange={set("note")}
          rows={2}
          placeholder="Transfer reason or order reference…"
          className="input w-full resize-none"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="btn-primary w-full"
      >
        {submitting ? "Transferring…" : "Transfer Resources"}
      </button>
    </form>
  );
}

/* ══════════════════════════════════════════════════════════════════════
   Main page
   ══════════════════════════════════════════════════════════════════════ */
export default function ResourceDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const isBlockOfficer = hasMinimumRole(user?.role, ROLES.BLOCK_OFFICER);
  const isDistrictOfficer = hasMinimumRole(user?.role, ROLES.DISTRICT_OFFICER);

  const [resource, setResource] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deallocLoading, setDeallocLoading] = useState("");

  const fetchResource = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await resourceApi.getById(id);
      setResource(res.data?.data ?? res.data);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchResource();
  }, [fetchResource]);

  /* ── Deallocate ────────────────────────────────────────────────── */
  const handleDeallocate = async (allocationId) => {
    if (!window.confirm("Return this allocation?")) return;
    setDeallocLoading(allocationId);
    try {
      await resourceApi.deallocate(id, { allocationId });
      fetchResource();
    } catch (err) {
      alert(extractError(err));
    } finally {
      setDeallocLoading("");
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  if (error || !resource) {
    return (
      <div className="page-container">
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {error || "Resource not found."}
        </p>
        <button
          onClick={() => navigate("/resources")}
          className="btn mt-3 text-sm"
        >
          ← Back to Resources
        </button>
      </div>
    );
  }

  const alertLevel = resource.thresholdAlert?.alertLevel ?? "OK";
  const alCls = alertCls(alertLevel);
  const activeAllocations = (resource.allocations ?? []).filter(
    (a) => !a.returnedAt,
  );
  const canAllocate =
    isBlockOfficer &&
    ["AVAILABLE", "PARTIALLY_DEPLOYED"].includes(resource.status) &&
    resource.quantityAvailable > 0;

  return (
    <div className="page-container space-y-6">
      {/* ── Page header ─────────────────────────────────────────── */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button
            onClick={() => navigate("/resources")}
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
            Back to Resources
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-bold text-gray-900">{resource.name}</h1>
            <StatusBadge status={resource.status} large />
            {alertLevel !== "OK" && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${alCls.bg} ${alCls.text}`}
              >
                <span className={`status-dot ${alCls.dot}`} />
                {alertLevel} ALERT
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-gray-500">
            {titleCase(resource.resourceType)} · {resource.district}
            {resource.block && ` / ${resource.block}`}
          </p>
        </div>
      </div>

      {/* ── Quantity cards ──────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <QtyBlock label="Total" value={resource.totalQuantity} color="gray" />
        <QtyBlock
          label="Available"
          value={resource.quantityAvailable}
          color="green"
        />
        <QtyBlock
          label="In Use"
          value={resource.quantityInUse}
          color="orange"
        />
        <QtyBlock
          label="Reserved"
          value={resource.quantityReserved}
          color="blue"
        />
      </div>

      {/* ── Main grid ───────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* ── Left + centre (2 cols) ───────────────────────────── */}
        <div className="space-y-6 lg:col-span-2">
          {/* Details */}
          <SectionCard title="Resource Details">
            <dl>
              <InfoRow label="Type" value={titleCase(resource.resourceType)} />
              <InfoRow label="Unit" value={resource.unit} />
              <InfoRow
                label="Condition"
                value={
                  <span
                    className={`font-medium ${conditionCls(resource.condition)}`}
                  >
                    {titleCase(resource.condition ?? "")}
                  </span>
                }
              />
              {resource.serialNumber && (
                <InfoRow label="Serial #" value={resource.serialNumber} />
              )}
              <InfoRow label="District" value={resource.district} />
              <InfoRow label="Block" value={resource.block} />
              <InfoRow
                label="Last Updated"
                value={formatDate(resource.updatedAt)}
              />
              <InfoRow
                label="Managed By"
                value={resource.managedBy?.name ?? "—"}
              />
            </dl>
          </SectionCard>

          {/* Active allocations */}
          <SectionCard
            title={`Active Allocations (${activeAllocations.length})`}
          >
            {activeAllocations.length === 0 ? (
              <p className="py-4 text-center text-sm text-gray-400">
                No active allocations.
              </p>
            ) : (
              <div className="overflow-x-auto -mx-px">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 text-left text-xs text-gray-500">
                      <th className="pb-2 pr-4 font-medium">Disaster</th>
                      <th className="pb-2 pr-4 font-medium">Qty</th>
                      <th className="pb-2 pr-4 font-medium">Allocated</th>
                      <th className="pb-2 pr-4 font-medium">Note</th>
                      {isBlockOfficer && (
                        <th className="pb-2 font-medium">Action</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {activeAllocations.map((a) => (
                      <tr
                        key={a._id}
                        className="border-b border-gray-50 last:border-0 hover:bg-gray-50 transition-colors"
                      >
                        <td className="py-2 pr-4 font-mono text-xs text-gray-600">
                          {typeof a.disasterId === "object"
                            ? (a.disasterId?.title ?? a.disasterId?._id ?? "—")
                            : (a.disasterId ?? "—")}
                        </td>
                        <td className="py-2 pr-4 font-semibold tabular-nums">
                          {a.quantity}
                        </td>
                        <td className="py-2 pr-4 text-xs text-gray-500">
                          {formatDate(a.allocatedAt, "datetime")}
                        </td>
                        <td className="py-2 pr-4 text-xs text-gray-400 max-w-[160px] truncate">
                          {a.note ?? "—"}
                        </td>
                        {isBlockOfficer && (
                          <td className="py-2">
                            <button
                              onClick={() => handleDeallocate(a._id)}
                              disabled={deallocLoading === a._id}
                              className="rounded-md border border-gray-300 px-2 py-0.5 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-40 transition-colors"
                            >
                              {deallocLoading === a._id
                                ? "Returning…"
                                : "Return"}
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {/* Movement History */}
          {resource.movementHistory?.length > 0 && (
            <SectionCard title="Movement History">
              <ol className="space-y-3 divide-y divide-gray-100">
                {[...resource.movementHistory]
                  .reverse()
                  .slice(0, 15)
                  .map((m) => (
                    <li
                      key={m._id}
                      className="flex items-start gap-3 pt-3 first:pt-0"
                    >
                      <span
                        className={`mt-1 inline-block h-2 w-2 shrink-0 rounded-full ${
                          m.movementType === "DEPLOYMENT"
                            ? "bg-orange-500"
                            : m.movementType === "RETURN"
                              ? "bg-green-500"
                              : m.movementType === "TRANSFER"
                                ? "bg-blue-500"
                                : "bg-gray-400"
                        }`}
                      />
                      <div className="text-xs">
                        <span className="font-medium text-gray-800">
                          {titleCase(m.movementType)}
                        </span>
                        <span className="ml-1.5 text-gray-500">
                          × {m.quantity}
                        </span>
                        {(m.fromDistrict || m.toDistrict) && (
                          <span className="ml-1.5 text-gray-400">
                            {m.fromDistrict && <>from {m.fromDistrict}</>}
                            {m.toDistrict && <> → {m.toDistrict}</>}
                          </span>
                        )}
                        <p className="mt-0.5 text-gray-400">
                          {formatDate(m.movedAt, "datetime")}
                        </p>
                        {m.note && (
                          <p className="mt-0.5 italic text-gray-400">
                            {m.note}
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
              </ol>
            </SectionCard>
          )}
        </div>

        {/* ── Right sidebar (1 col) ────────────────────────────── */}
        <div className="space-y-6">
          {/* Allocate (BLOCK_OFFICER+) */}
          {isBlockOfficer && (
            <SectionCard title="Allocate to Disaster">
              {canAllocate ? (
                <AllocateForm resource={resource} onSuccess={fetchResource} />
              ) : (
                <p className="text-sm text-gray-400">
                  Allocation is not available. Current status:{" "}
                  <StatusBadge status={resource.status} />
                  {resource.quantityAvailable === 0 && (
                    <span className="block mt-1">
                      No units currently available.
                    </span>
                  )}
                </p>
              )}
            </SectionCard>
          )}

          {/* Transfer (DISTRICT_OFFICER+) */}
          {isDistrictOfficer && (
            <SectionCard title="Transfer to Another District">
              {resource.quantityAvailable > 0 ? (
                <TransferForm resource={resource} onSuccess={fetchResource} />
              ) : (
                <p className="text-sm text-gray-400">
                  No available units to transfer.
                </p>
              )}
            </SectionCard>
          )}

          {/* Threshold alert config */}
          {resource.thresholdAlert && (
            <SectionCard title="Alert Thresholds">
              <dl>
                <InfoRow
                  label="Alert Level"
                  value={
                    <span className={`font-semibold ${alCls.text}`}>
                      {alertLevel}
                    </span>
                  }
                />
                <InfoRow
                  label="Warning %"
                  value={`${resource.thresholdAlert.warningPct}%`}
                />
                <InfoRow
                  label="Critical %"
                  value={`${resource.thresholdAlert.criticalPct}%`}
                />
                {resource.thresholdAlert.warningQty != null && (
                  <InfoRow
                    label="Warning qty"
                    value={resource.thresholdAlert.warningQty}
                  />
                )}
                {resource.thresholdAlert.criticalQty != null && (
                  <InfoRow
                    label="Critical qty"
                    value={resource.thresholdAlert.criticalQty}
                  />
                )}
              </dl>
            </SectionCard>
          )}
        </div>
      </div>
    </div>
  );
}
