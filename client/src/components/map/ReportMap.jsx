/**
 * ReportMap.jsx
 * Leaflet map showing geo-tagged disaster reports (Day 3).
 *
 * - Centered on Bihar (25.5941, 85.1376) zoom 8
 * - Fetches up to 100 reports from the current district
 * - CircleMarker colour-coded by severity (avoids Vite icon bundling issue)
 * - Popup: disasterType, severity, district, relative time
 *
 * NOTE: "leaflet/dist/leaflet.css" must be imported here to avoid
 * missing tile styles when Leaflet is loaded lazily.
 */
import "leaflet/dist/leaflet.css";

import { useEffect, useState } from "react";
import { MapContainer, TileLayer, CircleMarker, Popup } from "react-leaflet";
import { reportApi } from "@/services/report.service";
import { relativeTime, severityClasses } from "@/utils/formatters";

/* ── colour palette by severity ───────────────────────────── */
const SEVERITY_COLOR = {
  LOW: "#22c55e", // green-500
  MEDIUM: "#f59e0b", // amber-400
  HIGH: "#f97316", // orange-500
  CRITICAL: "#ef4444", // red-500
};

function severityColor(sev = "") {
  return SEVERITY_COLOR[sev.toUpperCase()] ?? "#6b7280";
}

/* ── Component ─────────────────────────────────────────────── */
export default function ReportMap({ district }) {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    reportApi
      .list({ district, limit: 100, status: undefined })
      .then(({ data }) => {
        if (!active) return;
        const list = data?.data?.reports ?? data?.data ?? data?.reports ?? [];
        setReports(
          list.filter((r) => r.geoLocation?.coordinates?.length === 2),
        );
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err?.response?.data?.message ?? "Failed to load reports for map.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [district]);

  return (
    <div className="space-y-3">
      {/* Legend + count */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {Object.entries(SEVERITY_COLOR).map(([level, color]) => (
          <div key={level} className="flex items-center gap-1.5">
            <span
              className="inline-block h-3 w-3 rounded-full"
              style={{ background: color }}
            />
            <span className="text-xs text-gray-500 capitalize">
              {level.toLowerCase()}
            </span>
          </div>
        ))}
        {!loading && (
          <span className="ml-auto text-xs text-gray-400">
            {reports.length} geo-tagged report{reports.length !== 1 ? "s" : ""}
          </span>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Map container — fixed height */}
      <div
        className="relative overflow-hidden rounded-xl border border-gray-200 shadow-sm"
        style={{ height: 480 }}
      >
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/80">
            <span className="text-sm text-gray-400 animate-pulse">
              Loading reports…
            </span>
          </div>
        )}
        <MapContainer
          center={[25.5941, 85.1376]}
          zoom={8}
          style={{ height: "100%", width: "100%" }}
          scrollWheelZoom
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          />
          {reports.map((r) => {
            const [lng, lat] = r.geoLocation.coordinates;
            const sev = r.severity ?? r.disasterType;
            return (
              <CircleMarker
                key={r._id}
                center={[lat, lng]}
                radius={8}
                pathOptions={{
                  color: "white",
                  weight: 1.5,
                  fillColor: severityColor(r.severity ?? ""),
                  fillOpacity: 0.85,
                }}
              >
                <Popup>
                  <div className="min-w-[160px] text-sm">
                    <p className="font-semibold text-gray-800 capitalize">
                      {r.disasterType?.replace(/_/g, " ") ?? "Disaster"}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {r.district ?? "—"}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white"
                        style={{ background: severityColor(r.severity ?? "") }}
                      >
                        {r.severity ?? "Unknown"}
                      </span>
                      <span className="text-[11px] text-gray-400">
                        {relativeTime(r.createdAt)}
                      </span>
                    </div>
                    {r.description && (
                      <p className="mt-1.5 text-xs text-gray-600 line-clamp-2">
                        {r.description}
                      </p>
                    )}
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}
        </MapContainer>
      </div>
    </div>
  );
}
