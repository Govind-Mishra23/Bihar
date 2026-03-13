import Spinner from "@/components/ui/Spinner";
import { HiOutlineLocationMarker } from "react-icons/hi";

/**
 * DashCampTable — reusable camp row list with capacity bar.
 * Props: camps[], loading, error
 */
export default function DashCampTable({ camps = [], loading, error }) {
  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Spinner size="md" />
      </div>
    );
  }

  if (error) {
    return <p className="p-4 text-xs text-red-500">{error}</p>;
  }

  if (!camps.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 p-8 text-center">
        <HiOutlineLocationMarker className="h-6 w-6 text-gray-300" />
        <p className="text-xs text-gray-400">No camps found in your area</p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-gray-50">
      {camps.map((c) => {
        const pct =
          c.totalCapacity > 0
            ? Math.round((c.currentOccupancy / c.totalCapacity) * 100)
            : 0;
        const isFull = c.status === "FULL";
        const isActive = c.status === "ACTIVE";

        return (
          <div
            key={c._id}
            className="flex items-center justify-between px-4 py-3 transition hover:bg-gray-50/60"
          >
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-gray-800">
                {c.name}
              </p>
              <p className="text-[11px] text-gray-400">
                {[c.block, c.district].filter(Boolean).join(", ")}
              </p>
            </div>

            <div className="ml-4 flex shrink-0 items-center gap-3">
              <div className="hidden w-24 sm:block">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                  <div
                    className={`h-1.5 rounded-full ${
                      pct >= 90
                        ? "bg-red-500"
                        : pct >= 70
                          ? "bg-amber-400"
                          : "bg-green-500"
                    }`}
                    style={{ width: `${Math.min(pct, 100)}%` }}
                  />
                </div>
                <p className="mt-0.5 text-right text-[10px] text-gray-400">
                  {c.currentOccupancy ?? 0}/{c.totalCapacity ?? "?"}
                </p>
              </div>

              <span
                className={`rounded-full px-2 py-0.5 text-[9px] font-bold ring-1 ${
                  isFull
                    ? "bg-red-50 text-red-700 ring-red-200"
                    : isActive
                      ? "bg-green-50 text-green-700 ring-green-200"
                      : "bg-gray-100 text-gray-500 ring-gray-200"
                }`}
              >
                {isFull ? "FULL" : isActive ? "OPEN" : c.status}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
