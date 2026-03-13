import ReportForm from "@/components/reports/ReportForm";

/**
 * Public page — citizens can submit disaster reports without logging in.
 * Accessible at /report
 */
export default function PublicReportPage() {
  return (
    <div className="min-h-screen bg-gray-100 px-4 py-10">
      {/* Narrow, card-style layout */}
      <div className="mx-auto max-w-xl">
        {/* Header */}
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-brand-600">
            <span className="text-base font-extrabold text-white">B</span>
          </div>
          <h1 className="text-xl font-semibold text-gray-900">
            Report an Incident
          </h1>
          <p className="mt-1 text-xs text-gray-500">
            Your report will be sent immediately to the district response team.
            <br />
            No account required.
          </p>
        </div>

        {/* Form card */}
        <div className="card p-6">
          <ReportForm />
        </div>

        <p className="mt-4 text-center text-[11px] text-gray-400">
          Already an officer?{" "}
          <a href="/login" className="text-brand-600 hover:underline">
            Sign in
          </a>
        </p>
      </div>
    </div>
  );
}
