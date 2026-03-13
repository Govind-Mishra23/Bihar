import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { authApi } from "@/services/auth.service";
import Spinner from "@/components/ui/Spinner";
import { extractError } from "@/utils/formatters";

/* ── Same Pinterest pin cards as LoginPage ─────────────────── */
const PINS = [
  {
    tag: "JOIN THE FORCE",
    stat: "6 Roles",
    sub: "From volunteer to district officer",
    gradient: "from-violet-500 to-purple-700",
    size: "col-span-2",
    rotate: "-rotate-1",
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
  },
  {
    tag: "38 DISTRICTS",
    stat: "Bihar",
    sub: "Full coverage statewide",
    gradient: "from-blue-500 to-indigo-700",
    size: "col-span-1",
    rotate: "rotate-1",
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
          d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7"
        />
      </svg>
    ),
  },
  {
    tag: "REAL-TIME",
    stat: "Live Data",
    sub: "Alerts, risk scores, field ops",
    gradient: "from-emerald-500 to-teal-700",
    size: "col-span-1",
    rotate: "-rotate-2",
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
  },
  {
    tag: "AI POWERED",
    stat: "Gemini 1.5",
    sub: "Risk scoring & impact simulation",
    gradient: "from-pink-500 to-rose-600",
    size: "col-span-2",
    rotate: "rotate-1",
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
          d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
        />
      </svg>
    ),
  },
  {
    tag: "RELIEF CAMPS",
    stat: "3,240+",
    sub: "Coordinated across districts",
    gradient: "from-amber-500 to-orange-600",
    size: "col-span-1",
    rotate: "-rotate-1",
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
  },
  {
    tag: "SECURE ACCESS",
    stat: "RBAC",
    sub: "Role-based verified accounts",
    gradient: "from-slate-600 to-slate-800",
    size: "col-span-1",
    rotate: "rotate-1",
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
          d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
        />
      </svg>
    ),
  },
];

const ROLE_OPTIONS = [
  { value: "PUBLIC", label: "Public Citizen" },
  { value: "VOLUNTEER", label: "Volunteer" },
  { value: "CAMP_MANAGER", label: "Camp Manager" },
  { value: "FIELD_OFFICER", label: "Field Officer" },
  { value: "BLOCK_OFFICER", label: "Block Officer" },
  { value: "DISTRICT_OFFICER", label: "District Officer" },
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

/* ── password strength meter ─────────────────────────────── */
function strength(pwd) {
  if (!pwd) return 0;
  let s = 0;
  if (pwd.length >= 8) s++;
  if (/[A-Z]/.test(pwd)) s++;
  if (/[a-z]/.test(pwd)) s++;
  if (/\d/.test(pwd)) s++;
  if (/[^A-Za-z0-9]/.test(pwd)) s++;
  return s; // 0-5
}
const STRENGTH_LABEL = [
  "",
  "Very weak",
  "Weak",
  "Fair",
  "Strong",
  "Very strong",
];
const STRENGTH_COLOR = [
  "",
  "bg-red-500",
  "bg-orange-500",
  "bg-amber-400",
  "bg-emerald-400",
  "bg-emerald-500",
];

function StrengthBar({ password }) {
  const s = strength(password);
  if (!password) return null;
  return (
    <div className="mt-2 space-y-1">
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className={`h-1 flex-1 rounded-full transition-all duration-300 ${i <= s ? STRENGTH_COLOR[s] : "bg-white/10"}`}
          />
        ))}
      </div>
      <p
        className={`text-[10px] font-medium ${s <= 2 ? "text-red-400" : s === 3 ? "text-amber-400" : "text-emerald-400"}`}
      >
        {STRENGTH_LABEL[s]}
      </p>
    </div>
  );
}

