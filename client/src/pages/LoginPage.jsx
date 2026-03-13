import { useState } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import useAuth from "@/hooks/useAuth";
import Spinner from "@/components/ui/Spinner";
import { extractError } from "@/utils/formatters";

/* ── Pinterest-style "pin" cards for the visual left panel ── */
const PINS = [
  {
    tag: "FLOOD ALERT",
    stat: "14 Districts",
    sub: "Under active monitoring",
    gradient: "from-red-500 to-rose-700",
    icon: (
      <svg
        className="h-6 w-6 text-white/90"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M20 7a7 7 0 10-14 0c0 4.5 7 11 7 11s7-6.5 7-11z"
        />
        <circle cx="13" cy="7" r="2" fill="currentColor" stroke="none" />
      </svg>
    ),
    size: "col-span-2",
    rotate: "-rotate-1",
  },
  {
    tag: "RELIEF CAMPS",
    stat: "3,240",
    sub: "People sheltered",
    gradient: "from-blue-500 to-indigo-700",
    icon: (
      <svg
        className="h-6 w-6 text-white/90"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 12l9-9 9 9M5 10v9a1 1 0 001 1h4v-5h4v5h4a1 1 0 001-1v-9"
        />
      </svg>
    ),
    size: "col-span-1",
    rotate: "rotate-1",
  },
  {
    tag: "RESPONSE TEAMS",
    stat: "89 Active",
    sub: "On the ground now",
    gradient: "from-emerald-500 to-teal-700",
    icon: (
      <svg
        className="h-6 w-6 text-white/90"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
        />
      </svg>
    ),
    size: "col-span-1",
    rotate: "-rotate-2",
  },
  {
    tag: "AI RISK SCORE",
    stat: "78 / 100",
    sub: "HIGH severity — Supaul",
    gradient: "from-violet-500 to-purple-700",
    icon: (
      <svg
        className="h-6 w-6 text-white/90"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M13 10V3L4 14h7v7l9-11h-7z"
        />
      </svg>
    ),
    size: "col-span-1",
    rotate: "rotate-1",
  },
  {
    tag: "BOATS DEPLOYED",
    stat: "412 Units",
    sub: "Patna · Saharsa · Supaul",
    gradient: "from-amber-500 to-orange-600",
    icon: (
      <svg
        className="h-6 w-6 text-white/90"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 17l1-4h16l1 4M5 13V9a2 2 0 012-2h10a2 2 0 012 2v4"
        />
      </svg>
    ),
    size: "col-span-1",
    rotate: "-rotate-1",
  },
  {
    tag: "REPORTS TODAY",
    stat: "1,204",
    sub: "Citizen-verified incidents",
    gradient: "from-pink-500 to-rose-600",
    icon: (
      <svg
        className="h-6 w-6 text-white/90"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        />
      </svg>
    ),
    size: "col-span-2",
    rotate: "rotate-1",
  },
];

/* ── Eye icon for password toggle ──────────────────────────── */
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

