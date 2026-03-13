import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import { disasterApi } from "@/services/disaster.service";
import Spinner from "@/components/ui/Spinner";
import {
  severityClasses,
  disasterStatusClasses,
  titleCase,
  extractError,
  formatDate,
  truncate,
} from "@/utils/formatters";
import { DISASTER_STATUSES, ROLES, hasMinimumRole } from "@/utils/constants";

/* ─────────────────────────────────────────────────────────────────────────
   Sub-components
   ───────────────────────────────────────────────────────────────────────── */

function StatusBadge({ status, large = false }) {
  const cls = disasterStatusClasses(status);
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
      <dd className="text-sm text-gray-800 text-right">{value ?? "—"}</dd>
    </div>
  );
}

/* ── Status-change form ───────────────────────────────────────────── */
function StatusChangePanel({ currentStatus, disasterId, onSuccess }) {
  const [status, setStatus] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!status) return;
    setError("");
    setSubmitting(true);
    try {
      await disasterApi.updateStatus(disasterId, {
        status,
        ...(note.trim() && { note: note.trim() }),
      });
      setStatus("");
      setNote("");
      onSuccess();
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          New Status
        </label>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        >
          <option value="">Select status…</option>
          {DISASTER_STATUSES.filter((s) => s.value !== currentStatus).map(
            (s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ),
          )}
        </select>
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Note (optional)
        </label>
        <textarea
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          placeholder="Reason for status change…"
          className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        />
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={!status || submitting}
        className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
      >
        {submitting && (
          <Spinner size="sm" className="border-white border-t-transparent" />
        )}
        {submitting ? "Updating…" : "Update Status"}
      </button>
    </form>
  );
}

/* ── Field-update form ────────────────────────────────────────────── */
function FieldUpdatePanel({ disasterId, onSuccess }) {
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (note.trim().length < 5) {
      setError("Note must be at least 5 characters.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      await disasterApi.addFieldUpdate(disasterId, note.trim());
      setNote("");
      onSuccess();
    } catch (err) {
      setError(extractError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          Field Update Note
        </label>
        <textarea
          rows={3}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            if (error) setError("");
          }}
          maxLength={1000}
          placeholder="Describe latest on-ground situation, resource needs, access constraints…"
          className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        />
        <div className="mt-1 flex justify-between">
          {error ? <p className="text-xs text-red-600">{error}</p> : <span />}
          <span className="text-xs text-gray-400">{note.length}/1000</span>
        </div>
      </div>
      <button
        type="submit"
        disabled={submitting || note.trim().length < 5}
        className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
      >
        {submitting && (
          <Spinner size="sm" className="border-white border-t-transparent" />
        )}
        {submitting ? "Submitting…" : "Add Field Update"}
      </button>
    </form>
  );
}

/* ── Timeline ─────────────────────────────────────────────────────── */
function TimelineItem({ entry }) {
  const isStatusChange =
    entry.event === "STATUS_CHANGED" || (entry.fromStatus && entry.toStatus);
  return (
    <li className="relative flex gap-3 pb-6 last:pb-0">
      {/* Vertical line */}
      <div
        className="absolute left-3 top-6 bottom-0 w-px bg-gray-200 last-of-type:hidden"
        aria-hidden
      />

      {/* Dot */}
      <span
        className={`relative mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-2 ring-white ${
          isStatusChange ? "bg-brand-600" : "bg-gray-300"
        }`}
      >
        {isStatusChange ? (
          <svg
            className="h-3 w-3 text-white"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.5}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 5l7 7-7 7"
            />
          </svg>
        ) : (
          <svg
            className="h-3 w-3 text-white"
            fill="currentColor"
            viewBox="0 0 8 8"
          >
            <circle cx="4" cy="4" r="3" />
          </svg>
        )}
      </span>

      {/* Content */}
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-medium text-gray-800">
            {isStatusChange ? (
              <>
                Status changed
                {entry.fromStatus && (
                  <>
                    {" "}
                    from <StatusBadge status={entry.fromStatus} /> to{" "}
                    <StatusBadge status={entry.toStatus} />
                  </>
                )}
              </>
            ) : (
              titleCase(entry.event)
            )}
          </p>
          <time className="shrink-0 text-xs text-gray-400">
            {formatDate(entry.timestamp, "datetime")}
          </time>
        </div>
        {entry.note && (
          <p className="mt-1 text-sm text-gray-600">{entry.note}</p>
        )}
        {entry.actor && (
          <p className="mt-0.5 text-xs text-gray-400">
            by{" "}
            {typeof entry.actor === "object"
              ? `${entry.actor.name ?? entry.actor.email ?? "Unknown"} (${titleCase(entry.actorRole ?? "")})`
              : "Unknown"}
          </p>
        )}
      </div>
    </li>
  );
}

