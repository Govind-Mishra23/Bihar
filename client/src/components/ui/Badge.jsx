import { severityClasses, statusClasses, titleCase } from "@/utils/formatters";

/**
 * Badge — severity or status pill
 *
 * type  : "severity" | "status"
 * value : raw value from the DB (e.g. "critical" | "pending")
 */
export default function Badge({ type = "status", value = "", className = "" }) {
  const cls =
    type === "severity" ? severityClasses(value) : statusClasses(value);

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${cls.bg} ${cls.text} ${className}`}
    >
      <span className={`status-dot ${cls.dot}`} />
      {titleCase(value)}
    </span>
  );
}
