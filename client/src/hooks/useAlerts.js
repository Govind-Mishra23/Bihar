import { useEffect } from "react";
import useSocket from "@/hooks/useSocket";
import useAuth from "@/hooks/useAuth";
import useToast from "@/hooks/useToast";

/**
 * useAlerts — WebSocket alert subscriptions → toast notifications.
 *
 * Subscribes to three server-pushed events:
 *   report:new      — a citizen submits or a new report enters the system
 *   risk:change     — a block/district risk score crosses an alert threshold
 *   resource:alert  — a resource drops to WARNING or CRITICAL stock level
 *
 * Mount this hook ONCE at the top of the authenticated layout (AppShell)
 * so toasts appear on every protected page.
 */
export function useAlerts() {
  const { token, user } = useAuth();
  const { toast }       = useToast();

  const room = user?.district ? `district:${user.district}` : null;
  const { subscribe } = useSocket({ room, enabled: Boolean(token) });

  useEffect(() => {
    if (!subscribe) return;

    /* ── New disaster report ────────────────────────────────────────── */
    const unsubReport = subscribe("report:new", (report) => {
      const type     = report.disasterType?.replace(/_/g, " ")  ?? "Incident";
      const loc      = report.location?.district ?? report.district ?? "";
      const severity = report.severity ?? "";
      toast({
        title:   "New Report",
        message: [type, loc, severity].filter(Boolean).join(" · "),
        variant: "report",
        duration: 7000,
      });
    });

    /* ── Risk score changed ─────────────────────────────────────────── */
    const unsubRisk = subscribe(
      "risk:change",
      ({ district, block, score, alertLevel }) => {
        const where = block ?? district ?? "District";
        toast({
          title:   "Risk Level Changed",
          message: `${where} — ${alertLevel ?? ""} (score ${score ?? "?"})`,
          variant: alertLevel === "CRITICAL" ? "error" : "warning",
          duration: 8000,
        });
      },
    );

    /* ── Resource stock alert ───────────────────────────────────────── */
    const unsubResource = subscribe(
      "resource:alert",
      ({ resourceType, alertLevel, district: d }) => {
        const res = resourceType?.replace(/_/g, " ") ?? "Resource";
        const loc = d ?? user?.district ?? "your district";
        toast({
          title:   "Resource Alert",
          message: `${res} is ${alertLevel ?? "low"} in ${loc}`,
          variant: "warning",
          duration: 8000,
        });
      },
    );

    return () => {
      unsubReport?.();
      unsubRisk?.();
      unsubResource?.();
    };
  }, [subscribe, toast, user?.district]);
}

export default useAlerts;
