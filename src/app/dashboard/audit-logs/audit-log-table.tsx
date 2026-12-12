"use client";

import { useMemo, useState } from "react";
import { Search, ShieldCheck } from "lucide-react";

export type AuditLogEntry = {
  id: number;
  occurred_at: string;
  actor_user_id: string | null;
  action: "INSERT" | "UPDATE" | "DELETE";
  table_schema: string;
  table_name: string;
  record_key: Record<string, unknown>;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
};

const actions = ["ALL", "INSERT", "UPDATE", "DELETE"] as const;

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default function AuditLogTable({ entries }: { entries: AuditLogEntry[] }) {
  const [actionFilter, setActionFilter] = useState<(typeof actions)[number]>("ALL");
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (actionFilter !== "ALL" && entry.action !== actionFilter) return false;
      if (!term) return true;
      return [entry.table_schema, entry.table_name, entry.actor_user_id ?? "", JSON.stringify(entry.record_key ?? {})]
        .some((value) => value.toLowerCase().includes(term));
    });
  }, [entries, actionFilter, search]);

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-800"><ShieldCheck size={20} /></div>
          <div><h2 className="font-semibold text-slate-900">Database change history</h2><p className="mt-0.5 text-sm text-slate-500">Latest {entries.length} of up to 250 recorded changes.</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative"><span className="sr-only">Search audit logs</span><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search table or ID" className="w-52 rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-teal-500" /></label>
          <label><span className="sr-only">Filter action</span><select value={actionFilter} onChange={(event) => setActionFilter(event.target.value as (typeof actions)[number])} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-teal-500">{actions.map((action) => <option key={action} value={action}>{action === "ALL" ? "All actions" : action}</option>)}</select></label>
        </div>
      </header>

      {filtered.length === 0 ? (
        <div className="p-10 text-center"><p className="font-semibold text-slate-700">{entries.length ? "No matching audit events." : "No changes recorded yet."}</p><p className="mt-1 text-sm text-slate-500">Changes will appear here after the audit migration is installed.</p></div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3 font-semibold">Time</th><th className="px-5 py-3 font-semibold">Action</th><th className="px-5 py-3 font-semibold">Entity</th><th className="px-5 py-3 font-semibold">Record</th><th className="px-5 py-3 font-semibold">Actor</th><th className="px-5 py-3 font-semibold">Change details</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((entry) => {
                const actionClass = entry.action === "DELETE" ? "bg-red-50 text-red-700" : entry.action === "INSERT" ? "bg-emerald-50 text-emerald-800" : "bg-blue-50 text-blue-800";
                return (
                  <tr key={entry.id} className="align-top hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-600">{formatDate(entry.occurred_at)}</td>
                    <td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${actionClass}`}>{entry.action}</span></td>
                    <td className="px-5 py-4"><span className="font-medium text-slate-800">{entry.table_name}</span><span className="mt-0.5 block text-xs text-slate-400">{entry.table_schema}</span></td>
                    <td className="max-w-52 break-all px-5 py-4 font-mono text-xs text-slate-600">{JSON.stringify(entry.record_key ?? {})}</td>
                    <td className="px-5 py-4 font-mono text-xs text-slate-500">{entry.actor_user_id ?? "System / API"}</td>
                    <td className="px-5 py-4"><details className="max-w-md"><summary className="cursor-pointer text-xs font-semibold text-teal-800">View old / new values</summary><div className="mt-2 grid gap-2">{entry.old_data && <pre className="max-h-48 overflow-auto rounded-lg bg-red-50 p-2 text-[10px] leading-4 text-slate-700">{JSON.stringify(entry.old_data, null, 2)}</pre>}{entry.new_data && <pre className="max-h-48 overflow-auto rounded-lg bg-emerald-50 p-2 text-[10px] leading-4 text-slate-700">{JSON.stringify(entry.new_data, null, 2)}</pre>}</div></details></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
