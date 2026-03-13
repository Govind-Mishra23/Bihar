/**
 * CampsMap.jsx
 * Leaflet map pinning all active/full relief camps.
 *
 * - CircleMarker approach (no Vite icon-bundling issues)
 * - Green  = ACTIVE (accepting people)
 * - Red    = FULL
 * - Gray   = other statuses
 * - Blue   = user's GPS location ("You are here")
 * - Popup per camp: name, status, address, distance, "Get Directions" button
 *   → Directions opens Google Maps with routing from user (or device location)
 */
import "leaflet/dist/leaflet.css";

import { useMemo } from "react";
import { MapContainer, TileLayer, CircleMarker, Popup } from "react-leaflet";

/* ── constants ─────────────────────────────────────────────── */
const BIHAR_CENTER = [25.5941, 85.1376];
const BIHAR_ZOOM = 8;

const STATUS_COLOR = {
  ACTIVE: "#22c55e", // green-500
  FULL: "#ef4444", // red-500
  SETTING_UP: "#f59e0b", // amber-400
  CLOSING: "#f97316", // orange-500
  INACTIVE: "#9ca3af", // gray-400
  CLOSED: "#9ca3af",
};

function campColor(status = "") {
  return STATUS_COLOR[status.toUpperCase()] ?? "#9ca3af";
}

function fmtDist(km) {
  if (km == null) return null;
  return km < 1
    ? `${Math.round(km * 1000)} m away`
    : `${km.toFixed(1)} km away`;
}

function directionsUrl(campLat, campLng, userCoords) {
  if (userCoords) {
    return `https://www.google.com/maps/dir/${userCoords.lat},${userCoords.lng}/${campLat},${campLng}`;
  }
  // Let Google Maps ask for current location
  return `https://www.google.com/maps/dir//${campLat},${campLng}`;
}

/* ── Component ─────────────────────────────────────────────── */
export default function CampsMap({ camps = [], userCoords = null }) {
  const center = useMemo(
    () => (userCoords ? [userCoords.lat, userCoords.lng] : BIHAR_CENTER),
    [userCoords],
  );
  const zoom = userCoords ? 12 : BIHAR_ZOOM;

  const campsWithCoords = useMemo(
    () => camps.filter((c) => c.geoLocation?.coordinates?.length === 2),
    [camps],
  );

  return (
    <MapContainer
      center={center}
      zoom={zoom}
      scrollWheelZoom={false}
      style={{ height: "320px", width: "100%", borderRadius: "1rem" }}
      className="z-0 overflow-hidden rounded-2xl border border-gray-100 shadow-sm"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      {/* ── Camp markers ─────────────────────────────────────── */}
      {campsWithCoords.map((camp) => {
        const [lng, lat] = camp.geoLocation.coordinates;
        const isFull = camp.status === "FULL";
        const color = campColor(camp.status);
        const dist = camp.distKm;

        return (
          <CircleMarker
            key={camp._id}
            center={[lat, lng]}
            radius={isFull ? 8 : 10}
            pathOptions={{
              color,
              fillColor: color,
              fillOpacity: 0.85,
              weight: 2,
            }}
          >
            <Popup>
              <div style={{ minWidth: 180 }}>
                <p style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>
                  {camp.name}
                </p>
                <p style={{ fontSize: 11, color: "#6b7280", marginBottom: 2 }}>
                  {[camp.block, camp.district].filter(Boolean).join(", ")}
                </p>
                {camp.address && (
                  <p
                    style={{ fontSize: 11, color: "#6b7280", marginBottom: 6 }}
                  >
                    {camp.address}
                  </p>
                )}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    marginBottom: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      padding: "2px 8px",
                      borderRadius: 999,
                      background: isFull ? "#fee2e2" : "#dcfce7",
                      color: isFull ? "#b91c1c" : "#15803d",
                    }}
                  >
                    {isFull
                      ? "FULL"
                      : camp.status === "ACTIVE"
                        ? "OPEN"
                        : camp.status}
                  </span>
                  {dist != null && (
                    <span
                      style={{
                        fontSize: 10,
                        color: "#4f46e5",
                        fontWeight: 600,
                      }}
                    >
                      {fmtDist(dist)}
                    </span>
                  )}
                </div>
                <div
                  style={{ fontSize: 11, color: "#374151", marginBottom: 8 }}
                >
                  Capacity: {camp.currentOccupancy ?? 0} /{" "}
                  {camp.totalCapacity ?? "?"}
                </div>
                <a
                  href={directionsUrl(lat, lng, userCoords)}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "block",
                    textAlign: "center",
                    background: "#2563eb",
                    color: "#fff",
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "5px 0",
                    borderRadius: 6,
                    textDecoration: "none",
                  }}
                >
                  🗺️ Get Directions
                </a>
              </div>
            </Popup>
          </CircleMarker>
        );
      })}

      {/* ── User location ─────────────────────────────────────── */}
      {userCoords && (
        <CircleMarker
          center={[userCoords.lat, userCoords.lng]}
          radius={9}
          pathOptions={{
            color: "#2563eb",
            fillColor: "#3b82f6",
            fillOpacity: 0.9,
            weight: 3,
          }}
        >
          <Popup>
            <p style={{ fontWeight: 700, fontSize: 12 }}>📍 You are here</p>
          </Popup>
        </CircleMarker>
      )}
    </MapContainer>
  );
}
