/**
 * DashStatCard — headline number widget.
 * Colors: brand | amber | red | green | gray
 */
const COLORS = {
  brand: "bg-brand-50  text-brand-700  ring-brand-200",
  amber: "bg-amber-50  text-amber-700  ring-amber-200",
  red: "bg-red-50    text-red-700    ring-red-200",
  green: "bg-green-50  text-green-700  ring-green-200",
  gray: "bg-gray-50   text-gray-700   ring-gray-200",
};

export default function DashStatCard({
  label,
  value,
  sub,
  color = "brand",
  loading,
}) {
  return (
    <div className={`card ring-1 p-4 ${COLORS[color] ?? COLORS.brand}`}>
      <p className="text-[11px] font-medium uppercase tracking-wide opacity-70">
        {label}
      </p>
      <p className="mt-1 text-3xl font-black tabular-nums leading-none">
        {loading ? (
          <span className="inline-block h-7 w-10 animate-pulse rounded bg-current opacity-20" />
        ) : (
          (value ?? "—")
        )}
      </p>
      {sub && <p className="mt-0.5 text-[11px] opacity-60">{sub}</p>}
    </div>
  );
}
