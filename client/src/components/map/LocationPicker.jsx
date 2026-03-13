/**
 * LocationPicker.jsx
 * Interactive Leaflet map for picking a GPS location.
 *
 * - Click anywhere on the map to drop/move the pin
 * - "Use my location" button to snap to device GPS
 * - Exposes { lat, lng } via onChange(lat, lng)
 */
import "leaflet/dist/leaflet.css";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  useMapEvents,
  useMap,
} from "react-leaflet";
import L from "leaflet";

/* ── fix default icon path broken by Vite bundling ────────────── */
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  iconRetinaUrl:
    "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
});

const BIHAR_CENTER = [25.5941, 85.1376];

/* ── inner component: listens for map clicks ───────────────────── */
function ClickHandler({ onPick }) {
  useMapEvents({
    click(e) {
      onPick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

/* ── inner component: flies to a new center when coords change ─── */
function FlyTo({ coords }) {
  const map = useMap();
  useEffect(() => {
    if (coords) map.flyTo(coords, 15, { duration: 1 });
  }, [map, coords]);
  return null;
}

export default function LocationPicker({ lat, lng, onChange }) {
  const [locating, setLocating] = useState(false);
  const [locErr, setLocErr] = useState("");
  const flyTarget = useRef(null);
  const [flyCoords, setFlyCoords] = useState(null);

  const hasPin = lat !== "" && lng !== "";

  const handlePick = useCallback(
    (newLat, newLng) => {
      onChange(
        String(parseFloat(newLat).toFixed(6)),
        String(parseFloat(newLng).toFixed(6)),
      );
    },
    [onChange],
  );

  const handleMyLocation = () => {
    if (!navigator.geolocation) {
      setLocErr("Geolocation is not supported by your browser.");
      return;
    }
    setLocating(true);
    setLocErr("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        handlePick(latitude, longitude);
        setFlyCoords([latitude, longitude]);
        flyTarget.current = [latitude, longitude];
        setLocating(false);
      },
      () => {
        setLocErr(
          "Could not get your location. Allow location access and try again.",
        );
        setLocating(false);
      },
      { timeout: 10000 },
    );
  };

  return (
    <div className="space-y-2">
      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <p className="text-xs text-gray-500">
          Click on the map to pin the camp location, or use GPS.
        </p>
        <button
          type="button"
          onClick={handleMyLocation}
          disabled={locating}
          className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:opacity-50"
        >
          {locating ? (
            <>
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
              Locating…
            </>
          ) : (
            <>📍 Use my location</>
          )}
        </button>
      </div>

      {locErr && <p className="text-xs text-red-600">{locErr}</p>}

      {/* Map */}
      <div className="overflow-hidden rounded-xl border border-gray-200 shadow-sm">
        <MapContainer
          center={hasPin ? [parseFloat(lat), parseFloat(lng)] : BIHAR_CENTER}
          zoom={hasPin ? 15 : 8}
          scrollWheelZoom={true}
          style={{ height: "280px", width: "100%" }}
          className="z-0"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <ClickHandler onPick={handlePick} />
          {flyCoords && <FlyTo coords={flyCoords} />}
          {hasPin && (
            <Marker
              position={[parseFloat(lat), parseFloat(lng)]}
              draggable
              eventHandlers={{
                dragend(e) {
                  const { lat: la, lng: lo } = e.target.getLatLng();
                  handlePick(la, lo);
                },
              }}
            />
          )}
        </MapContainer>
      </div>

      {/* Coordinate display */}
      {hasPin ? (
        <div className="flex items-center gap-4 rounded-lg bg-brand-50 px-3 py-2 text-xs font-mono text-brand-700">
          <span>Lat: {parseFloat(lat).toFixed(6)}</span>
          <span>Lng: {parseFloat(lng).toFixed(6)}</span>
          <button
            type="button"
            onClick={() => onChange("", "")}
            className="ml-auto text-gray-400 hover:text-red-500"
            title="Clear pin"
          >
            ✕ Clear
          </button>
        </div>
      ) : (
        <p className="text-center text-xs text-amber-600">
          ⚠️ No location pinned — camp won't appear on the map for citizens.
        </p>
      )}
    </div>
  );
}
