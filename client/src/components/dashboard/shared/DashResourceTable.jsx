import Spinner from "@/components/ui/Spinner";
import { HiOutlineCube } from "react-icons/hi";

/**
 * DashResourceTable — reusable resource row list with alert-level badge.
 * Props: resources[], loading, error
 */
export default function DashResourceTable({ resources = [], loading, error }) {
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

  if (!resources.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 p-8 text-center">
        <HiOutlineCube className="h-6 w-6 text-gray-300" />
        <p className="text-xs text-gray-400">No resources found in your area</p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-gray-50">
      {resources.map((r) => (
        <div
          key={r._id}
          className="flex items-center justify-between px-4 py-3 transition hover:bg-gray-50/60"
        >
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-gray-800">
              {r.name ?? r.resourceType}
            </p>
            <p className="text-[11px] text-gray-400">
              {r.resourceType}
              {r.availableQty != null ? ` · Available: ${r.availableQty}` : ""}
              {[r.block, r.district].filter(Boolean).length > 0
                ? ` · ${[r.block, r.district].filter(Boolean).join(", ")}`
                : ""}
            </p>
          </div>

          <span
            className={`ml-4 shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ring-1 ${
              r.alertLevel === "CRITICAL"
                ? "bg-red-50 text-red-700 ring-red-200"
                : r.alertLevel === "WARNING"
                  ? "bg-amber-50 text-amber-700 ring-amber-200"
                  : "bg-green-50 text-green-700 ring-green-200"
            }`}
          >
            {r.alertLevel ?? "OK"}
          </span>
        </div>
      ))}
    </div>
  );
}
