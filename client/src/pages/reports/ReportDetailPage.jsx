import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { reportApi } from "@/services/report.service";
import Spinner from "@/components/ui/Spinner";
import {
  severityClasses,
  statusClasses,
  titleCase,
  extractError,
  formatDate,
  relativeTime,
} from "@/utils/formatters";
import { ROLES, hasMinimumRole } from "@/utils/constants";

/* ─── helpers ──────────────────────────────────────────────────────────── */

/**
 * Returns the status values a given role may transition a report into.
 * Mirrors the FSM defined in the backend routes/report.routes.js.
 */
function getAvailableTransitions(role) {
  if (!hasMinimumRole(role, ROLES.BLOCK_OFFICER)) return [];
  const base = ["VERIFIED", "REJECTED", "DUPLICATE"];
  if (hasMinimumRole(role, ROLES.DISTRICT_OFFICER)) base.push("ACTIONED");
  if (role === ROLES.STATE_ADMIN) base.push("CLOSED");
  return base;
}

/* ─── shared small components ──────────────────────────────────────────── */

function StatusBadge({ status, large = false }) {
  const cls = statusClasses(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-medium ${
        large ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-xs"
      } ${cls.bg} ${cls.text}`}
    >
      <span className={`status-dot ${cls.dot}`} />
      {titleCase(status)}
    </span>
  );
}

function SeverityBadge({ severity }) {
  const cls = severityClasses(severity);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${cls.bg} ${cls.text}`}
    >
      <span className={`status-dot ${cls.dot}`} />
      {titleCase(severity)}
    </span>
  );
}

function InfoRow({ label, value }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 border-b border-gray-100 last:border-0">
      <dt className="text-xs font-medium text-gray-500 min-w-[120px]">
        {label}
      </dt>
      <dd className="text-sm text-gray-800 text-right break-all">
        {value ?? "—"}
      </dd>
    </div>
  );
}

/* ─── AI Analysis card ─────────────────────────────────────────────────── */

const SOURCE_STYLES = {
  GEMINI: "bg-violet-100 text-violet-700",
  RULE_BASED: "bg-amber-100  text-amber-700",
  FALLBACK_STUB: "bg-gray-100   text-gray-600",
};

