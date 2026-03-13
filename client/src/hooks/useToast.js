import { useContext } from "react";
import { ToastContext } from "@/context/ToastContext";

/**
 * useToast — consume the ToastContext.
 *
 * Returns: { toasts, toast(opts), dismiss(id), clear() }
 *
 * toast({ title, message?, variant?, duration? })
 *   variant: "info" | "success" | "warning" | "error" | "report" | "risk" | "resource"
 *   duration: ms before auto-dismiss (0 = persistent)
 */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

export default useToast;
