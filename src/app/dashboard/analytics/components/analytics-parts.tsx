import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

export function Delta({ current, previous }: { current: number; previous: number }) {
  if (current === previous) {
    return <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Minus size={13} aria-hidden /> Same as previous 30 days</span>;
  }
  const up = current > previous;
  const change = previous ? `${Math.round((Math.abs(current - previous) / previous) * 100)}%` : `+${current}`;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${up ? "text-emerald-700" : "text-slate-600"}`}>
      {up ? <ArrowUpRight size={13} aria-hidden /> : <ArrowDownRight size={13} aria-hidden />}
      {up ? "Up" : "Down"} {change} vs previous 30 days ({previous})
    </span>
  );
}

export function Metric({ label, value, note, icon: Icon, children }: {
  label: string;
  value: number;
  note: string;
  icon: LucideIcon;
  children?: React.ReactNode;
}) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-slate-700">{label}</h2>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-800"><Icon size={18} aria-hidden /></div>
      </div>
      <p className="mt-3 text-3xl font-bold tabular-nums text-slate-900">{value.toLocaleString()}</p>
      <p className="mt-1 text-xs text-slate-500">{note}</p>
      {children && <div className="mt-3">{children}</div>}
    </article>
  );
}

/** Horizontal share bar. Text stays in text colors; the bar only shows size. */
export function DistributionList({ rows, total, empty }: { rows: { label: string; count: number }[]; total: number; empty: string }) {
  if (!rows.length) return <p className="mt-6 text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="mt-5 space-y-4">
      {rows.map((row) => {
        const share = total ? (row.count / total) * 100 : 0;
        return (
          <li key={row.label}>
            <div className="mb-1.5 flex justify-between gap-3 text-sm">
              <span className="truncate font-medium text-slate-700">{formatLabel(row.label)}</span>
              <span className="tabular-nums text-slate-500">{row.count.toLocaleString()} <span className="text-slate-400">· {Math.round(share)}%</span></span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${formatLabel(row.label)}: ${Math.round(share)}%`}>
              <div className="h-full rounded-full bg-teal-600" style={{ width: `${share}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function formatLabel(value: string) {
  return value.includes("_") || value === value.toUpperCase()
    ? value.charAt(0) + value.slice(1).toLowerCase().replaceAll("_", " ")
    : value;
}

export function Panel({ title, description, children, className = "" }: { title: string; description: string; children: React.ReactNode; className?: string }) {
  return (
    <article className={`rounded-2xl border border-slate-200 bg-white p-6 shadow-sm ${className}`}>
      <h2 className="font-bold text-slate-900">{title}</h2>
      <p className="mt-1 text-sm text-slate-500">{description}</p>
      {children}
    </article>
  );
}