function Field({ id, label, icon, hint, error: fieldErr, children }) {
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-xs font-semibold text-slate-300 tracking-wide"
      >
        {label}
      </label>
      <div className="relative">{children}</div>
      {hint && !fieldErr && (
        <p className="mt-1 text-[10px] text-slate-600">{hint}</p>
      )}
      {fieldErr && <p className="mt-1 text-[10px] text-red-400">{fieldErr}</p>}
    </div>
  );
}

/* ── Main component ─────────────────────────────────────────── */
export default function RegisterPage() {
  const navigate = useNavigate();

  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    confirmPassword: "",
    role: "PUBLIC",
  });
  const [errors, setErrors] = useState({});
  const [apiError, setApiError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [focused, setFocused] = useState("");
  const [success, setSuccess] = useState(false);

  const set = (key, val) => {
    setForm((p) => ({ ...p, [key]: val }));
    setErrors((p) => ({ ...p, [key]: "" }));
  };

  const validate = () => {
    const e = {};
    if (!form.name.trim() || form.name.trim().length < 2)
      e.name = "Name must be at least 2 characters";
    if (!form.email.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/))
      e.email = "Enter a valid email address";
    if (form.phone && !form.phone.match(/^[6-9]\d{9}$/))
      e.phone = "Enter a valid 10-digit Indian mobile number";
    if (form.password.length < 8) e.password = "Minimum 8 characters";
    else if (!/[A-Z]/.test(form.password))
      e.password = "Add at least one uppercase letter";
    else if (!/[a-z]/.test(form.password))
      e.password = "Add at least one lowercase letter";
    else if (!/\d/.test(form.password)) e.password = "Add at least one digit";
    if (form.confirmPassword !== form.password)
      e.confirmPassword = "Passwords do not match";
    return e;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setApiError("");
    const errs = validate();
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }

    setLoading(true);
    try {
      const payload = {
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        role: form.role,
        ...(form.phone ? { phone: form.phone.trim() } : {}),
      };
      await authApi.register(payload);
      setSuccess(true);
      setTimeout(() => navigate("/login"), 3000);
    } catch (err) {
      setApiError(extractError(err));
    } finally {
      setLoading(false);
    }
  };

  /* focus ring helper */
  const ring = (key) =>
    focused === key
      ? "border-blue-500/60 shadow-[0_0_0_3px_rgba(59,130,246,0.12)]"
      : errors[key]
        ? "border-red-500/50"
        : "border-white/10 hover:border-white/20";

  const inputBase =
    "w-full rounded-xl bg-transparent py-3 pl-10 pr-4 text-sm text-white placeholder-slate-600 outline-none";

  return (
    <div className="relative flex min-h-screen overflow-hidden bg-slate-950">
      {/* ── Ambient blobs ── */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -right-40 h-[600px] w-[600px] rounded-full bg-violet-600/20 blur-[120px]" />
        <div className="absolute top-1/3 left-1/4 h-[400px] w-[400px] rounded-full bg-indigo-500/15 blur-[100px]" />
        <div className="absolute -bottom-32 left-0 h-[500px] w-[500px] rounded-full bg-blue-600/20 blur-[120px]" />
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px)",
            backgroundSize: "40px 40px",
          }}
        />
      </div>

      {/* ════════════════════ LEFT panel ════════════════════ */}
      <div className="relative hidden w-[52%] flex-col justify-between px-14 py-12 lg:flex">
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
            Join the
            <br />
            <span className="bg-gradient-to-r from-violet-400 via-indigo-400 to-blue-400 bg-clip-text text-transparent">
              Response.
            </span>
          </h1>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-400">
            Create your account to coordinate disaster relief across{" "}
            <span className="font-semibold text-slate-300">38 districts</span>{" "}
            of Bihar. Every role matters in a crisis.
          </p>
        </div>

        {/* Masonry pins */}
        <div className="grid grid-cols-3 gap-3 max-w-md">
          {PINS.map((pin, i) => (
            <div
              key={i}
              className={`group relative overflow-hidden rounded-2xl p-4 bg-gradient-to-br ${pin.gradient} shadow-xl transition-all duration-300 hover:scale-[1.03] cursor-default ${pin.size} ${pin.rotate}`}
            >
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
              <div className="absolute -bottom-4 -right-4 h-16 w-16 rounded-full bg-white/10" />
            </div>
          ))}
        </div>

        <p className="text-[11px] text-slate-600">
          © {new Date().getFullYear()} Government of Bihar &mdash; Authorised
          Access Only
        </p>
      </div>

      {/* ════════════════════ RIGHT — glass card ════════════════════ */}
      <div className="relative flex flex-1 items-center justify-center px-6 py-12 lg:px-12">
        <div
          className="w-full max-w-sm rounded-3xl border border-white/10 bg-white/5 p-8 shadow-2xl"
          style={{
            backdropFilter: "blur(24px)",
            WebkitBackdropFilter: "blur(24px)",
          }}
        >
          {/* Mobile logo */}
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 shadow-lg">
              <span className="text-sm font-black text-white">B</span>
            </div>
            <p className="text-sm font-bold text-white">BDIRS</p>
          </div>

          {/* ── SUCCESS STATE ── */}
          {success ? (
            <div className="flex flex-col items-center py-6 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/10 ring-1 ring-emerald-500/30">
                <svg
                  className="h-8 w-8 text-emerald-400"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.8}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              </div>
              <h2 className="text-xl font-black text-white">
                Account created!
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Your account has been submitted for review.
                <br />
                Redirecting you to sign in…
              </p>
              <div className="mt-4 flex gap-1">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="h-2 w-2 rounded-full bg-blue-500 animate-bounce"
                    style={{ animationDelay: `${i * 150}ms` }}
                  />
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="mb-6">
                <h2 className="text-2xl font-black text-white tracking-tight">
                  Create account
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Already have one?{" "}
                  <Link
                    to="/login"
                    className="font-semibold text-blue-400 hover:text-blue-300 transition-colors"
                  >
                    Sign in
                  </Link>
                </p>
              </div>

              {/* API Error */}
              {apiError && (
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
                  {apiError}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                {/* Full Name */}
                <Field id="name" label="Full Name" error={errors.name}>
                  <div
                    className={`flex items-center rounded-xl border bg-white/5 transition-all duration-200 ${ring("name")}`}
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
                        d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                      />
                    </svg>
                    <input
                      id="name"
                      type="text"
                      autoComplete="name"
                      value={form.name}
                      onChange={(e) => set("name", e.target.value)}
                      onFocus={() => setFocused("name")}
                      onBlur={() => setFocused("")}
                      placeholder="Rajesh Kumar"
                      className={inputBase}
                    />
                  </div>
                </Field>

                {/* Email */}
                <Field id="email" label="Email Address" error={errors.email}>
                  <div
                    className={`flex items-center rounded-xl border bg-white/5 transition-all duration-200 ${ring("email")}`}
                  >
                    <svg
                      className="absolute left-3.5 h-4 w-4 text-slate-500"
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
                      type="email"
                      autoComplete="email"
                      value={form.email}
                      onChange={(e) => set("email", e.target.value)}
                      onFocus={() => setFocused("email")}
                      onBlur={() => setFocused("")}
                      placeholder="officer@bihar.gov.in"
                      className={inputBase}
                    />
                  </div>
                </Field>

                {/* Phone */}
                <Field
                  id="phone"
                  label="Mobile Number"
                  hint="Optional — 10-digit Indian number"
                  error={errors.phone}
                >
                  <div
                    className={`flex items-center rounded-xl border bg-white/5 transition-all duration-200 ${ring("phone")}`}
                  >
                    <svg
                      className="absolute left-3.5 h-4 w-4 text-slate-500"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.8}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"
                      />
                    </svg>
                    <input
                      id="phone"
                      type="tel"
                      autoComplete="tel"
                      value={form.phone}
                      onChange={(e) => set("phone", e.target.value)}
                      onFocus={() => setFocused("phone")}
                      onBlur={() => setFocused("")}
                      placeholder="98765 43210"
                      className={inputBase}
                    />
                  </div>
                </Field>

                {/* Role */}
                <Field id="role" label="Role">
                  <div
                    className={`flex items-center rounded-xl border bg-white/5 transition-all duration-200 ${ring("role")}`}
                  >
                    <svg
                      className="absolute left-3.5 h-4 w-4 text-slate-500"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.8}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                      />
                    </svg>
                    <select
                      id="role"
                      value={form.role}
                      onChange={(e) => set("role", e.target.value)}
                      onFocus={() => setFocused("role")}
                      onBlur={() => setFocused("")}
                      className="w-full rounded-xl bg-transparent py-3 pl-10 pr-4 text-sm text-white outline-none appearance-none cursor-pointer"
                      style={{ colorScheme: "dark" }}
                    >
                      {ROLE_OPTIONS.map((r) => (
                        <option
                          key={r.value}
                          value={r.value}
                          className="bg-slate-900 text-white"
                        >
                          {r.label}
                        </option>
                      ))}
                    </select>
                    <svg
                      className="absolute right-3.5 h-4 w-4 text-slate-500 pointer-events-none"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.8}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M19 9l-7 7-7-7"
                      />
                    </svg>
                  </div>
                </Field>

                {/* Password */}
                <Field
                  id="password"
                  label="Password"
                  hint="Min 8 chars — use uppercase, lowercase & a digit"
                  error={errors.password}
                >
                  <div
                    className={`flex items-center rounded-xl border bg-white/5 transition-all duration-200 ${ring("password")}`}
                  >
                    <svg
                      className="absolute left-3.5 h-4 w-4 text-slate-500"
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
                      type={showPass ? "text" : "password"}
                      autoComplete="new-password"
                      value={form.password}
                      onChange={(e) => set("password", e.target.value)}
                      onFocus={() => setFocused("password")}
                      onBlur={() => setFocused("")}
                      placeholder="••••••••••••"
                      className={`${inputBase} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-3.5 text-slate-500 hover:text-slate-300 transition-colors"
                      tabIndex={-1}
                    >
                      <EyeIcon open={showPass} />
                    </button>
                  </div>
                  <StrengthBar password={form.password} />
                </Field>

                {/* Confirm Password */}
                <Field
                  id="confirmPassword"
                  label="Confirm Password"
                  error={errors.confirmPassword}
                >
                  <div
                    className={`flex items-center rounded-xl border bg-white/5 transition-all duration-200 ${ring("confirmPassword")}`}
                  >
                    <svg
                      className="absolute left-3.5 h-4 w-4 text-slate-500"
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
                    <input
                      id="confirmPassword"
                      type={showPass ? "text" : "password"}
                      autoComplete="new-password"
                      value={form.confirmPassword}
                      onChange={(e) => set("confirmPassword", e.target.value)}
                      onFocus={() => setFocused("confirmPassword")}
                      onBlur={() => setFocused("")}
                      placeholder="••••••••••••"
                      className={inputBase}
                    />
                    {form.confirmPassword &&
                      form.confirmPassword === form.password && (
                        <svg
                          className="absolute right-3.5 h-4 w-4 text-emerald-400"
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
                      )}
                  </div>
                </Field>

                {/* Submit */}
                <button
                  type="submit"
                  disabled={loading}
                  className="relative mt-2 w-full overflow-hidden rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 py-3 text-sm font-bold tracking-wide text-white shadow-lg shadow-blue-600/30 transition-all duration-200 hover:from-blue-500 hover:to-indigo-500 hover:scale-[1.01] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100"
                >
                  <span className="relative flex items-center justify-center gap-2">
                    {loading && <Spinner size="sm" />}
                    {loading ? "Creating account…" : "Create Account"}
                  </span>
                </button>
              </form>

              <p className="mt-6 text-center text-[11px] leading-relaxed text-slate-600">
                By registering you agree to the{" "}
                <span className="text-slate-500">Terms of Access</span> of the
                Government of Bihar.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
