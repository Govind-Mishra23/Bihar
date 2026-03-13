import { useState, useEffect, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { MapContainer, TileLayer, CircleMarker, Popup } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { reportApi } from "@/services/report.service";
import Spinner from "@/components/ui/Spinner";
import {
  severityClasses,
  statusClasses,
  titleCase,
  extractError,
  relativeTime,
} from "@/utils/formatters";
import { SEVERITY_LEVELS } from "@/utils/constants";

/* ── constants ─────────────────────────────────────────────────────────── */

const BIHAR_CENTER = [25.5941, 85.1376];

const SEVERITY_COLORS = {
  LOW: "#22c55e",
  MEDIUM: "#f59e0b",
  HIGH: "#f97316",
  CRITICAL: "#ef4444",
};

/* ── small shared badges ────────────────────────────────────────────────── */

function StatusBadge({ status }) {
  const cls = statusClasses(status);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${cls.bg} ${cls.text}`}
    >
      <span className={`status-dot ${cls.dot}`} />
      {titleCase(status)}
    </span>
  );
}

function SeverityBadge({ severity }) {
  const cls = severityClasses(severity);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${cls.bg} ${cls.text}`}
    >
      <span className={`status-dot ${cls.dot}`} />
      {titleCase(severity)}
    </span>
  );
}

/* ── main page ─────────────────────────────────────────────────────────── */

