/**
 * DashHeroCard — gradient welcome banner reused by all role dashboards.
 * Props:
 *   name       – user's display name
 *   roleLabel  – human-readable role string
 *   area       – block / district string
 *   subtitle   – optional tagline
 *   children   – optional extra content rendered below subtitle
 */
export default function DashHeroCard({
  name,
  roleLabel,
  area,
  subtitle,
  children,
}) {
  return (
    <div className="rounded-2xl bg-gradient-to-br from-brand-600 via-indigo-600 to-violet-700 px-6 py-5 text-white shadow-lg">
      <p className="text-[11px] font-semibold uppercase tracking-widest opacity-70">
        {roleLabel}
      </p>
      <h1 className="mt-1 text-xl font-black leading-tight">
        {name ? `Welcome, ${name.split(" ")[0]}` : "Dashboard"}
      </h1>
      {area && <p className="mt-0.5 text-sm font-medium opacity-80">{area}</p>}
      {subtitle && <p className="mt-2 text-[11px] opacity-60">{subtitle}</p>}
      {children}
    </div>
  );
}
