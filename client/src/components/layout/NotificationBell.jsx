import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { notificationApi } from "@/services/info.service";
import { relativeTime } from "@/utils/formatters";

/* ─── type visual config ────────────────────────────────────────────────── */

const TYPE_CONFIG = {
  ALERT: {
    dot: "bg-red-500",
    icon: (
      <svg
        className="h-4 w-4 text-red-500"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
        />
      </svg>
    ),
  },
  ESCALATION: {
    dot: "bg-orange-500",
    icon: (
      <svg
        className="h-4 w-4 text-orange-500"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M5 10l7-7m0 0l7 7m-7-7v18"
        />
      </svg>
    ),
  },
  ASSIGNMENT: {
    dot: "bg-indigo-500",
    icon: (
      <svg
        className="h-4 w-4 text-indigo-500"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
        />
      </svg>
    ),
  },
  UPDATE: {
    dot: "bg-blue-500",
    icon: (
      <svg
        className="h-4 w-4 text-blue-500"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M13 16h-1v-4h-1m1-4h.01M12 2a10 10 0 100 20A10 10 0 0012 2z"
        />
      </svg>
    ),
  },
  REMINDER: {
    dot: "bg-amber-500",
    icon: (
      <svg
        className="h-4 w-4 text-amber-500"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
        />
      </svg>
    ),
  },
  SYSTEM: {
    dot: "bg-gray-400",
    icon: (
      <svg
        className="h-4 w-4 text-gray-400"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
        />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
        />
      </svg>
    ),
  },
};

const PRIORITY_BADGE = {
  URGENT: "bg-red-100 text-red-700",
  HIGH: "bg-orange-100 text-orange-700",
  NORMAL: "bg-blue-100 text-blue-700",
  LOW: "bg-gray-100 text-gray-500",
};

/* ─── derive deep-link path from notification fields ────────────────────── */
function resolveLink(n) {
  if (n.actionUrl) return n.actionUrl;
  if (n.eventId)
    return `/disasters/${typeof n.eventId === "object" ? n.eventId._id : n.eventId}`;
  if (n.reportId)
    return `/reports/${typeof n.reportId === "object" ? n.reportId._id : n.reportId}`;
  if (n.resourceId)
    return `/resources/${typeof n.resourceId === "object" ? n.resourceId._id : n.resourceId}`;
  if (n.campId)
    return `/relief-camps/${typeof n.campId === "object" ? n.campId._id : n.campId}`;
  return null;
}

/* ─── single notification item ──────────────────────────────────────────── */
function NotifItem({ notif, onMarkRead }) {
  const navigate = useNavigate();
  const cfg = TYPE_CONFIG[notif.type] ?? TYPE_CONFIG.SYSTEM;
  const link = resolveLink(notif);

  const handleClick = () => {
    if (!notif.isRead) onMarkRead(notif._id);
    if (link) navigate(link);
  };

  return (
    <li
      onClick={handleClick}
      className={`flex cursor-pointer gap-3 px-4 py-3 transition-colors hover:bg-gray-50 ${
        !notif.isRead ? "bg-blue-50/50" : ""
      }`}
    >
      {/* type icon */}
      <span className="mt-0.5 shrink-0">{cfg.icon}</span>

      {/* content */}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p
            className={`text-xs font-medium leading-snug ${notif.isRead ? "text-gray-700" : "text-gray-900"}`}
          >
            {notif.title}
          </p>
          {!notif.isRead && (
            <span
              className={`mt-0.5 shrink-0 h-2 w-2 rounded-full ${cfg.dot}`}
            />
          )}
        </div>
        <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-gray-500">
          {notif.body}
        </p>
        <div className="mt-1 flex items-center gap-2">
          {notif.priority && notif.priority !== "NORMAL" && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase ${PRIORITY_BADGE[notif.priority] ?? PRIORITY_BADGE.NORMAL}`}
            >
              {notif.priority}
            </span>
          )}
          <span className="text-[10px] text-gray-400">
            {relativeTime(notif.createdAt)}
          </span>
          {link && (
            <span className="ml-auto text-[10px] text-brand-600">View →</span>
          )}
        </div>
      </div>
    </li>
  );
}

/* ─── main bell component ───────────────────────────────────────────────── */
export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [markingAll, setMarkingAll] = useState(false);
  const wrapperRef = useRef(null);

  /* fetch */
  const fetchNotifs = useCallback(async () => {
    try {
      const res = await notificationApi.getMy(20);
      setNotifications(res.data?.data ?? []);
    } catch {
      // silently fail — bell should not block the whole UI
    }
  }, []);

  useEffect(() => {
    fetchNotifs();
    const id = setInterval(fetchNotifs, 30_000);
    return () => clearInterval(id);
  }, [fetchNotifs]);

  /* close on click-outside */
  useEffect(() => {
    if (!open) return;
    const handler = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  /* mark one read — optimistic */
  const handleMarkRead = useCallback((id) => {
    setNotifications((prev) =>
      prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)),
    );
    notificationApi.markRead(id).catch(() => {
      // revert on failure
      setNotifications((prev) =>
        prev.map((n) => (n._id === id ? { ...n, isRead: false } : n)),
      );
    });
  }, []);

  /* mark all read */
  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    try {
      await notificationApi.markAllRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch {
      // no-op
    } finally {
      setMarkingAll(false);
    }
  };

  const unread = notifications.filter((n) => !n.isRead).length;

  return (
    <div ref={wrapperRef} className="relative">
      {/* ── Bell button ── */}
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-full p-1.5 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 focus:outline-none"
        aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}
      >
        {/* bell svg */}
        <svg
          className="h-5 w-5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.8}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
          />
        </svg>

        {/* unread badge */}
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[9px] font-bold text-white ring-2 ring-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {/* ── Dropdown ── */}
      {open && (
        <div className="absolute right-0 top-full mt-2 w-80 origin-top-right rounded-xl border border-gray-200 bg-white shadow-lg ring-1 ring-black/5 z-50">
          {/* header */}
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2.5">
            <span className="text-xs font-semibold text-gray-800">
              Notifications
              {unread > 0 && (
                <span className="ml-1.5 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-600">
                  {unread} new
                </span>
              )}
            </span>
            {unread > 0 && (
              <button
                onClick={handleMarkAllRead}
                disabled={markingAll}
                className="text-[11px] font-medium text-brand-600 hover:text-brand-700 disabled:opacity-50"
              >
                {markingAll ? "Marking…" : "Mark all read"}
              </button>
            )}
          </div>

          {/* list */}
          <ul className="max-h-[420px] overflow-y-auto divide-y divide-gray-50">
            {notifications.length === 0 ? (
              <li className="px-4 py-8 text-center text-xs text-gray-400">
                No notifications
              </li>
            ) : (
              notifications.map((n) => (
                <NotifItem key={n._id} notif={n} onMarkRead={handleMarkRead} />
              ))
            )}
          </ul>

          {/* footer */}
          {notifications.length > 0 && (
            <div className="border-t border-gray-100 px-4 py-2 text-center">
              <button
                onClick={() => {
                  setOpen(false);
                  fetchNotifs();
                }}
                className="text-[11px] text-gray-400 hover:text-gray-600"
              >
                Refresh
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
