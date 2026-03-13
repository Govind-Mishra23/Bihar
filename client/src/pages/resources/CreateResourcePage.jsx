import { useState } from "react";
import { useNavigate } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { resourceApi } from "@/services/resource.service";
import { extractError, titleCase } from "@/utils/formatters";

/* ── Backend validator mirrors ──────────────────────────────────────── */
const RESOURCE_TYPES = [
  { value: "BOAT", label: "Boat" },
  { value: "RESCUE_BOAT", label: "Rescue Boat" },
  { value: "LIFE_JACKET", label: "Life Jacket" },
  { value: "FOOD_PACKET", label: "Food Packet" },
  { value: "DRINKING_WATER", label: "Drinking Water" },
  { value: "MEDICINE_KIT", label: "Medicine Kit" },
  { value: "FIRST_AID_KIT", label: "First Aid Kit" },
  { value: "BLANKET", label: "Blanket" },
  { value: "TENT", label: "Tent" },
  { value: "GENERATOR", label: "Generator" },
  { value: "AMBULANCE", label: "Ambulance" },
  { value: "HELICOPTER", label: "Helicopter" },
  { value: "PUMP", label: "Pump" },
  { value: "OTHER", label: "Other" },
];

const UNITS = [
  "unit",
  "litre",
  "kg",
  "packet",
  "pair",
  "box",
  "roll",
  "set",
  "dose",
];
const CONDITIONS = ["GOOD", "FAIR", "DAMAGED"];

function FieldError({ msg }) {
  if (!msg) return null;
  return <p className="mt-1 text-xs text-red-600">{msg}</p>;
}

export default function CreateResourcePage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    name: "",
    type: "",
    totalQty: "",
    unit: "unit",
    condition: "GOOD",
    districtId: user?.districtId ?? "",
    blockId: user?.blockId ?? "",
  });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [serverErr, setServerErr] = useState("");

  const set = (field) => (e) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }));

  /* ── Client validation (mirrors Joi schema) ─────────────────────── */
  function validate() {
    const errs = {};
    if (form.name.trim().length < 2)
      errs.name = "Name must be at least 2 characters.";
    if (form.name.trim().length > 200)
      errs.name = "Name must be 200 characters or fewer.";
    if (!form.type) errs.type = "Resource type is required.";
    const qty = Number(form.totalQty);
    if (!form.totalQty || isNaN(qty) || !Number.isInteger(qty) || qty < 1)
      errs.totalQty = "Quantity must be a whole number ≥ 1.";
    if (!/^[0-9a-f]{24}$/i.test(form.districtId))
      errs.districtId =
        "A valid district is required (contact your admin if missing).";
    return errs;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = validate();
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }
    setErrors({});
    setServerErr("");
    setSubmitting(true);
    try {
      const payload = {
        name: form.name.trim(),
        type: form.type,
        totalQty: Number(form.totalQty),
        unit: form.unit,
        condition: form.condition,
        districtId: form.districtId,
      };
      if (form.blockId && /^[0-9a-f]{24}$/i.test(form.blockId)) {
        payload.blockId = form.blockId;
      }
      const res = await resourceApi.create(payload);
      const created = res.data?.data ?? res.data;
      navigate(`/resources/${created._id}`);
    } catch (err) {
      setServerErr(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page-container max-w-2xl">
      {/* Header */}
      <div className="mb-6">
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
        <h1 className="text-xl font-bold text-gray-900">Add New Resource</h1>
        <p className="mt-0.5 text-sm text-gray-500">
          Register a new asset into district inventory.
        </p>
      </div>

      {serverErr && (
        <div className="mb-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {serverErr}
        </div>
      )}

      <form onSubmit={handleSubmit} className="card space-y-5">
        {/* Resource name */}
        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">
            Resource Name <span className="text-red-500">*</span>
          </label>
          <input
            value={form.name}
            onChange={set("name")}
            placeholder="e.g. Nalanda Rescue Boat #3"
            className="input w-full"
          />
          <FieldError msg={errors.name} />
        </div>

        {/* Type + Unit row */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Resource Type <span className="text-red-500">*</span>
            </label>
            <select
              value={form.type}
              onChange={set("type")}
              className="input w-full"
            >
              <option value="">Select type…</option>
              {RESOURCE_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <FieldError msg={errors.type} />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Unit
            </label>
            <select
              value={form.unit}
              onChange={set("unit")}
              className="input w-full"
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Quantity + Condition row */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Total Quantity <span className="text-red-500">*</span>
            </label>
            <input
              type="number"
              min={1}
              step={1}
              value={form.totalQty}
              onChange={set("totalQty")}
              placeholder="e.g. 10"
              className="input w-full"
            />
            <FieldError msg={errors.totalQty} />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Condition
            </label>
            <select
              value={form.condition}
              onChange={set("condition")}
              className="input w-full"
            >
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {titleCase(c)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Location (pre-filled from user, read-only display + hidden input) */}
        <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 space-y-2">
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">
            Location (from your profile)
          </p>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                District
              </label>
              <input
                value={user?.district ?? ""}
                readOnly
                className="input w-full bg-gray-100 cursor-not-allowed text-gray-500"
              />
              <FieldError msg={errors.districtId} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Block <span className="text-gray-400">(optional)</span>
              </label>
              <input
                value={user?.block ?? ""}
                readOnly
                className="input w-full bg-gray-100 cursor-not-allowed text-gray-500"
              />
            </div>
          </div>
          <p className="text-[11px] text-gray-400">
            Jurisdiction is derived from your account. Contact a state admin to
            override.
          </p>
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate("/resources")}
            className="btn text-sm"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary text-sm"
          >
            {submitting ? "Saving…" : "Create Resource"}
          </button>
        </div>
      </form>
    </div>
  );
}