function AiAnalysisCard({ ai }) {
  const [showReasoning, setShowReasoning] = useState(false);

  if (!ai) {
    return (
      <section className="card p-4">
        <h2 className="text-sm font-semibold text-gray-800 mb-1">
          AI Analysis
        </h2>
        <p className="text-xs text-gray-400 italic">Not yet processed by AI.</p>
      </section>
    );
  }

  const confidencePct = Math.round((ai.confidence ?? 0) * 100);
  const confidenceColor =
    confidencePct >= 70
      ? "bg-green-500"
      : confidencePct >= 40
        ? "bg-amber-500"
        : "bg-red-500";

  return (
    <section className="card p-4 space-y-4">
      {/* header */}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-gray-800">AI Analysis</h2>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            SOURCE_STYLES[ai.source] ?? SOURCE_STYLES.FALLBACK_STUB
          }`}
        >
          {ai.source ?? "UNKNOWN"}
          {ai.cachedResult && " · cached"}
        </span>
      </div>

      {/* summary */}
      {ai.shortSummary && (
        <p className="text-sm text-gray-700 leading-relaxed">
          {ai.shortSummary}
        </p>
      )}

      {/* confidence + urgency */}
      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="text-xs text-gray-500 mb-1">Confidence</p>
          <div className="h-2 w-full rounded-full bg-gray-100">
            <div
              className={`h-2 rounded-full ${confidenceColor} transition-all`}
              style={{ width: `${confidencePct}%` }}
            />
          </div>
          <p className="mt-0.5 text-xs text-gray-600">{confidencePct}%</p>
        </div>
        <div>
          <p className="text-xs text-gray-500 mb-1">Urgency Score</p>
          <p className="text-2xl font-bold text-gray-800 leading-none">
            {ai.urgencyScore ?? "—"}
            <span className="text-xs font-normal text-gray-400"> / 10</span>
          </p>
        </div>
      </div>

      {/* suggested classification */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-lg bg-gray-50 p-2 text-xs">
          <p className="text-gray-400 mb-0.5">Suggested Type</p>
          <p className="font-medium text-gray-700">
            {titleCase(ai.suggestedType ?? "—")}
          </p>
        </div>
        <div className="rounded-lg bg-gray-50 p-2 text-xs">
          <p className="text-gray-400 mb-0.5">Suggested Severity</p>
          <p className="font-medium text-gray-700">
            {titleCase(ai.suggestedSeverity ?? "—")}
          </p>
        </div>
      </div>

      {/* urgency flags */}
      {ai.urgencyFlags?.length > 0 && (
        <div>
          <p className="text-xs text-gray-500 mb-1.5">Urgency Flags</p>
          <div className="flex flex-wrap gap-1.5">
            {ai.urgencyFlags.map((f) => (
              <span
                key={f}
                className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700"
              >
                {f}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* keywords */}
      {ai.keywords?.length > 0 && (
        <div>
          <p className="text-xs text-gray-500 mb-1.5">Keywords</p>
          <div className="flex flex-wrap gap-1.5">
            {ai.keywords.map((k) => (
              <span
                key={k}
                className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600"
              >
                {k}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* reasoning — collapsible */}
      {ai.reasoning && (
        <div>
          <button
            onClick={() => setShowReasoning((s) => !s)}
            className="text-xs font-medium text-brand-600 hover:text-brand-700"
          >
            {showReasoning ? "Hide reasoning ↑" : "Show reasoning ↓"}
          </button>
          {showReasoning && (
            <p className="mt-2 rounded-lg bg-gray-50 p-3 text-xs text-gray-600 leading-relaxed">
              {ai.reasoning}
            </p>
          )}
        </div>
      )}

      {/* model meta */}
      <p className="text-[10px] text-gray-300">
        {ai.modelId && `Model: ${ai.modelId}`}
        {ai.modelVersion && ` v${ai.modelVersion}`}
        {ai.processedAt &&
          ` · Processed ${formatDate(ai.processedAt, "datetime")}`}
      </p>
    </section>
  );
}

/* ─── Verification Log timeline ────────────────────────────────────────── */

const ACTION_STYLES = {
  VERIFIED: "bg-green-100 text-green-700",
  REJECTED: "bg-red-100   text-red-700",
  ACTIONED: "bg-blue-100  text-blue-700",
  CLOSED: "bg-slate-200 text-slate-600",
  ASSIGNED: "bg-indigo-100 text-indigo-700",
  REVIEWED: "bg-cyan-100  text-cyan-700",
  ESCALATED: "bg-orange-100 text-orange-700",
  DUPLICATE: "bg-purple-100 text-purple-700",
  NOTE_ADDED: "bg-gray-100  text-gray-500",
};

function VerificationLog({ log }) {
  if (!log?.length) {
    return (
      <section className="card p-4">
        <h2 className="text-sm font-semibold text-gray-800 mb-2">
          Verification Log
        </h2>
        <p className="text-xs text-gray-400 italic">
          No activity recorded yet.
        </p>
      </section>
    );
  }

  const entries = [...log].reverse();

  return (
    <section className="card p-4">
      <h2 className="text-sm font-semibold text-gray-800 mb-4">
        Verification Log
        <span className="ml-2 text-xs font-normal text-gray-400">
          ({entries.length} {entries.length === 1 ? "entry" : "entries"})
        </span>
      </h2>
      <ol className="space-y-0">
        {entries.map((entry, i) => (
          <li key={i} className="relative flex gap-3 pb-5 last:pb-0">
            {/* connector line */}
            {i < entries.length - 1 && (
              <span
                className="absolute left-3 top-6 bottom-0 w-px bg-gray-200"
                aria-hidden
              />
            )}
            {/* index dot */}
            <span className="relative mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 ring-2 ring-white text-[10px] font-bold text-gray-500">
              {entries.length - i}
            </span>
            {/* content */}
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    ACTION_STYLES[entry.action] ?? "bg-gray-100 text-gray-500"
                  }`}
                >
                  {entry.action}
                </span>
                {entry.actorRole && (
                  <span className="text-[10px] text-gray-400">
                    {titleCase(entry.actorRole)}
                  </span>
                )}
                {entry.fromStatus && entry.toStatus && (
                  <span className="flex items-center gap-1 text-[10px] text-gray-400">
                    <StatusBadge status={entry.fromStatus} />
                    <span>→</span>
                    <StatusBadge status={entry.toStatus} />
                  </span>
                )}
              </div>
              {entry.note && (
                <p className="mt-1 text-xs text-gray-600">{entry.note}</p>
              )}
              <time className="mt-0.5 block text-[10px] text-gray-400">
                {formatDate(entry.timestamp, "datetime")}
              </time>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ─── Assign officer panel ─────────────────────────────────────────────── */

