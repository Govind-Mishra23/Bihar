import useToast from "@/hooks/useToast";
import Toast from "./Toast";

/**
 * ToastContainer — fixed top-right overlay.
 *
 * Mount once inside the tree that has <ToastProvider>.
 * Renders nothing when no toasts are active.
 */
export default function ToastContainer() {
  const { toasts, clear } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-label="Notifications"
      className="fixed right-4 top-4 z-50 flex flex-col gap-2"
    >
      {/* Clear-all button — only visible when ≥ 2 toasts */}
      {toasts.length >= 2 && (
        <div className="flex justify-end">
          <button
            onClick={clear}
            className="text-[10px] text-gray-400 hover:text-gray-600 transition-colors"
          >
            Clear all
          </button>
        </div>
      )}

      {toasts.map((t) => (
        <Toast key={t.id} toast={t} />
      ))}
    </div>
  );
}
