/**
 * DashSectionHeader — section label row with optional right-side action.
 */
export default function DashSectionHeader({ title, action }) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-[11px] font-semibold uppercase tracking-widest text-gray-400">
        {title}
      </h2>
      {action}
    </div>
  );
}