export default function NearbyReportsPage() {
  const [searchParams] = useSearchParams();

  // Initialise from URL query params if present (e.g. link from ReportDetailPage)
  const [lat, setLat] = useState(
    () => parseFloat(searchParams.get("lat")) || BIHAR_CENTER[0],
  );
  const [lng, setLng] = useState(
    () => parseFloat(searchParams.get("lng")) || BIHAR_CENTER[1],
  );
  const [radiusKm, setRadiusKm] = useState(() =>
    Math.min(50, Math.max(1, parseFloat(searchParams.get("radiusKm")) || 10)),
  );
  const [severity, setSeverity] = useState(
    () => searchParams.get("severity") || "",
  );
  const [limit, setLimit] = useState(50);

  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState("");
  const [geoMessage, setGeoMessage] = useState("");

  /* ── data fetch ─────────────────────────────────────────────────────── */

  const fetchReports = useCallback(async () => {
    if (!lat || !lng) return;
    setLoading(true);
    setFetchError("");
    try {
      const params = { lat, lng, radiusKm, limit };
      if (severity) params.severity = severity;
      const res = await reportApi.nearby(params);
      setReports(res.data?.reports ?? res.data ?? []);
    } catch (err) {
      setFetchError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, [lat, lng, radiusKm, severity, limit]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  /* ── optional geolocation on first load (only when no URL params) ─── */

  useEffect(() => {
    if (searchParams.get("lat")) return; // already seeded from URL
    if (!navigator.geolocation) {
      setGeoMessage("Geolocation unavailable — using Bihar centre.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude);
        setLng(pos.coords.longitude);
      },
      () => setGeoMessage("Location access denied — using Bihar centre."),
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── render ─────────────────────────────────────────────────────────── */

  return (
    <div className="page-container space-y-6">
      {/* header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-gray-900">Nearby Reports</h1>
          <p className="text-xs text-gray-500">
            Reports within <strong>{radiusKm} km</strong> of the selected
            coordinate
          </p>
        </div>
        <button
          onClick={fetchReports}
          disabled={loading}
          className="btn btn-primary shrink-0 px-4 py-1.5 text-xs"
        >
          {loading ? "Searching…" : "Refresh"}
        </button>
      </div>

      {/* filter bar */}
      <div className="card p-4 space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {/* Latitude */}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Latitude
            </label>
            <input
              type="number"
              value={lat}
              onChange={(e) => setLat(parseFloat(e.target.value))}
              step="0.0001"
              min="-90"
              max="90"
              className="input w-full text-xs"
            />
          </div>

          {/* Longitude */}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Longitude
            </label>
            <input
              type="number"
              value={lng}
              onChange={(e) => setLng(parseFloat(e.target.value))}
              step="0.0001"
              min="-180"
              max="180"
              className="input w-full text-xs"
            />
          </div>

          {/* Radius slider */}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Radius: <strong>{radiusKm} km</strong>
            </label>
            <input
              type="range"
              min="1"
              max="50"
              step="1"
              value={radiusKm}
              onChange={(e) => setRadiusKm(Number(e.target.value))}
              className="w-full accent-brand-600"
            />
          </div>

          {/* Severity filter */}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Severity
            </label>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
              className="input w-full text-xs"
            >
              <option value="">All severities</option>
              {SEVERITY_LEVELS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {geoMessage && <p className="text-xs text-amber-600">{geoMessage}</p>}
      </div>

      {/* map */}
      <div className="card overflow-hidden" style={{ height: 440 }}>
        <MapContainer
          center={[lat || BIHAR_CENTER[0], lng || BIHAR_CENTER[1]]}
          zoom={10}
          style={{ height: "100%", width: "100%" }}
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; <a href="https://openstreetmap.org">OpenStreetMap</a> contributors'
          />

          {reports.map((r) => {
            if (!r.geoLocation?.coordinates) return null;
            const [rLng, rLat] = r.geoLocation.coordinates; // GeoJSON → Leaflet
            const color = SEVERITY_COLORS[r.severity] ?? "#6b7280";

            return (
              <CircleMarker
                key={r._id}
                center={[rLat, rLng]}
                radius={8}
                pathOptions={{
                  color,
                  fillColor: color,
                  fillOpacity: 0.75,
                  weight: 2,
                }}
              >
                <Popup>
                  <div className="space-y-1 text-xs min-w-[150px]">
                    <p className="font-semibold">{titleCase(r.disasterType)}</p>
                    <p className="text-gray-600">
                      {r.district}
                      {r.block ? `, ${r.block}` : ""}
                    </p>
                    <p>
                      Severity:{" "}
                      <span className="font-medium">
                        {titleCase(r.severity)}
                      </span>
                    </p>
                    {r.distanceKm != null && (
                      <p className="text-gray-500">
                        {r.distanceKm.toFixed(2)} km away
                      </p>
                    )}
                    <p className="text-gray-400">{relativeTime(r.createdAt)}</p>
                    <a
                      href={`/reports/${r._id}`}
                      className="mt-1 block text-blue-600 hover:underline"
                    >
                      View detail →
                    </a>
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}
        </MapContainer>
      </div>

      {/* severity legend */}
      <div className="flex flex-wrap gap-4">
        {Object.entries(SEVERITY_COLORS).map(([level, color]) => (
          <span
            key={level}
            className="flex items-center gap-1.5 text-xs text-gray-600"
          >
            <span
              className="inline-block h-3 w-3 rounded-full"
              style={{ backgroundColor: color }}
            />
            {titleCase(level)}
          </span>
        ))}
      </div>

      {/* results list */}
      {fetchError && <p className="text-sm text-red-600">{fetchError}</p>}

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner size="lg" />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-gray-800">
              Results
              <span className="ml-1.5 text-xs font-normal text-gray-400">
                ({reports.length})
              </span>
            </h2>
          </div>

          {reports.length === 0 ? (
            <p className="p-4 text-xs italic text-gray-400">
              No reports found within {radiusKm} km.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-100 text-xs">
                <thead className="bg-gray-50">
                  <tr>
                    {[
                      "Distance",
                      "Type",
                      "Severity",
                      "Status",
                      "District",
                      "Block",
                      "Submitted",
                      "",
                    ].map((h) => (
                      <th
                        key={h}
                        className="px-3 py-2 text-left text-[10px] font-medium uppercase tracking-wide text-gray-500"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {reports.map((r) => (
                    <tr key={r._id} className="hover:bg-gray-50">
                      <td className="whitespace-nowrap px-3 py-2 font-medium text-gray-700">
                        {r.distanceKm != null
                          ? `${r.distanceKm.toFixed(2)} km`
                          : "—"}
                      </td>
                      <td className="px-3 py-2 text-gray-700">
                        {titleCase(r.disasterType)}
                      </td>
                      <td className="px-3 py-2">
                        <SeverityBadge severity={r.severity} />
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="px-3 py-2 text-gray-600">{r.district}</td>
                      <td className="px-3 py-2 text-gray-600">
                        {r.block ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-gray-400">
                        {relativeTime(r.createdAt)}
                      </td>
                      <td className="px-3 py-2">
                        <Link
                          to={`/reports/${r._id}`}
                          className="text-brand-600 hover:underline"
                        >
                          Detail →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
