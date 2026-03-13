import useToast from "@/hooks/useToast";

const VARIANTS = {
  info:     { bar: "bg-brand-500",  ring: "ring-brand-100",  icon: "i",  title: "text-brand-700"  },
  success:  { bar: "bg-green-500",  ring: "ring-green-100",  icon: "ok", title: "text-green-700"  },
  warning:  { bar: "bg-amber-500",  ring: "ring-amber-100",  icon: "!",  title: "text-amber-700"  },
  error:    { bar: "bg-red-500",    ring: "ring-red-100",    icon: "x",  title: "text-red-700"    },
  report:   { bar: "bg-brand-600",  ring: "ring-brand-100",  icon: "r",  title: "text-brand-700"  },
  risk:     { bar: "bg-orange-500", ring: "ring-orange-100", icon: "!",  title: "text-orange-700" },
  resource: { bar: "bg-amber-600",  ring: "ring-amber-100",  icon: "~",  title: "text-amber-700"  },
};

export default function Toast({ toast: t }) {
  const { dismiss } = useToast();
  const v = VARIANTS[t.variant] ?? VARIANTS.info;
  return (
    <div role="alert" aria-live="assertive" aria-atomic="true"
      className={`toast-enter relative flex w-80 items-start overflow-hidden rounded-sm bg-white shadow-md ring-1 ${v.ring}`}>
      <div className={`absolute inset-y-0 left-0 w-1 ${v.bar}`} />
      <div className="min-w-0 flex-1 px-4 py-3 pl-5">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className={`text-xs font-semibold ${v.title}`}>{t.title}</p>
            {t.message && <p className="mt-0.5 text-[11px] text-gray-500">{t.message}</p>}
          </div>
          <button onClick={() => dismiss(t.id)} aria-label="Dismiss"
            className="text-xs text-gray-300 hover:text-gray-500">x</button>
        </div>
      </div>
    </div>
  );
}