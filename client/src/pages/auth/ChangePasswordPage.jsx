import { useState } from "react";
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

/* Password field with toggle */
function PasswordField({
  id,
  label,
  value,
  onChange,
  show,
  onToggle,
  placeholder,
  autoComplete,
  focused,
  onFocus,
  onBlur,
  disabled,
}) {
  const isInvalid = false; // validation is done at form level
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-xs font-semibold text-gray-600 uppercase tracking-wide"
      >
        {label}
      </label>
      <div
        className={`relative flex items-center rounded-lg border bg-white transition-all duration-150 ${
          focused
            ? "border-brand-500 ring-2 ring-brand-500/15"
            : "border-gray-300 hover:border-gray-400"
        }`}
      >
        <input
          id={id}
          name={id}
          type={show ? "text" : "password"}
          autoComplete={autoComplete}
          required
          value={value}
          onChange={onChange}
          onFocus={onFocus}
          onBlur={onBlur}
          placeholder={placeholder}
          disabled={disabled}
          className="w-full rounded-lg bg-transparent py-2.5 pl-3.5 pr-10 text-sm text-gray-900 placeholder-gray-400 outline-none disabled:cursor-not-allowed disabled:opacity-50"
        />
        <button
          type="button"
          onClick={onToggle}
          className="absolute right-3 text-gray-400 hover:text-gray-600 transition-colors"
          tabIndex={-1}
          aria-label={show ? "Hide password" : "Show password"}
        >
          <EyeIcon open={show} />
        </button>
      </div>
    </div>
  );
}

export default function ChangePasswordPage() {
  const [form, setForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [show, setShow] = useState({
    currentPassword: false,
    newPassword: false,
    confirmPassword: false,
  });
  const [focused, setFocused] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  const handleChange = (e) =>
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const toggleShow = (field) =>
    setShow((prev) => ({ ...prev, [field]: !prev[field] }));

  const rulesPass = PASSWORD_RULES.every((r) => r.test(form.newPassword));
  const passwordsMatch =
    form.confirmPassword === "" || form.newPassword === form.confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!rulesPass) {
      setError("New password does not meet the requirements below.");
      return;
    }
    if (form.newPassword !== form.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (form.currentPassword === form.newPassword) {
      setError("New password must be different from your current password.");
      return;
    }

    setLoading(true);
    try {
      await authApi.changePassword({
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      setSuccess(true);
      setForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page-container">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900">Change Password</h1>
        <p className="mt-1 text-sm text-gray-500">
          Update your account password. You will remain signed in on this
          device.
        </p>
      </div>

      <div className="max-w-md">
        <div className="card p-6">
          {/* Success banner */}
          {success && (
            <div className="mb-6 flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
              <svg
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M5 13l4 4L19 7"
                />
              </svg>
              <div>
                <p className="text-sm font-semibold text-emerald-800">
                  Password changed successfully.
                </p>
                <p className="mt-0.5 text-xs text-emerald-700">
                  All other active sessions have been signed out for your
                  security. This device remains signed in.
                </p>
              </div>
            </div>
          )}

          {/* Error banner */}
          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-700"
            >
              <svg
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-500"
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

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {/* Current password */}
            <PasswordField
              id="currentPassword"
              label="Current Password"
              value={form.currentPassword}
              onChange={handleChange}
              show={show.currentPassword}
              onToggle={() => toggleShow("currentPassword")}
              placeholder="Your current password"
              autoComplete="current-password"
              focused={focused === "currentPassword"}
              onFocus={() => setFocused("currentPassword")}
              onBlur={() => setFocused("")}
              disabled={loading}
            />

            {/* Divider */}
            <div className="relative border-t border-gray-100">
              <span className="absolute -top-2.5 left-0 bg-white pr-2 text-[10px] uppercase tracking-widest text-gray-400">
                New password
              </span>
            </div>

            {/* New password */}
            <div>
              <label
                htmlFor="newPassword"
                className="mb-1.5 block text-xs font-semibold text-gray-600 uppercase tracking-wide"
              >
                New Password
              </label>
              <div
                className={`relative flex items-center rounded-lg border bg-white transition-all duration-150 ${
                  focused === "newPassword"
                    ? "border-brand-500 ring-2 ring-brand-500/15"
                    : "border-gray-300 hover:border-gray-400"
                }`}
              >
                <input
                  id="newPassword"
                  name="newPassword"
                  type={show.newPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={form.newPassword}
                  onChange={handleChange}
                  onFocus={() => setFocused("newPassword")}
                  onBlur={() => setFocused("")}
                  placeholder="New password"
                  disabled={loading}
                  className="w-full rounded-lg bg-transparent py-2.5 pl-3.5 pr-10 text-sm text-gray-900 placeholder-gray-400 outline-none disabled:cursor-not-allowed disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={() => toggleShow("newPassword")}
                  className="absolute right-3 text-gray-400 hover:text-gray-600 transition-colors"
                  tabIndex={-1}
                  aria-label={
                    show.newPassword ? "Hide password" : "Show password"
                  }
                >
                  <EyeIcon open={show.newPassword} />
                </button>
              </div>

              {/* Password strength rules */}
              {form.newPassword && (
                <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
                  {PASSWORD_RULES.map((rule) => {
                    const ok = rule.test(form.newPassword);
                    return (
                      <li
                        key={rule.label}
                        className={`flex items-center gap-1.5 text-[11px] ${ok ? "text-emerald-600" : "text-gray-400"}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full shrink-0 ${ok ? "bg-emerald-500" : "bg-gray-300"}`}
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
                className="mb-1.5 block text-xs font-semibold text-gray-600 uppercase tracking-wide"
              >
                Confirm New Password
              </label>
              <div
                className={`relative flex items-center rounded-lg border bg-white transition-all duration-150 ${
                  !passwordsMatch
                    ? "border-red-400 ring-2 ring-red-400/15"
                    : focused === "confirmPassword"
                      ? "border-brand-500 ring-2 ring-brand-500/15"
                      : "border-gray-300 hover:border-gray-400"
                }`}
              >
                <input
                  id="confirmPassword"
                  name="confirmPassword"
                  type={show.confirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={form.confirmPassword}
                  onChange={handleChange}
                  onFocus={() => setFocused("confirmPassword")}
                  onBlur={() => setFocused("")}
                  placeholder="Confirm new password"
                  disabled={loading}
                  className="w-full rounded-lg bg-transparent py-2.5 pl-3.5 pr-10 text-sm text-gray-900 placeholder-gray-400 outline-none disabled:cursor-not-allowed disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={() => toggleShow("confirmPassword")}
                  className="absolute right-3 text-gray-400 hover:text-gray-600 transition-colors"
                  tabIndex={-1}
                  aria-label={
                    show.confirmPassword ? "Hide password" : "Show password"
                  }
                >
                  <EyeIcon open={show.confirmPassword} />
                </button>
              </div>
              {!passwordsMatch && (
                <p className="mt-1 text-[11px] text-red-500">
                  Passwords do not match.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={
                loading ||
                !form.currentPassword ||
                !form.newPassword ||
                !form.confirmPassword
              }
              className="btn btn-primary w-full flex items-center justify-center gap-2"
            >
              {loading && <Spinner size="sm" />}
              {loading ? "Updating…" : "Update Password"}
            </button>
          </form>
        </div>

        {/* Info note */}
        <p className="mt-4 text-xs text-gray-400 leading-relaxed">
          Changing your password will immediately sign out all other active
          sessions across devices. Make sure you remember your new password
          before saving.
        </p>
      </div>
    </div>
  );
}
