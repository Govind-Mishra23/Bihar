import { useState, useEffect, useCallback } from "react";
import useSocket from "@/hooks/useSocket";
import useAuth from "@/hooks/useAuth";
import { reportApi } from "@/services/report.service";
import ReportListItem from "./ReportListItem";
import Spinner from "@/components/ui/Spinner";
import { extractError } from "@/utils/formatters";

const PAGE_SIZE = 20;

/**
 * Paginated report feed with live WebSocket updates.
 *
 * Props
 * ─────
 * district  : string | undefined   — filter to one district
 * status    : string | undefined   — filter by status
 */
export default function ReportList({ district, status }) {
  const { token } = useAuth();

  // Join the district room if we have one
  const room = district ? `district:${district}` : null;
  const { subscribe } = useSocket({ room, enabled: Boolean(token) });

  const [reports, setReports] = useState([]);
  const [newIds, setNewIds] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);

  /* ── fetch ───────────────────────────────────────────────────────── */
  const fetchReports = useCallback(
    async (p = 1) => {
      setLoading(true);
      setError("");
      try {
        const params = { page: p, limit: PAGE_SIZE, sort: "-createdAt" };
        if (district) params.district = district;
        if (status) params.status = status;

        const res = await reportApi.list(params);
        const fetched = res.data?.data ?? [];
        const total = res.data?.total ?? fetched.length;

        setReports((prev) => (p === 1 ? fetched : [...prev, ...fetched]));
        setHasMore(p * PAGE_SIZE < total);
      } catch (err) {
        setError(extractError(err));
      } finally {
        setLoading(false);
      }
    },
    [district, status],
  );

  useEffect(() => {
    setPage(1);
    fetchReports(1);
  }, [fetchReports]);

  /* ── live events ─────────────────────────────────────────────────── */
  useEffect(() => {
    if (!subscribe) return;

    const unsub = subscribe("report:new", (report) => {
      setReports((prev) => [report, ...prev]);
      setNewIds((prev) => new Set([...prev, report._id]));

      // Remove "new" highlight after 8 s
      setTimeout(() => {
        setNewIds((prev) => {
          const next = new Set(prev);
          next.delete(report._id);
          return next;
        });
      }, 8000);
    });

    return unsub;
  }, [subscribe]);

  /* ── load more ───────────────────────────────────────────────────── */
  const loadMore = () => {
    const next = page + 1;
    setPage(next);
    fetchReports(next);
  };

  /* ── render ──────────────────────────────────────────────────────── */
  if (loading && reports.length === 0) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm text-gray-400">
        <Spinner size="md" />
        Loading reports…
      </div>
    );
  }

  if (error) {
    return <div className="px-4 py-6 text-xs text-red-600">{error}</div>;
  }

  if (reports.length === 0) {
    return (
      <div className="py-12 text-center text-sm text-gray-400">
        No reports found.
      </div>
    );
  }

  return (
    <div>
      <ul className="divide-y divide-gray-100">
        {reports.map((r) => (
          <ReportListItem key={r._id} report={r} isNew={newIds.has(r._id)} />
        ))}
      </ul>

      {hasMore && (
        <div className="border-t border-gray-100 px-4 py-3 text-center">
          <button
            onClick={loadMore}
            disabled={loading}
            className="btn-ghost px-4 py-1.5 text-xs"
          >
            {loading ? <Spinner size="sm" /> : "Load more"}
          </button>
        </div>
      )}
    </div>
  );
}
