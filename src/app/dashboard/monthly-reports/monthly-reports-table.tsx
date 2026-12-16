"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock3, Loader2, Send } from "lucide-react";
import { sendMonthlyReport } from "./actions";

export type OrgReportRow = {
  id: string;
  name: string;
  slug: string;
  country: string | null;
  createdAt: string | null;
  sentAt: string | null;
  summary: Record<string, string>;
};

const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

function monthOptions() {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const value = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    return { value, label: new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(d) + (i === 0 ? " (in progress)" : "") };
  });
}

export default function MonthlyReportsTable({ month, rows, secretConfigured }: { month: string; rows: OrgReportRow[]; secretConfigured: boolean }) {
  const router = useRouter();
  const [options] = useState(monthOptions);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [messages, setMessages] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [, startTransition] = useTransition();
  const [all, setAll] = useState<{ done: number; total: number } | null>(null);

  async function send(id: string) {
    setBusy((b) => new Set(b).add(id));
    const result = await sendMonthlyReport(id, month);
    setMessages((m) => ({
      ...m,
      [id]: result.ok
        ? { ok: true, text: `Sent · ${result.emailed} email${result.emailed === 1 ? "" : "s"}${result.warning ? ` · ${result.warning}` : ""}` }
        : { ok: false, text: result.message },
    }));
    setBusy((b) => {
      const next = new Set(b);
      next.delete(id);
      return next;
    });
  }

  async function sendAll() {
    const targets = rows.filter((r) => !r.sentAt);
    if (!targets.length || !confirm(`Produce and send the ${month} report to ${targets.length} institution(s)?`)) return;
    setAll({ done: 0, total: targets.length });
    // One at a time: each report takes a few seconds to produce.
    for (const [i, row] of targets.entries()) {
      await send(row.id);
      setAll({ done: i + 1, total: targets.length });
    }
    setAll(null);
    startTransition(() => router.refresh());
  }

  const pending = rows.filter((r) => !r.sentAt).length;

  return (
    <div className="space-y-4">
      {!secretConfigured && (
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Set <code className="rounded bg-white px-1">INTERNAL_API_SECRET</code> (same value, at least 32 characters) in global-admin and core-platform to produce reports.
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <label className="flex items-center gap-2 text-sm font-semibold">
          Month
          <select
            value={month}
            onChange={(e) => router.push(`/dashboard/monthly-reports?month=${e.target.value}`)}
            className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm font-normal"
          >
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <span className="text-sm text-slate-500">
          {rows.length - pending} of {rows.length} active institutions sent
        </span>
        <span className="flex-1" />
        {all && <span className="text-sm text-slate-500">Sending {all.done} / {all.total}…</span>}
        <button
          type="button"
          disabled={!pending || !!all || !secretConfigured}
          onClick={sendAll}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          <Send className="size-4" /> Send to all not yet sent ({pending})
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Institution</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Key figures</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => {
              const isBusy = busy.has(row.id);
              const message = messages[row.id];
              return (
                <tr key={row.id} className="align-top">
                  <td className="px-4 py-3">
                    <div className="font-semibold">{row.name}</div>
                    <div className="text-xs text-slate-500">
                      {row.slug}
                      {row.country ? ` · ${row.country}` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {row.sentAt ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="size-3.5" /> Sent {DATE.format(new Date(row.sentAt))}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                        <Clock3 className="size-3.5" /> Not sent
                      </span>
                    )}
                    {message && <p className={`mt-1 text-xs ${message.ok ? "text-emerald-700" : "text-rose-700"}`}>{message.text}</p>}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {Object.entries(row.summary)
                      .slice(0, 3)
                      .map(([k, v]) => (
                        <div key={k}>
                          {k}: <span className="font-semibold text-slate-800">{v}</span>
                        </div>
                      ))}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={isBusy || !!all || !secretConfigured}
                      onClick={async () => {
                        await send(row.id);
                        startTransition(() => router.refresh());
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"
                    >
                      {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                      {row.sentAt ? "Send again" : "Produce and send"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-8 text-center text-sm text-slate-500">No active institution.</p>}
      </div>
    </div>
  );
}
