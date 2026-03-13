import Badge from "@/components/ui/Badge";
import { formatDate, truncate } from "@/utils/formatters";

/**
 * Single row in the live report feed.
 * `isNew` highlights the row with a brand tint for 8 s after live arrival.
 */
export default function ReportListItem({ report, isNew = false }) {
  return (
    <li
      className={`flex items-start gap-3 px-4 py-3 transition-colors hover:bg-gray-50 ${
        isNew ? "bg-brand-50" : ""
      }`}
    >
      <div className="min-w-0 flex-1">
        {/* Metadata row */}
        <div className="mb-1 flex flex-wrap items-center gap-2">
          {isNew && (
            <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
              New
            </span>
          )}
          <Badge type="severity" value={report.severity ?? "unknown"} />
          <Badge type="status" value={report.status ?? "pending"} />
          {report.disasterType && (
            <span className="text-[11px] text-gray-400 capitalize">
              {report.disasterType.replace(/_/g, " ")}
            </span>
          )}
          {report.location?.district && (
            <span className="text-[11px] text-gray-400">
              · {report.location.district}
            </span>
          )}
        </div>

        {/* Report text */}
        <p className="text-xs leading-relaxed text-gray-700">
          {truncate(report.rawText, 140)}
        </p>
      </div>

      {/* Timestamp */}
      <time
        className="mt-0.5 shrink-0 text-[11px] text-gray-400"
        dateTime={report.createdAt}
      >
        {formatDate(report.createdAt, "relative")}
      </time>
    </li>
  );
}
