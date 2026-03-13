import { useState } from "react";
import { useNavigate } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { disasterApi } from "@/services/disaster.service";
import Spinner from "@/components/ui/Spinner";
import { extractError } from "@/utils/formatters";
import { DISASTER_TYPES, DISASTER_SEVERITY_LEVELS } from "@/utils/constants";

const EMPTY_FORM = {
  title: "",
  description: "",
  type: "",
  severity: "LOW",
  location: {
    longitude: "",
    latitude: "",
    address: "",
    village: "",
    panchayat: "",
    blockId: "",
    districtId: "",
  },
  casualties: {
    dead: "",
    injured: "",
    missing: "",
    displaced: "",
  },
};

function FieldError({ msg }) {
  if (!msg) return null;
  return <p className="mt-1 text-xs text-red-600">{msg}</p>;
}

function Label({ htmlFor, children, required }) {
  return (
    <label
      htmlFor={htmlFor}
      className="block text-sm font-medium text-gray-700"
    >
      {children}
      {required && <span className="ml-0.5 text-red-500">*</span>}
    </label>
  );
}

export default function CreateDisasterPage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [form, setForm] = useState(() => ({
    ...EMPTY_FORM,
    location: {
      ...EMPTY_FORM.location,
      blockId: user?.blockId ?? "",
      districtId: user?.districtId ?? "",
    },
  }));
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState("");

  /* ── Field change helpers ─────────────────────────────────────── */
  const set = (path, value) => {
    setForm((prev) => {
      const parts = path.split(".");
      if (parts.length === 1) return { ...prev, [path]: value };
      return {
        ...prev,
        [parts[0]]: { ...prev[parts[0]], [parts[1]]: value },
      };
    });
    if (fieldErrors[path]) setFieldErrors((e) => ({ ...e, [path]: "" }));
  };

  /* ── Client-side validation ───────────────────────────────────── */
  const validate = () => {
    const errs = {};
    if (!form.title.trim() || form.title.trim().length < 5)
      errs.title = "Title must be at least 5 characters.";
    if (!form.description.trim() || form.description.trim().length < 10)
      errs.description = "Description must be at least 10 characters.";
    if (!form.type) errs.type = "Please select a disaster type.";
    const lng = parseFloat(form.location.longitude);
    const lat = parseFloat(form.location.latitude);
    if (isNaN(lng) || lng < -180 || lng > 180)
      errs["location.longitude"] = "Enter a valid longitude (−180 to 180).";
    if (isNaN(lat) || lat < -90 || lat > 90)
      errs["location.latitude"] = "Enter a valid latitude (−90 to 90).";
    if (!form.location.blockId.match(/^[0-9a-fA-F]{24}$/))
      errs["location.blockId"] = "Block ID must be a 24-character hex string.";
    if (!form.location.districtId.match(/^[0-9a-fA-F]{24}$/))
      errs["location.districtId"] =
        "District ID must be a 24-character hex string.";
    return errs;
  };

  /* ── Submit ───────────────────────────────────────────────────── */
  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError("");

    const errs = validate();
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      return;
    }

    // Build payload matching backend schema
    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      type: form.type,
      severity: form.severity,
      location: {
        coordinates: [
          parseFloat(form.location.longitude),
          parseFloat(form.location.latitude),
        ],
        blockId: form.location.blockId.trim(),
        districtId: form.location.districtId.trim(),
        ...(form.location.address && { address: form.location.address.trim() }),
        ...(form.location.village && { village: form.location.village.trim() }),
        ...(form.location.panchayat && {
          panchayat: form.location.panchayat.trim(),
        }),
      },
    };

    // Include casualties only when at least one field is filled
    const cas = {
      dead: parseInt(form.casualties.dead, 10) || 0,
      injured: parseInt(form.casualties.injured, 10) || 0,
      missing: parseInt(form.casualties.missing, 10) || 0,
      displaced: parseInt(form.casualties.displaced, 10) || 0,
    };
    if (Object.values(cas).some((v) => v > 0)) {
      payload.casualties = cas;
    }

    setSubmitting(true);
    try {
      const res = await disasterApi.create(payload);
      const id = res.data?.data?._id;
      navigate(id ? `/disasters/${id}` : "/disasters", { replace: true });
    } catch (err) {
      setServerError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  /* ── Input class helper ───────────────────────────────────────── */
  const inputCls = (hasErr) =>
    `block w-full rounded-lg border px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-1 ${
      hasErr
        ? "border-red-400 focus:border-red-400 focus:ring-red-400"
        : "border-gray-300 focus:border-brand-500 focus:ring-brand-500"
    }`;

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => navigate(-1)}
          className="rounded-lg border border-gray-300 bg-white p-1.5 text-gray-500 hover:bg-gray-50"
          aria-label="Go back"
        >
          <svg
            className="h-4 w-4"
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
        </button>
        <div>
          <h1 className="text-xl font-bold text-gray-900">Report Disaster</h1>
          <p className="mt-0.5 text-sm text-gray-500">
            Submit a new disaster event for official recording.
          </p>
        </div>
      </div>

      {/* ── Form ── */}
      <form onSubmit={handleSubmit} noValidate className="space-y-8">
        {/* ── Basic info ─────────────────────────────────────────── */}
        <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm space-y-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500">
            Basic Information
          </h2>

          {/* Title */}
          <div>
            <Label htmlFor="title" required>
              Title
            </Label>
            <input
              id="title"
              type="text"
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder="e.g. Severe Flood in Darbhanga District"
              maxLength={200}
              className={`mt-1 ${inputCls(!!fieldErrors.title)}`}
            />
            <FieldError msg={fieldErrors.title} />
          </div>

          {/* Description */}
          <div>
            <Label htmlFor="description" required>
              Description
            </Label>
            <textarea
              id="description"
              rows={4}
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder="Describe the situation, extent, immediate needs, and any known impacts…"
              maxLength={2000}
              className={`mt-1 ${inputCls(!!fieldErrors.description)}`}
            />
            <div className="mt-1 flex justify-between">
              <FieldError msg={fieldErrors.description} />
              <span className="text-xs text-gray-400">
                {form.description.length}/2000
              </span>
            </div>
          </div>

          {/* Type + Severity */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <Label htmlFor="type" required>
                Disaster Type
              </Label>
              <select
                id="type"
                value={form.type}
                onChange={(e) => set("type", e.target.value)}
                className={`mt-1 ${inputCls(!!fieldErrors.type)}`}
              >
                <option value="">Select type…</option>
                {DISASTER_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <FieldError msg={fieldErrors.type} />
            </div>
            <div>
              <Label htmlFor="severity">Severity</Label>
              <select
                id="severity"
                value={form.severity}
                onChange={(e) => set("severity", e.target.value)}
                className={`mt-1 ${inputCls(false)}`}
              >
                {DISASTER_SEVERITY_LEVELS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* ── Location ───────────────────────────────────────────── */}
        <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm space-y-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500">
            Location
          </h2>

          {/* Coordinates */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <Label htmlFor="longitude" required>
                Longitude
              </Label>
              <input
                id="longitude"
                type="number"
                step="any"
                value={form.location.longitude}
                onChange={(e) => set("location.longitude", e.target.value)}
                placeholder="e.g. 85.8310"
                className={`mt-1 ${inputCls(!!fieldErrors["location.longitude"])}`}
              />
              <FieldError msg={fieldErrors["location.longitude"]} />
            </div>
            <div>
              <Label htmlFor="latitude" required>
                Latitude
              </Label>
              <input
                id="latitude"
                type="number"
                step="any"
                value={form.location.latitude}
                onChange={(e) => set("location.latitude", e.target.value)}
                placeholder="e.g. 25.5941"
                className={`mt-1 ${inputCls(!!fieldErrors["location.latitude"])}`}
              />
              <FieldError msg={fieldErrors["location.latitude"]} />
            </div>
          </div>

          {/* Address fields */}
          <div>
            <Label htmlFor="address">Address</Label>
            <input
              id="address"
              type="text"
              value={form.location.address}
              onChange={(e) => set("location.address", e.target.value)}
              placeholder="Street / locality"
              maxLength={300}
              className={`mt-1 ${inputCls(false)}`}
            />
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <Label htmlFor="village">Village</Label>
              <input
                id="village"
                type="text"
                value={form.location.village}
                onChange={(e) => set("location.village", e.target.value)}
                maxLength={100}
                className={`mt-1 ${inputCls(false)}`}
              />
            </div>
            <div>
              <Label htmlFor="panchayat">Panchayat</Label>
              <input
                id="panchayat"
                type="text"
                value={form.location.panchayat}
                onChange={(e) => set("location.panchayat", e.target.value)}
                maxLength={100}
                className={`mt-1 ${inputCls(false)}`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <Label htmlFor="blockId" required>
                Block ID
              </Label>
              <input
                id="blockId"
                type="text"
                value={form.location.blockId}
                onChange={(e) => set("location.blockId", e.target.value)}
                placeholder="24-character MongoDB ObjectId"
                maxLength={24}
                className={`mt-1 font-mono text-xs ${inputCls(!!fieldErrors["location.blockId"])}`}
              />
              <FieldError msg={fieldErrors["location.blockId"]} />
            </div>
            <div>
              <Label htmlFor="districtId" required>
                District ID
              </Label>
              <input
                id="districtId"
                type="text"
                value={form.location.districtId}
                onChange={(e) => set("location.districtId", e.target.value)}
                placeholder="24-character MongoDB ObjectId"
                maxLength={24}
                className={`mt-1 font-mono text-xs ${inputCls(!!fieldErrors["location.districtId"])}`}
              />
              <FieldError msg={fieldErrors["location.districtId"]} />
            </div>
          </div>
        </section>

        {/* ── Casualties ─────────────────────────────────────────── */}
        <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm space-y-5">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500">
              Casualties
            </h2>
            <p className="mt-0.5 text-xs text-gray-400">
              Optional — leave blank if unknown.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
            {[
              { key: "dead", label: "Dead" },
              { key: "injured", label: "Injured" },
              { key: "missing", label: "Missing" },
              { key: "displaced", label: "Displaced" },
            ].map(({ key, label }) => (
              <div key={key}>
                <Label htmlFor={key}>{label}</Label>
                <input
                  id={key}
                  type="number"
                  min="0"
                  value={form.casualties[key]}
                  onChange={(e) => set(`casualties.${key}`, e.target.value)}
                  className={`mt-1 ${inputCls(false)}`}
                />
              </div>
            ))}
          </div>
        </section>

        {/* ── Error + submit ─────────────────────────────────────── */}
        {serverError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {serverError}
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-700 disabled:opacity-60"
          >
            {submitting && (
              <Spinner
                size="sm"
                className="border-white border-t-transparent"
              />
            )}
            {submitting ? "Submitting…" : "Submit Disaster Report"}
          </button>
        </div>
      </form>
    </div>
  );
}
