import { useState, lazy, Suspense } from "react";
import { useNavigate } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { reliefCampApi } from "@/services/reliefCamp.service";
import Spinner from "@/components/ui/Spinner";
import { extractError } from "@/utils/formatters";

const LocationPicker = lazy(() => import("@/components/map/LocationPicker"));

const EMPTY = {
  name: "",
  address: "",
  blockId: "",
  districtId: "",
  disasterId: "",
  totalCapacity: "",
  longitude: "",
  latitude: "",
  facilities: {
    hasWater: false,
    hasFood: false,
    hasMedical: false,
    hasSanitation: false,
    hasPower: false,
  },
};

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

function FieldError({ msg }) {
  if (!msg) return null;
  return <p className="mt-1 text-xs text-red-600">{msg}</p>;
}

export default function CreateCampPage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [form, setForm] = useState(() => ({
    ...EMPTY,
    blockId: user?.blockId ?? "",
    districtId: user?.districtId ?? "",
  }));
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState("");

  const inputCls = (hasErr) =>
    `block w-full rounded-lg border px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-1 ${
      hasErr
        ? "border-red-400 focus:border-red-400 focus:ring-red-400"
        : "border-gray-300 focus:border-brand-500 focus:ring-brand-500"
    }`;

  const set = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) setFieldErrors((e) => ({ ...e, [key]: "" }));
  };

  const setFacility = (key, value) => {
    setForm((prev) => ({
      ...prev,
      facilities: { ...prev.facilities, [key]: value },
    }));
  };

  const validate = () => {
    const e = {};
    if (!form.name.trim() || form.name.trim().length < 3)
      e.name = "Name must be at least 3 characters.";
    if (!form.address.trim() || form.address.trim().length < 5)
      e.address = "Address must be at least 5 characters.";
    if (!form.blockId.match(/^[0-9a-fA-F]{24}$/))
      e.blockId = "Must be a 24-character hex ObjectId.";
    if (!form.districtId.match(/^[0-9a-fA-F]{24}$/))
      e.districtId = "Must be a 24-character hex ObjectId.";
    if (form.disasterId && !form.disasterId.match(/^[0-9a-fA-F]{24}$/))
      e.disasterId = "Must be a 24-character hex ObjectId.";
    const cap = parseInt(form.totalCapacity, 10);
    if (!form.totalCapacity || isNaN(cap) || cap < 1)
      e.totalCapacity = "Capacity must be a positive integer.";
    if (form.longitude !== "" || form.latitude !== "") {
      const lng = parseFloat(form.longitude);
      const lat = parseFloat(form.latitude);
      if (isNaN(lng) || lng < -180 || lng > 180)
        e.longitude = "Valid longitude required (−180 to 180).";
      if (isNaN(lat) || lat < -90 || lat > 90)
        e.latitude = "Valid latitude required (−90 to 90).";
    }
    return e;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError("");
    const errs = validate();
    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      return;
    }

    const payload = {
      name: form.name.trim(),
      address: form.address.trim(),
      blockId: form.blockId.trim(),
      districtId: form.districtId.trim(),
      totalCapacity: parseInt(form.totalCapacity, 10),
      facilities: form.facilities,
    };
    if (form.disasterId.trim()) payload.disasterId = form.disasterId.trim();
    if (form.longitude !== "" && form.latitude !== "") {
      payload.coordinates = [
        parseFloat(form.longitude),
        parseFloat(form.latitude),
      ];
    }

    setSubmitting(true);
    try {
      const res = await reliefCampApi.create(payload);
      const id = res.data?.data?._id;
      navigate(id ? `/relief-camps/${id}` : "/relief-camps", { replace: true });
    } catch (err) {
      setServerError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const FACILITY_LABELS = [
    { key: "hasWater", label: "Water Supply" },
    { key: "hasFood", label: "Food Service" },
    { key: "hasMedical", label: "Medical Aid" },
    { key: "hasSanitation", label: "Sanitation" },
    { key: "hasPower", label: "Power / Generator" },
  ];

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
          <h1 className="text-xl font-bold text-gray-900">
            Create Relief Camp
          </h1>
          <p className="mt-0.5 text-sm text-gray-500">
            Register a new camp in the district response network.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-8">
        {/* ── Basic Info ── */}
        <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm space-y-5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Camp Information
          </h2>

          <div>
            <Label htmlFor="campName" required>
              Camp Name
            </Label>
            <input
              id="campName"
              type="text"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder="e.g. Darbhanga Primary School Relief Camp"
              maxLength={200}
              className={`mt-1 ${inputCls(!!fieldErrors.name)}`}
            />
            <FieldError msg={fieldErrors.name} />
          </div>

          <div>
            <Label htmlFor="address" required>
              Address
            </Label>
            <input
              id="address"
              type="text"
              value={form.address}
              onChange={(e) => set("address", e.target.value)}
              placeholder="Full address of the camp location"
              maxLength={300}
              className={`mt-1 ${inputCls(!!fieldErrors.address)}`}
            />
            <FieldError msg={fieldErrors.address} />
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <Label htmlFor="totalCapacity" required>
                Total Capacity (persons)
              </Label>
              <input
                id="totalCapacity"
                type="number"
                min="1"
                value={form.totalCapacity}
                onChange={(e) => set("totalCapacity", e.target.value)}
                placeholder="e.g. 500"
                className={`mt-1 ${inputCls(!!fieldErrors.totalCapacity)}`}
              />
              <FieldError msg={fieldErrors.totalCapacity} />
            </div>
            <div>
              <Label htmlFor="disasterId">Linked Disaster ID</Label>
              <input
                id="disasterId"
                type="text"
                value={form.disasterId}
                onChange={(e) => set("disasterId", e.target.value)}
                placeholder="24-char ObjectId (optional)"
                maxLength={24}
                className={`mt-1 font-mono text-xs ${inputCls(!!fieldErrors.disasterId)}`}
              />
              <FieldError msg={fieldErrors.disasterId} />
            </div>
          </div>
        </section>

        {/* ── Location ── */}
        <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm space-y-5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Location IDs
          </h2>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {/* District ID — locked to user’s account value */}
            <div>
              <Label htmlFor="districtId" required>
                District ID
              </Label>
              {user?.districtId ? (
                <div className="mt-1 flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs">
                  <span className="font-mono text-green-800 break-all">
                    {user.districtId}
                  </span>
                  {user.district && (
                    <span className="ml-auto shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-700 ring-1 ring-green-200">
                      {user.district}
                    </span>
                  )}
                </div>
              ) : (
                <div className="mt-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Your account has no district assigned. Ask your District
                  Officer to update your profile before creating a camp.
                </div>
              )}
              <FieldError msg={fieldErrors.districtId} />
            </div>

            {/* Block ID — locked to user’s account value */}
            <div>
              <Label htmlFor="blockId" required>
                Block ID
              </Label>
              {user?.blockId ? (
                <div className="mt-1 flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs">
                  <span className="font-mono text-green-800 break-all">
                    {user.blockId}
                  </span>
                  {user.block && (
                    <span className="ml-auto shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-700 ring-1 ring-green-200">
                      {user.block}
                    </span>
                  )}
                </div>
              ) : (
                <div className="mt-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Your account has no block assigned. Ask your District Officer
                  to update your profile before creating a camp.
                </div>
              )}
              <FieldError msg={fieldErrors.blockId} />
            </div>
          </div>

          {/* Map location picker */}
          <div>
            <Label>Camp Location on Map</Label>
            <p className="mb-2 text-xs text-gray-500">
              Pin the exact camp location so citizens can find it on the map.
            </p>
            <Suspense
              fallback={
                <div className="flex h-[280px] items-center justify-center rounded-xl border border-gray-200 bg-gray-50">
                  <Spinner size="sm" />
                </div>
              }
            >
              <LocationPicker
                lat={form.latitude}
                lng={form.longitude}
                onChange={(lat, lng) => {
                  set("latitude", lat);
                  set("longitude", lng);
                }}
              />
            </Suspense>
            {fieldErrors.longitude && (
              <FieldError msg={fieldErrors.longitude} />
            )}
            {fieldErrors.latitude && <FieldError msg={fieldErrors.latitude} />}
          </div>
        </section>

        {/* ── Facilities ── */}
        <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm space-y-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Facilities Available
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {FACILITY_LABELS.map(({ key, label }) => (
              <label
                key={key}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-gray-200 px-3 py-2.5 hover:bg-gray-50"
              >
                <input
                  type="checkbox"
                  checked={form.facilities[key]}
                  onChange={(e) => setFacility(key, e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                />
                <span className="text-sm text-gray-700">{label}</span>
              </label>
            ))}
          </div>
        </section>

        {/* ── Error + Submit ── */}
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
            {submitting ? "Creating…" : "Create Camp"}
          </button>
        </div>
      </form>
    </div>
  );
}
