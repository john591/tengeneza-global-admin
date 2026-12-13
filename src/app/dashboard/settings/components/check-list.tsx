import { AlertTriangle, CheckCircle2, Info, XCircle, type LucideIcon } from "lucide-react";

import type { CheckStatus, HealthCheck } from "@/lib/settings/health";

const STATUS: Record<CheckStatus, { icon: LucideIcon; label: string; className: string }> = {
  ok: { icon: CheckCircle2, label: "OK", className: "bg-emerald-50 text-emerald-800" },
  warning: { icon: AlertTriangle, label: "Warning", className: "bg-amber-50 text-amber-800" },
  error: { icon: XCircle, label: "Problem", className: "bg-red-50 text-red-800" },
  info: { icon: Info, label: "Info", className: "bg-slate-100 text-slate-700" },
};

export function StatusBadge({ status, value }: { status: CheckStatus; value: string }) {
  const { icon: Icon, label, className } = STATUS[status];
  return (
    <span className={`inline-flex max-w-full items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${className}`}>
      <Icon size={14} aria-hidden className="shrink-0" />
      <span className="sr-only">{label}: </span>
      <span className="truncate">{value}</span>
    </span>
  );
}

export function CheckList({ checks }: { checks: HealthCheck[] }) {
  return (
    <ul className="mt-4">
      {checks.map((item) => (
        <li key={item.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-slate-100 py-3.5 last:border-0 last:pb-0">
          <div className="min-w-0 flex-1 basis-60">
            <p className="font-medium text-slate-800">{item.label}</p>
            {item.detail && <p className="mt-1 text-xs leading-5 text-slate-500">{item.detail}</p>}
            {item.hint && <p className="mt-1 font-mono text-[11px] text-slate-400">{item.hint}</p>}
          </div>
          <StatusBadge status={item.status} value={item.value} />
        </li>
      ))}
    </ul>
  );
}

export function Card({ icon: Icon, title, description, children }: { icon: LucideIcon; title: string; description: string; children: React.ReactNode }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-800"><Icon size={20} aria-hidden /></span>
        <div>
          <h2 className="font-bold text-slate-900">{title}</h2>
          <p className="mt-0.5 text-sm text-slate-500">{description}</p>
        </div>
      </div>
      {children}
    </article>
  );
}

export function CheckSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="mt-4 space-y-4" aria-busy="true" aria-label="Running checks">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center justify-between gap-4">
          <div className="h-4 w-48 animate-pulse rounded bg-slate-100" />
          <div className="h-6 w-24 animate-pulse rounded-full bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export function summarize(checks: HealthCheck[]) {
  return {
    errors: checks.filter((item) => item.status === "error").length,
    warnings: checks.filter((item) => item.status === "warning").length,
  };
}