function AssignPanel({ reportId, currentAssignee, onSuccess }) {
  const [officerId, setOfficerId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const id = officerId.trim();
    if (!/^[a-f0-9]{24}$/i.test(id)) {
      setError("Enter a valid 24-character officer user ID.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      await reportApi.assign(reportId, { officerId: id });
      setOfficerId("");
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
      onSuccess();
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="card p-4 space-y-3">
      <h2 className="text-sm font-semibold text-gray-800">
        {currentAssignee ? "Reassign Officer" : "Assign Officer"}
      </h2>
      <form onSubmit={handleSubmit} className="space-y-2">
        <input
          value={officerId}
          onChange={(e) => {
            setOfficerId(e.target.value);
            if (error) setError("");
          }}
          placeholder="Officer user ID (24-char hex)"
          className="input w-full text-xs"
          spellCheck={false}
        />
        {error && <p className="text-xs text-red-600">{error}</p>}
        {success && (
          <p className="text-xs text-green-600">
            Officer assigned successfully.
          </p>
        )}
        <button
          type="submit"
          disabled={submitting || !officerId.trim()}
          className="btn btn-primary w-full py-1.5 text-xs"
        >
          {submitting ? "Assigning…" : currentAssignee ? "Reassign" : "Assign"}
        </button>
      </form>
    </div>
  );
}

/* ─── Status transition panel ──────────────────────────────────────────── */

const TRANSITION_BTN_STYLES = {
  VERIFIED: {
    label: "Verify",
    cls: "border-green-300  bg-green-50  text-green-700  hover:bg-green-100",
  },
  REJECTED: {
    label: "Reject",
    cls: "border-red-300    bg-red-50    text-red-700    hover:bg-red-100",
  },
  DUPLICATE: {
    label: "Mark Duplicate",
    cls: "border-purple-300 bg-purple-50 text-purple-700 hover:bg-purple-100",
  },
  ACTIONED: {
    label: "Mark Actioned",
    cls: "border-blue-300   bg-blue-50   text-blue-700   hover:bg-blue-100",
  },
  CLOSED: {
    label: "Close",
    cls: "border-slate-300  bg-slate-50  text-slate-700  hover:bg-slate-100",
  },
};

function StatusTransitionPanel({
  reportId,
  currentStatus,
  userRole,
  onSuccess,
}) {
  const transitions = getAvailableTransitions(userRole).filter(
    (s) => s !== currentStatus,
  );
  const [pending, setPending] = useState(null);
  const [note, setNote] = useState("");
  const [duplicateOfId, setDuplicateOfId] = useState("");
  const [eventId, setEventId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (!transitions.length) return null;

  const reset = () => {
    setPending(null);
    setNote("");
    setDuplicateOfId("");
    setEventId("");
    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    const payload = { status: pending };

    if (note.trim().length >= 3) payload.note = note.trim();

    if (pending === "DUPLICATE") {
      if (!/^[a-f0-9]{24}$/i.test(duplicateOfId.trim())) {
        setError("Duplicate report ID must be a valid 24-character hex ID.");
        return;
      }
      payload.duplicateOfId = duplicateOfId.trim();
    }

    if (pending === "ACTIONED") {
      if (!/^[a-f0-9]{24}$/i.test(eventId.trim())) {
        setError("Event/disaster ID must be a valid 24-character hex ID.");
        return;
      }
      payload.eventId = eventId.trim();
    }

    setSubmitting(true);
    try {
      await reportApi.updateStatus(reportId, payload);
      reset();
      onSuccess();
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="card p-4 space-y-3">
      <h2 className="text-sm font-semibold text-gray-800">Actions</h2>

      {/* transition buttons */}
      <div className="flex flex-wrap gap-2">
        {transitions.map((t) => {
          const cfg = TRANSITION_BTN_STYLES[t] ?? {
            label: titleCase(t),
            cls: "border-gray-300 bg-white text-gray-700 hover:bg-gray-50",
          };
          const isSel = pending === t;
          return (
            <button
              key={t}
              onClick={() => {
                setPending(isSel ? null : t);
                setError("");
              }}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${cfg.cls} ${
                isSel ? "ring-2 ring-brand-400 ring-offset-1" : ""
              }`}
            >
              {cfg.label}
            </button>
          );
        })}
      </div>

      {/* confirmation sub-form */}
      {pending && (
        <form
          onSubmit={handleSubmit}
          className="space-y-3 border-t border-gray-100 pt-3"
        >
          <p className="text-xs text-gray-500">
            Confirm: set status to{" "}
            <strong className="text-gray-800">{titleCase(pending)}</strong>
          </p>

          {/* DUPLICATE — require duplicateOfId */}
          {pending === "DUPLICATE" && (
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Original report ID <span className="text-red-500">*</span>
              </label>
              <input
                value={duplicateOfId}
                onChange={(e) => setDuplicateOfId(e.target.value)}
                placeholder="24-char hex report ID"
                className="input w-full text-xs"
                required
                spellCheck={false}
              />
            </div>
          )}

          {/* ACTIONED — require eventId */}
          {pending === "ACTIONED" && (
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Disaster event ID <span className="text-red-500">*</span>
              </label>
              <input
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
                placeholder="24-char hex disaster ID"
                className="input w-full text-xs"
                required
                spellCheck={false}
              />
            </div>
          )}

          {/* Note — optional for all transitions */}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Note{" "}
              <span className="font-normal text-gray-400">
                (optional, 3–1000 chars)
              </span>
            </label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              placeholder="Reason or remarks…"
              className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-xs shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
            <p className="mt-0.5 text-right text-[10px] text-gray-300">
              {note.length}/1000
            </p>
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={submitting}
              className="btn btn-primary flex-1 py-1.5 text-xs"
            >
              {submitting ? "Submitting…" : "Confirm"}
            </button>
            <button
              type="button"
              onClick={reset}
              className="btn flex-1 rounded-lg border border-gray-300 py-1.5 text-xs text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/* ─── Main page ────────────────────────────────────────────────────────── */

export default function ReportDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await reportApi.getById(id);
      setReport(res.data?.report ?? res.data);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="page-container flex items-center justify-center py-32">
        <Spinner size="lg" />
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="page-container py-12 text-center">
        <p className="text-sm text-red-600">{error || "Report not found."}</p>
        <button
          onClick={() => navigate(-1)}
          className="mt-4 text-xs text-brand-600 hover:underline"
        >
          Go back
        </button>
      </div>
    );
  }

  const canDoActions = hasMinimumRole(user?.role, ROLES.BLOCK_OFFICER);
  const coords = report.geoLocation?.coordinates; // [lng, lat]
  const lng = coords?.[0];
  const lat = coords?.[1];

  return (
    <div className="page-container space-y-6">
      {/* ── Page header ───────────────────────────────────────────────── */}
      <div className="flex items-start gap-4">
        <button
          onClick={() => navigate(-1)}
          className="mt-1 shrink-0 rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          aria-label="Go back"
        >
          ←
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <h1 className="text-lg font-bold text-gray-900">
              {titleCase(report.disasterType)}
            </h1>
            <SeverityBadge severity={report.severity} />
            <StatusBadge status={report.status} large />
          </div>
          <p className="text-xs text-gray-500">
            {titleCase(report.reporterRole ?? "")}&nbsp;·&nbsp;
            {report.district}
            {report.block ? `, ${report.block}` : ""}
            &nbsp;·&nbsp;
            {relativeTime(report.createdAt)}
          </p>
        </div>

        {lat != null && (
          <Link
            to={`/reports/nearby?lat=${lat}&lng=${lng}&radiusKm=10`}
            className="shrink-0 text-xs text-brand-600 hover:underline whitespace-nowrap"
          >
            Nearby reports →
          </Link>
        )}
      </div>

      {/* ── Two-column body ───────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* ── Left (2/3): main content ───────────────────────────────── */}
        <div className="lg:col-span-2 space-y-6">
          {/* Raw report text */}
          <section className="card p-4 space-y-2">
            <h2 className="text-sm font-semibold text-gray-800">Report Text</h2>
            <blockquote className="whitespace-pre-wrap rounded-lg border-l-4 border-brand-400 bg-gray-50 px-4 py-3 font-mono text-sm leading-relaxed text-gray-700">
              {report.rawText}
            </blockquote>
          </section>

          {/* Images */}
          {report.images?.length > 0 && (
            <section className="card p-4 space-y-3">
              <h2 className="text-sm font-semibold text-gray-800">
                Images ({report.images.length})
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {report.images.map((img, i) => (
                  <figure
                    key={i}
                    className="overflow-hidden rounded-lg bg-gray-100"
                  >
                    <a href={img.url} target="_blank" rel="noopener noreferrer">
                      <img
                        src={img.url}
                        alt={img.caption || `Image ${i + 1}`}
                        className="h-32 w-full object-cover transition-opacity hover:opacity-90"
                        onError={(e) => {
                          e.target.style.display = "none";
                        }}
                      />
                    </a>
                    {img.caption && (
                      <figcaption className="truncate px-2 py-1 text-[10px] text-gray-500">
                        {img.caption}
                      </figcaption>
                    )}
                  </figure>
                ))}
              </div>
            </section>
          )}

          {/* AI Analysis */}
          <AiAnalysisCard ai={report.aiProcessedData} />

          {/* Verification Log */}
          <VerificationLog log={report.verificationLog} />
        </div>

        {/* ── Right (1/3): meta + actions ───────────────────────────── */}
        <div className="space-y-4">
          {/* Report details */}
          <section className="card p-4">
            <h2 className="text-sm font-semibold text-gray-800 mb-3">
              Details
            </h2>
            <dl>
              <InfoRow
                label="Report ID"
                value={
                  <span className="break-all font-mono text-xs">
                    {report._id}
                  </span>
                }
              />
              <InfoRow
                label="Disaster Type"
                value={titleCase(report.disasterType)}
              />
              <InfoRow label="District" value={report.district} />
              <InfoRow label="Block" value={report.block} />
              {lat != null && (
                <InfoRow
                  label="Coordinates"
                  value={`${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`}
                />
              )}
              <InfoRow
                label="Reporter Role"
                value={titleCase(report.reporterRole)}
              />
              <InfoRow
                label="Submitted"
                value={formatDate(report.createdAt, "datetime")}
              />
              {report.statusUpdatedAt && (
                <InfoRow
                  label="Status Updated"
                  value={formatDate(report.statusUpdatedAt, "datetime")}
                />
              )}
            </dl>
          </section>

          {/* Linked disaster (present when status = ACTIONED) */}
          {report.eventId && (
            <div className="card p-4 space-y-1">
              <h2 className="text-sm font-semibold text-gray-800">
                Linked Disaster Event
              </h2>
              <Link
                to={`/disasters/${
                  typeof report.eventId === "object"
                    ? report.eventId._id
                    : report.eventId
                }`}
                className="break-all font-mono text-xs text-brand-600 hover:underline"
              >
                {typeof report.eventId === "object"
                  ? report.eventId._id
                  : report.eventId}
              </Link>
              {report.promotedAt && (
                <p className="text-[10px] text-gray-400">
                  Actioned {formatDate(report.promotedAt, "datetime")}
                </p>
              )}
            </div>
          )}

          {/* Duplicate link (present when status = DUPLICATE) */}
          {report.duplicateOfId && (
            <div className="card p-4 space-y-1">
              <h2 className="text-sm font-semibold text-gray-800">
                Duplicate Of
              </h2>
              <Link
                to={`/reports/${
                  typeof report.duplicateOfId === "object"
                    ? report.duplicateOfId._id
                    : report.duplicateOfId
                }`}
                className="break-all font-mono text-xs text-brand-600 hover:underline"
              >
                {typeof report.duplicateOfId === "object"
                  ? report.duplicateOfId._id
                  : report.duplicateOfId}
              </Link>
            </div>
          )}

          {/* Assignment info */}
          <div className="card p-4 space-y-2">
            <h2 className="text-sm font-semibold text-gray-800">Assignment</h2>
            {report.assignedTo ? (
              <dl>
                <InfoRow
                  label="Assigned To"
                  value={
                    typeof report.assignedTo === "object"
                      ? (report.assignedTo.name ??
                        report.assignedTo.email ??
                        report.assignedTo._id)
                      : report.assignedTo
                  }
                />
                {report.assignedAt && (
                  <InfoRow
                    label="Assigned At"
                    value={formatDate(report.assignedAt, "datetime")}
                  />
                )}
              </dl>
            ) : (
              <p className="text-xs italic text-gray-400">Not yet assigned.</p>
            )}
          </div>

          {/* Assign / reassign form — BLOCK_OFFICER+ */}
          {canDoActions && (
            <AssignPanel
              reportId={report._id}
              currentAssignee={report.assignedTo}
              onSuccess={load}
            />
          )}

          {/* Status transition actions — BLOCK_OFFICER+ */}
          {canDoActions && (
            <StatusTransitionPanel
              reportId={report._id}
              currentStatus={report.status}
              userRole={user?.role}
              onSuccess={load}
            />
          )}
        </div>
      </div>
    </div>
  );
}