/* ── AI Classification card ───────────────────────────────────────── */
function AiClassificationCard({ ai }) {
  if (!ai?.label) return null;
  return (
    <div className="rounded-xl border border-violet-200 bg-violet-50 p-4 space-y-2">
      <div className="flex items-center gap-2">
        <svg
          className="h-4 w-4 text-violet-600"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.8}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
          />
        </svg>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-violet-700">
          AI Classification
        </h3>
      </div>
      <div className="flex flex-wrap gap-3 text-sm">
        <span className="text-violet-800">
          <span className="font-medium">Type:</span> {titleCase(ai.label)}
        </span>
        {ai.severity && (
          <span className="text-violet-800">
            <span className="font-medium">Severity:</span>{" "}
            {titleCase(ai.severity)}
          </span>
        )}
        {ai.confidence != null && (
          <span className="text-violet-800">
            <span className="font-medium">Confidence:</span>{" "}
            {(ai.confidence * 100).toFixed(0)}%
          </span>
        )}
      </div>
      {ai.reasoning && (
        <p className="text-xs text-violet-700 leading-relaxed">
          {ai.reasoning}
        </p>
      )}
      {ai.urgencyFlags?.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {ai.urgencyFlags.map((f) => (
            <span
              key={f}
              className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-red-700 tracking-wide"
            >
              {f}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
   Main page
   ───────────────────────────────────────────────────────────────────────── */
export default function DisasterDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const canAddFieldUpdate = hasMinimumRole(user?.role, ROLES.FIELD_OFFICER);
  const canChangeStatus = hasMinimumRole(user?.role, ROLES.BLOCK_OFFICER);

  const [disaster, setDisaster] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchDisaster = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await disasterApi.getById(id);
      setDisaster(res.data?.data);
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchDisaster();
  }, [fetchDisaster]);

  /* ── Loading / error states ─────────────────────────────────── */
  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm text-gray-400">
        <Spinner size="md" />
        Loading disaster…
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
        <Link
          to="/disasters"
          className="text-sm text-brand-600 hover:underline"
        >
          ← Back to disasters
        </Link>
      </div>
    );
  }

  if (!disaster) return null;

  const loc = disaster.location ?? {};
  const cas = disaster.casualties ?? {};
  const timeline = disaster.timeline ?? [];
  const fieldUpdates = disaster.fieldUpdates ?? [];

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <button
            onClick={() => navigate(-1)}
            className="mt-0.5 rounded-lg border border-gray-300 bg-white p-1.5 text-gray-500 hover:bg-gray-50 shrink-0"
            aria-label="Go back"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M15 19l-7-7 7-7"
              />
            </svg>
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-gray-900">
                {disaster.title}
              </h1>
              <StatusBadge status={disaster.status} large />
              <SeverityBadge severity={disaster.severity} />
            </div>
            {disaster.eventCode && (
              <p className="mt-0.5 font-mono text-xs text-gray-400">
                {disaster.eventCode}
              </p>
            )}
            <p className="mt-1 text-sm text-gray-500">
              {titleCase(disaster.type)} · Reported{" "}
              {formatDate(disaster.createdAt, "relative")}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* ── Left column: details ── */}
        <div className="lg:col-span-2 space-y-6">
          {/* Description */}
          <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
              Description
            </h2>
            <p className="text-sm text-gray-800 leading-relaxed whitespace-pre-line">
              {disaster.description}
            </p>
          </section>

          {/* AI classification */}
          {disaster.aiClassification?.label && (
            <AiClassificationCard ai={disaster.aiClassification} />
          )}

          {/* Timeline + field updates */}
          <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 text-xs font-semibold uppercase tracking-wider text-gray-500">
              Timeline
              {timeline.length > 0 && (
                <span className="ml-2 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500 font-normal">
                  {timeline.length}
                </span>
              )}
            </h2>
            {/* Field updates appear as supplemental entries above the official timeline */}
            {fieldUpdates.length > 0 && (
              <div className="mb-4 space-y-3">
                {fieldUpdates.map((fu, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-amber-200 bg-amber-50 p-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-700">
                        Field Update
                      </span>
                      <time className="text-xs text-amber-600">
                        {formatDate(fu.createdAt ?? fu.timestamp, "datetime")}
                      </time>
                    </div>
                    <p className="mt-1 text-sm text-amber-900">{fu.note}</p>
                  </div>
                ))}
              </div>
            )}

            {timeline.length > 0 ? (
              <ol className="list-none">
                {[...timeline].reverse().map((entry) => (
                  <TimelineItem
                    key={entry._id ?? entry.timestamp}
                    entry={entry}
                  />
                ))}
              </ol>
            ) : (
              <p className="text-sm text-gray-400">
                No timeline events recorded yet.
              </p>
            )}
          </section>

          {/* Officer action panels */}
          {(canAddFieldUpdate || canChangeStatus) && (
            <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-6">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                Officer Actions
              </h2>

              {canAddFieldUpdate && (
                <div>
                  <h3 className="mb-3 text-sm font-semibold text-gray-700">
                    Add Field Update
                  </h3>
                  <FieldUpdatePanel disasterId={id} onSuccess={fetchDisaster} />
                </div>
              )}

              {canAddFieldUpdate && canChangeStatus && (
                <hr className="border-gray-100" />
              )}

              {canChangeStatus && (
                <div>
                  <h3 className="mb-3 text-sm font-semibold text-gray-700">
                    Change Status
                  </h3>
                  <StatusChangePanel
                    currentStatus={disaster.status}
                    disasterId={id}
                    onSuccess={fetchDisaster}
                  />
                </div>
              )}
            </section>
          )}
        </div>

        {/* ── Right column: metadata ── */}
        <div className="space-y-6">
          {/* Key facts */}
          <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
              Details
            </h2>
            <dl>
              <InfoRow label="Type" value={titleCase(disaster.type)} />
              <InfoRow
                label="Severity"
                value={<SeverityBadge severity={disaster.severity} />}
              />
              <InfoRow
                label="Status"
                value={<StatusBadge status={disaster.status} />}
              />
              <InfoRow
                label="Occurred"
                value={formatDate(
                  disaster.occurredAt ?? disaster.createdAt,
                  "datetime",
                )}
              />
              {disaster.closedAt && (
                <InfoRow
                  label="Closed"
                  value={formatDate(disaster.closedAt, "datetime")}
                />
              )}
              {disaster.createdBy && (
                <InfoRow
                  label="Reported by"
                  value={
                    typeof disaster.createdBy === "object"
                      ? `${disaster.createdBy.name ?? disaster.createdBy.email ?? "Unknown"}`
                      : "Unknown"
                  }
                />
              )}
              {disaster.incidentCommander && (
                <InfoRow
                  label="Commander"
                  value={
                    typeof disaster.incidentCommander === "object"
                      ? (disaster.incidentCommander.name ??
                        disaster.incidentCommander.email)
                      : "—"
                  }
                />
              )}
            </dl>
          </section>

          {/* Location */}
          <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
              Location
            </h2>
            <dl>
              {loc.village && <InfoRow label="Village" value={loc.village} />}
              {loc.panchayat && (
                <InfoRow label="Panchayat" value={loc.panchayat} />
              )}
              {loc.address && (
                <InfoRow label="Address" value={truncate(loc.address, 80)} />
              )}
              {loc.geoPoint?.coordinates && (
                <InfoRow
                  label="Coordinates"
                  value={`${loc.geoPoint.coordinates[1].toFixed(5)}, ${loc.geoPoint.coordinates[0].toFixed(5)}`}
                />
              )}
            </dl>
          </section>

          {/* Casualties */}
          {Object.values(cas).some((v) => v > 0) && (
            <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">
                Casualties
              </h2>
              <dl>
                {cas.dead > 0 && <InfoRow label="Dead" value={cas.dead} />}
                {cas.injured > 0 && (
                  <InfoRow label="Injured" value={cas.injured} />
                )}
                {cas.missing > 0 && (
                  <InfoRow label="Missing" value={cas.missing} />
                )}
                {cas.displaced > 0 && (
                  <InfoRow label="Displaced" value={cas.displaced} />
                )}
                {cas.rescued > 0 && (
                  <InfoRow label="Rescued" value={cas.rescued} />
                )}
              </dl>
            </section>
          )}

          {/* Commander briefing */}
          {disaster.latestBriefing?.summary && (
            <section className="rounded-xl border border-indigo-200 bg-indigo-50 p-5 shadow-sm">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-indigo-600">
                Commander Briefing
              </h2>
              <p className="text-sm text-indigo-800 leading-relaxed">
                {disaster.latestBriefing.summary}
              </p>
              <p className="mt-2 text-xs text-indigo-500">
                {disaster.latestBriefing.generatedBy} ·{" "}
                {formatDate(disaster.latestBriefing.generatedAt, "datetime")}
              </p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