/* ── Main component ─────────────────────────────────────────── */
export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname ?? "/dashboard";

  const [form, setForm] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [focused, setFocused] = useState("");

  // Success message forwarded from ResetPasswordPage after a successful reset
  const resetMessage = location.state?.message ?? "";

  const handleChange = (e) =>
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(form);
      navigate(from, { replace: true });
    } catch (err) {
      setError(extractError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen overflow-hidden bg-slate-950">
      {/* ── Ambient background blobs ── */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -left-40 h-[600px] w-[600px] rounded-full bg-blue-600/20 blur-[120px]" />
        <div className="absolute top-1/2 -translate-y-1/2 left-1/4 h-[400px] w-[400px] rounded-full bg-indigo-500/15 blur-[100px]" />
        <div className="absolute -bottom-32 right-0 h-[500px] w-[500px] rounded-full bg-violet-600/20 blur-[120px]" />
        {/* Subtle grid overlay */}
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px)",
            backgroundSize: "40px 40px",
          }}
        />
      </div>

      {/* ════════════════════════════════════
          LEFT — Visual / Pinterest pins panel
          ════════════════════════════════════ */}
      <div className="relative hidden w-[58%] flex-col justify-between px-14 py-12 lg:flex">
        {/* Branding */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 shadow-lg shadow-blue-500/30">
            <span className="text-base font-black text-white tracking-tight">
              B
            </span>
          </div>
          <div>
            <p className="text-sm font-bold text-white tracking-wide">BDIRS</p>
            <p className="text-[10px] font-medium uppercase tracking-widest text-slate-400">
              Bihar Disaster Response
            </p>
          </div>
        </div>

        {/* Headline */}
        <div className="relative z-10">
          <h1 className="text-5xl font-black leading-[1.1] tracking-tight text-white">
            Respond
            <br />
            <span className="bg-gradient-to-r from-blue-400 via-indigo-400 to-violet-400 bg-clip-text text-transparent">
              Faster.
            </span>
            <br />
            Save Lives.
          </h1>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-400">
            Real-time disaster intelligence across{" "}
            <span className="font-semibold text-slate-300">38 districts</span>{" "}
            of Bihar. AI-powered risk scoring. Coordinated response at scale.
          </p>
        </div>

        {/* Pinterest-style masonry pins */}
        <div className="relative grid grid-cols-3 gap-3 max-w-md">
          {PINS.map((pin, i) => (
            <div
              key={i}
              className={`
                group relative overflow-hidden rounded-2xl p-4
                bg-gradient-to-br ${pin.gradient}
                shadow-xl transition-all duration-300
                hover:scale-[1.03] hover:shadow-2xl cursor-default
                ${pin.size} ${pin.rotate}
              `}
              style={{ animationDelay: `${i * 80}ms` }}
            >
              {/* Shine overlay */}
              <div className="absolute inset-0 bg-gradient-to-br from-white/20 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

              <div className="relative z-10">
                <div className="mb-2 flex items-center justify-between">
                  <span className="rounded-full bg-black/20 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-widest text-white/80">
                    {pin.tag}
                  </span>
                  {pin.icon}
                </div>
                <p className="text-xl font-black text-white leading-none">
                  {pin.stat}
                </p>
                <p className="mt-0.5 text-[11px] text-white/70 leading-tight">
                  {pin.sub}
                </p>
              </div>

              {/* Decorative circle */}
              <div className="absolute -bottom-4 -right-4 h-16 w-16 rounded-full bg-white/10" />
            </div>
          ))}
        </div>

        {/* Bottom copyright */}
        <p className="text-[11px] text-slate-600">
          © {new Date().getFullYear()} Government of Bihar &mdash; Authorised
          Access Only
        </p>
      </div>

      {/* ════════════════════════════════════
          RIGHT — Glass login card
          ════════════════════════════════════ */}
      <div className="relative flex flex-1 items-center justify-center px-6 py-12 lg:px-12">
        {/* Glass card */}
        <div
          className="w-full max-w-sm rounded-3xl border border-white/10 bg-white/5 p-8 shadow-2xl"
          style={{
            backdropFilter: "blur(24px)",
            WebkitBackdropFilter: "blur(24px)",
          }}
        >
          {/* Mobile logo */}
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 shadow-lg">
              <span className="text-sm font-black text-white">B</span>
            </div>
            <p className="text-sm font-bold text-white">BDIRS</p>
          </div>
          {/* Heading */}
          <div className="mb-8">
            <h2 className="text-2xl font-black text-white tracking-tight">
              Welcome back
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Sign in to access the response dashboard
            </p>
          </div>
          {/* Error alert */}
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
          {/* Success alert (e.g. after password reset) */}
          {resetMessage && !error && (
            <div
              role="status"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3.5 py-3 text-xs text-emerald-300"
            >
              <svg
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400"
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
              {resetMessage}
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {/* Email field */}
            <div>
              <label
                htmlFor="email"
                className="mb-1.5 block text-xs font-semibold text-slate-300 tracking-wide"
              >
                Email Address
              </label>
              <div
                className={`group relative flex items-center rounded-xl border bg-white/5 transition-all duration-200 ${
                  focused === "email"
                    ? "border-blue-500/60 shadow-[0_0_0_3px_rgba(59,130,246,0.12)]"
                    : "border-white/10 hover:border-white/20"
                }`}
              >
                <svg
                  className="absolute left-3.5 h-4 w-4 text-slate-500 transition-colors group-focus-within:text-blue-400"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.8}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                  />
                </svg>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={form.email}
                  onChange={handleChange}
                  onFocus={() => setFocused("email")}
                  onBlur={() => setFocused("")}
                  placeholder="officer@bihar.gov.in"
                  className="w-full rounded-xl bg-transparent py-3 pl-10 pr-4 text-sm text-white placeholder-slate-600 outline-none"
                />
              </div>
            </div>

            {/* Password field */}
            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-xs font-semibold text-slate-300 tracking-wide"
              >
                Password
              </label>
              <div
                className={`group relative flex items-center rounded-xl border bg-white/5 transition-all duration-200 ${
                  focused === "password"
                    ? "border-blue-500/60 shadow-[0_0_0_3px_rgba(59,130,246,0.12)]"
                    : "border-white/10 hover:border-white/20"
                }`}
              >
                <svg
                  className="absolute left-3.5 h-4 w-4 text-slate-500 transition-colors group-focus-within:text-blue-400"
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
                  id="password"
                  name="password"
                  type={showPass ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={form.password}
                  onChange={handleChange}
                  onFocus={() => setFocused("password")}
                  onBlur={() => setFocused("")}
                  placeholder="••••••••••••"
                  className="w-full rounded-xl bg-transparent py-3 pl-10 pr-11 text-sm text-white placeholder-slate-600 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-3.5 text-slate-500 transition-colors hover:text-slate-300"
                  tabIndex={-1}
                >
                  <EyeIcon open={showPass} />
                </button>
              </div>
            </div>

            {/* Submit button */}
            <div className="flex items-center justify-end">
              <Link
                to="/forgot-password"
                className="text-[11px] font-medium text-blue-400 hover:text-blue-300 transition-colors"
              >
                Forgot password?
              </Link>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="
                relative mt-2 w-full overflow-hidden rounded-xl
                bg-gradient-to-r from-blue-600 to-indigo-600
                py-3 text-sm font-bold tracking-wide text-white
                shadow-lg shadow-blue-600/30
                transition-all duration-200
                hover:from-blue-500 hover:to-indigo-500 hover:shadow-blue-500/40
                hover:scale-[1.01]
                active:scale-[0.99]
                disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100
              "
            >
              {/* Shine sweep on hover */}
              <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/10 to-transparent transition-transform duration-700 hover:translate-x-full" />
              <span className="relative flex items-center justify-center gap-2">
                {loading && <Spinner size="sm" />}
                {loading ? "Signing in…" : "Sign in to BDIRS"}
              </span>
            </button>
          </form>
          {/* Footer note */}
          <p className="mt-6 text-center text-[11px] leading-relaxed text-slate-600">
            Access restricted to authorised personnel of the{" "}
            <span className="text-slate-500">Government of Bihar</span>
          </p>
          {/* Sign-up link */}
          <div className="mt-4 text-center">
            <p className="text-xs text-slate-500">
              Don&apos;t have an account?{" "}
              <Link
                to="/register"
                className="font-semibold text-blue-400 hover:text-blue-300 transition-colors"
              >
                Create one →
              </Link>
            </p>
          </div>{" "}
        </div>
      </div>
    </div>
  );
}
