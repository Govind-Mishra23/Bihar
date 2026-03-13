import { useState } from "react";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import { authApi } from "@/services/auth.service";
import Spinner from "@/components/ui/Spinner";
import { extractError } from "@/utils/formatters";

/* Password-strength rule check — mirrors backend Joi pattern */
const PASSWORD_RULES = [
  { label: "At least 8 characters", test: (v) => v.length >= 8 },
  { label: "One uppercase letter (A-Z)", test: (v) => /[A-Z]/.test(v) },
  { label: "One lowercase letter (a-z)", test: (v) => /[a-z]/.test(v) },
  { label: "One digit (0-9)", test: (v) => /[0-9]/.test(v) },
];

function EyeIcon({ open }) {
  return open ? (
    <svg
      className="h-4 w-4"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
      />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
      />
    </svg>
  ) : (
    <svg
      className="h-4 w-4"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
      />
    </svg>
  );
}

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get("token") ?? "";

  const [form, setForm] = useState({ newPassword: "", confirmPassword: "" });
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [focused, setFocused] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  const handleChange = (e) =>
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const rulesPass = PASSWORD_RULES.every((r) => r.test(form.newPassword));
  const passwordsMatch =
    form.confirmPassword === "" || form.newPassword === form.confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!rulesPass) {
      setError("Password does not meet the requirements listed below.");
      return;
    }
    if (form.newPassword !== form.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      await authApi.resetPassword({ token, newPassword: form.newPassword });
      setSuccess(true);
      setTimeout(
        () =>
          navigate("/login", {
            state: { message: "Password reset successfully. Please sign in." },
          }),
        3000,
      );
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 px-4">
      {/* ── Ambient blobs ── */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -right-20 h-[500px] w-[500px] rounded-full bg-indigo-600/20 blur-[120px]" />
        <div className="absolute -bottom-32 left-0 h-[400px] w-[400px] rounded-full bg-blue-600/20 blur-[120px]" />
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px)",
            backgroundSize: "40px 40px",
          }}
        />
      </div>

      {/* ── Glass card ── */}
      <div
        className="relative w-full max-w-sm rounded-3xl border border-white/10 bg-white/5 p-8 shadow-2xl"
        style={{
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
        }}
      >
        {/* Logo */}
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 shadow-lg shadow-blue-500/30">
            <span className="text-sm font-black text-white">B</span>
          </div>
          <div>
            <p className="text-sm font-bold text-white tracking-wide">BDIRS</p>
            <p className="text-[10px] font-medium uppercase tracking-widest text-slate-400">
              Bihar Disaster Response
            </p>
          </div>
        </div>

        {/* ── No token in URL ── */}
        {!token ? (
          <div className="text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-500/15 ring-1 ring-red-500/30">
              <svg
                className="h-7 w-7 text-red-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.8}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
                />
              </svg>
            </div>
            <h2 className="text-xl font-black text-white">
              Invalid reset link
            </h2>
            <p className="mt-2 text-sm text-slate-400 leading-relaxed">
              This link is missing a reset token. Please request a new one.
            </p>
            <Link
              to="/forgot-password"
              className="mt-6 inline-block w-full rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 py-2.5 text-center text-sm font-semibold text-white shadow-lg hover:from-blue-500 hover:to-indigo-500 transition-all"
            >
              Request new link
            </Link>
          </div>
        ) : success ? (
          /* ── Success state ── */
          <div className="text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 ring-1 ring-emerald-500/30">
              <svg
                className="h-7 w-7 text-emerald-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.8}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M5 13l4 4L19 7"
                />
              </svg>
            </div>
            <h2 className="text-xl font-black text-white">Password reset!</h2>
            <p className="mt-2 text-sm text-slate-400 leading-relaxed">
              Your password has been updated. Redirecting to sign in…
            </p>
            <Link
              to="/login"
              className="mt-6 inline-block text-sm font-medium text-blue-400 hover:text-blue-300 transition-colors"
            >
              Sign in now →
            </Link>
          </div>
        ) : (
          /* ── Form ── */
          <>
            <div className="mb-7">
              <h2 className="text-2xl font-black text-white tracking-tight">
                Set new password
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Choose a strong password for your account.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-500/20 bg-red-500/10 px-3.5 py-3 text-xs text-red-300"
              >
                <svg
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400"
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
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {/* New password */}
              <div>
                <label
                  htmlFor="newPassword"
                  className="mb-1.5 block text-xs font-semibold text-slate-300 tracking-wide"
                >
                  New Password
                </label>
                <div
                  className={`group relative flex items-center rounded-xl border bg-white/5 transition-all duration-200 ${
                    focused === "newPassword"
                      ? "border-blue-500/60 shadow-[0_0_0_3px_rgba(59,130,246,0.12)]"
                      : "border-white/10 hover:border-white/20"
                  }`}
                >
                  <svg
                    className="absolute left-3.5 h-4 w-4 text-slate-500 group-focus-within:text-blue-400 transition-colors"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={1.8}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                    />
                  </svg>
                  <input
                    id="newPassword"
                    name="newPassword"
                    type={showNew ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    value={form.newPassword}
                    onChange={handleChange}
                    onFocus={() => setFocused("newPassword")}
                    onBlur={() => setFocused("")}
                    placeholder="New password"
                    className="w-full bg-transparent py-3 pl-10 pr-10 text-sm text-white placeholder-slate-600 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    className="absolute right-3 text-slate-500 hover:text-slate-300 transition-colors"
                    tabIndex={-1}
                    aria-label={showNew ? "Hide password" : "Show password"}
                  >
                    <EyeIcon open={showNew} />
                  </button>
                </div>

                {/* Rules checklist */}
                {form.newPassword && (
                  <ul className="mt-2 space-y-1">
                    {PASSWORD_RULES.map((rule) => {
                      const ok = rule.test(form.newPassword);
                      return (
                        <li
                          key={rule.label}
                          className={`flex items-center gap-1.5 text-[11px] ${ok ? "text-emerald-400" : "text-slate-500"}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full shrink-0 ${ok ? "bg-emerald-400" : "bg-slate-600"}`}
                          />
                          {rule.label}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Confirm password */}
              <div>
                <label
                  htmlFor="confirmPassword"
                  className="mb-1.5 block text-xs font-semibold text-slate-300 tracking-wide"
                >
                  Confirm Password
                </label>
                <div
                  className={`group relative flex items-center rounded-xl border bg-white/5 transition-all duration-200 ${
                    !passwordsMatch
                      ? "border-red-500/50"
                      : focused === "confirmPassword"
                        ? "border-blue-500/60 shadow-[0_0_0_3px_rgba(59,130,246,0.12)]"
                        : "border-white/10 hover:border-white/20"
                  }`}
                >
                  <svg
                    className="absolute left-3.5 h-4 w-4 text-slate-500 group-focus-within:text-blue-400 transition-colors"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={1.8}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                    />
                  </svg>
                  <input
                    id="confirmPassword"
                    name="confirmPassword"
                    type={showConfirm ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    value={form.confirmPassword}
                    onChange={handleChange}
                    onFocus={() => setFocused("confirmPassword")}
                    onBlur={() => setFocused("")}
                    placeholder="Confirm new password"
                    className="w-full bg-transparent py-3 pl-10 pr-10 text-sm text-white placeholder-slate-600 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    className="absolute right-3 text-slate-500 hover:text-slate-300 transition-colors"
                    tabIndex={-1}
                    aria-label={showConfirm ? "Hide password" : "Show password"}
                  >
                    <EyeIcon open={showConfirm} />
                  </button>
                </div>
                {!passwordsMatch && (
                  <p className="mt-1 text-[11px] text-red-400">
                    Passwords do not match.
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={loading || !form.newPassword || !form.confirmPassword}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-500/20 transition-all hover:from-blue-500 hover:to-indigo-500 hover:shadow-blue-500/30 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? <Spinner size="sm" /> : null}
                {loading ? "Resetting…" : "Reset Password"}
              </button>
            </form>

            <p className="mt-6 text-center text-xs text-slate-500">
              <Link
                to="/login"
                className="font-medium text-blue-400 hover:text-blue-300 transition-colors"
              >
                ← Back to sign in
              </Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
