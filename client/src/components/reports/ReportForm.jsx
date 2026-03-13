import { useState } from "react";
import { reportApi } from "@/services/report.service";
import { DISASTER_TYPES, SEVERITY_LEVELS } from "@/utils/constants";
import { extractError } from "@/utils/formatters";
import Spinner from "@/components/ui/Spinner";

const INITIAL_FORM = {
  disasterType: "",
  rawText: "",
  severity: "",
  district: "",
  block: "",
  lat: "",
  lng: "",
};

/**
 * Public incident report form — no auth required.
 *
 * Props
 * ─────
 * onSuccess : () => void   — optional callback after successful submit
 */
export default function ReportForm({ onSuccess }) {
  const [form, setForm] = useState(INITIAL_FORM);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  /* ── helpers ─────────────────────────────────────────────────────── */
  const handleChange = (e) =>
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const captureLocation = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setForm((prev) => ({
          ...prev,
          lat: coords.latitude.toFixed(6),
          lng: coords.longitude.toFixed(6),
        }));
        setLocating(false);
      },
      () => setLocating(false),
      { timeout: 10_000 },
    );
  };

  /* ── submit ──────────────────────────────────────────────────────── */
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!form.disasterType) {
      setError("Please select a disaster type before submitting.");
      return;
    }

    if (!form.rawText || form.rawText.trim().length < 10) {
      setError("Description must be at least 10 characters.");
      return;
    }

    // Backend requires geoLocation (GeoJSON Point) — enforce it client-side
    if (!form.lat || !form.lng) {
      setError(
        "GPS coordinates are required. Use 'Detect my location' or enter them manually.",
      );
      return;
    }

    const latNum = parseFloat(form.lat);
    const lngNum = parseFloat(form.lng);
    if (
      isNaN(latNum) ||
      isNaN(lngNum) ||
      latNum < -90 ||
      latNum > 90 ||
      lngNum < -180 ||
      lngNum > 180
    ) {
      setError(
        "Invalid GPS coordinates. Latitude must be −90 to 90, longitude −180 to 180.",
      );
      return;
    }

    setLoading(true);
    try {
      const payload = {
        disasterType: form.disasterType,
        rawText: form.rawText,
        ...(form.severity ? { severity: form.severity } : {}),
        // GeoJSON Point: coordinates must be [longitude, latitude]
        geoLocation: {
          type: "Point",
          coordinates: [lngNum, latNum],
        },
        // Include citizen-supplied district/block; backend uses these as a
        // fallback when the user has no jurisdiction set on their profile.
        ...(form.district ? { district: form.district } : {}),
        ...(form.block ? { block: form.block } : {}),
      };

      await reportApi.submit(payload);
      setSuccess(true);
      const submittedType = form.disasterType;
      setForm(INITIAL_FORM);
      onSuccess?.(submittedType);
    } catch (err) {
      // Show specific field errors when the backend returns them
      const fieldErrors = err?.response?.data?.errors;
      if (fieldErrors?.length) {
        setError(fieldErrors.map((e) => e.message).join(" · "));
      } else {
        setError(extractError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  /* ── success state ───────────────────────────────────────────────── */
  if (success) {
    return (
      <div className="rounded border border-green-200 bg-green-50 px-4 py-8 text-center">
        <svg
          className="mx-auto mb-3 h-10 w-10 text-green-500"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        <p className="text-sm font-semibold text-green-700">
          Report submitted successfully
        </p>
        <p className="mt-1 text-xs text-green-600">
          Response teams have been notified.
        </p>
        <button
          className="btn-ghost mt-4 px-4 py-1.5 text-xs"
          onClick={() => setSuccess(false)}
        >
          Submit another report
        </button>
      </div>
    );
  }

  /* ── form ────────────────────────────────────────────────────────── */
  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {error && (
        <div
          role="alert"
          className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
        >
          {error}
        </div>
      )}

      {/* Description — first so it's always visible at the top */}
      <div>
        <label htmlFor="rf-rawText" className="form-label">
          Describe the incident <span className="text-red-500">*</span>
        </label>
        <textarea
          id="rf-rawText"
          name="rawText"
          rows={4}
          required
          value={form.rawText}
          onChange={handleChange}
          className="form-input resize-none"
          placeholder="What happened? How many people are affected? Current situation…"
        />
      </div>

      {/* Disaster type + severity */}
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="rf-disasterType" className="form-label">
            Disaster Type <span className="text-red-500">*</span>
          </label>
          <select
            id="rf-disasterType"
            name="disasterType"
            required
            value={form.disasterType}
            onChange={handleChange}
            className={`form-select ${!form.disasterType ? "border-red-300 focus:ring-red-300" : ""}`}
          >
            <option value="">Select type…</option>
            {DISASTER_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rf-severity" className="form-label">
            Severity
          </label>
          <select
            id="rf-severity"
            name="severity"
            value={form.severity}
            onChange={handleChange}
            className="form-select"
          >
            <option value="">Unknown</option>
            {SEVERITY_LEVELS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* District + Block */}
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="rf-district" className="form-label">
            District
          </label>
          <input
            id="rf-district"
            name="district"
            type="text"
            value={form.district}
            onChange={handleChange}
            className="form-input"
            placeholder="e.g. Patna"
          />
        </div>
        <div>
          <label htmlFor="rf-block" className="form-label">
            Block
          </label>
          <input
            id="rf-block"
            name="block"
            type="text"
            value={form.block}
            onChange={handleChange}
            className="form-input"
            placeholder="e.g. Danapur"
          />
        </div>
      </div>

      {/* Coordinates */}
      <div>
        <span className="form-label">GPS Coordinates</span>
        <div className="grid grid-cols-2 gap-4">
          <input
            id="rf-lat"
            name="lat"
            type="number"
            step="any"
            value={form.lat}
            onChange={handleChange}
            className="form-input font-mono text-xs"
            placeholder="Latitude  25.5941"
          />
          <div className="flex gap-2">
            <input
              id="rf-lng"
              name="lng"
              type="number"
              step="any"
              value={form.lng}
              onChange={handleChange}
              className="form-input font-mono text-xs"
              placeholder="Longitude  85.1376"
            />
            <button
              type="button"
              onClick={captureLocation}
              disabled={locating}
              title="Use my current location"
              className="btn-ghost shrink-0 px-2.5 py-1.5 text-xs"
            >
              {locating ? <Spinner size="sm" /> : "📍"}
            </button>
          </div>
        </div>
      </div>

      <button type="submit" disabled={loading} className="btn-primary w-full">
        {loading && <Spinner size="sm" />}
        {loading ? "Submitting…" : "Submit Report"}
      </button>
    </form>
  );
}
