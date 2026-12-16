"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, CheckCircle2, Clock3, ExternalLink, MapPin, XCircle } from "lucide-react";
import { reviewRepair } from "./actions";
import RepairCheck from "./repair-check";

export type RepairCase = {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  ref: string;
  organization: string;
  country: string | null;
  commune: string | null;
  description: string | null;
  reportedAt: string | null;
  lat: number | null;
  lng: number | null;
  before: string | null;
  after: string | null;
  note: string | null;
  submittedAt: string;
  submittedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
};

const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });
const formatDate = (iso: string | null) => (iso ? DATE.format(new Date(iso)) : "—");

export default function RepairReviewList({ pending, recent }: { pending: RepairCase[]; recent: RepairCase[] }) {
  return (
    <div className="space-y-10">
      <section className="space-y-4">
        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-500">
          <Clock3 className="size-4" /> Waiting for review <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">{pending.length}</span>
        </h2>
        {pending.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            <BadgeCheck className="mx-auto mb-2 size-8 text-emerald-500" />
            No repair is waiting. Every declared repair has been reviewed.
          </div>
        ) : (
          pending.map((item) => <RepairCard key={item.id} item={item} />)
        )}
      </section>

      {recent.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Recent decisions</h2>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Pothole</th>
                  <th className="px-4 py-3">Institution</th>
                  <th className="px-4 py-3">Decision</th>
                  <th className="px-4 py-3">Reviewed</th>
                  <th className="px-4 py-3">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recent.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3 font-mono font-semibold">{item.ref}</td>
                    <td className="px-4 py-3">{item.organization}</td>
                    <td className="px-4 py-3">
                      {item.status === "APPROVED" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="size-3.5" /> Repaired
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700">
                          <XCircle className="size-3.5" /> Sent back
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-500">{formatDate(item.reviewedAt)}</td>
                    <td className="px-4 py-3 text-slate-500">{item.reviewNote ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function RepairCard({ item }: { item: RepairCase }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<"idle" | "confirm" | "reject">("idle");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const decide = (decision: "approve" | "reject") => {
    setError(null);
    startTransition(async () => {
      const result = await reviewRepair(item.id, decision, reason);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setMode("idle");
      router.refresh();
    });
  };

  return (
    <article className="grid gap-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <BeforeAfter before={item.before} after={item.after} />

      <div className="flex flex-col gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-lg font-bold">{item.ref}</span>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Waiting for Tengeneza</span>
          </div>
          <p className="mt-1 text-sm font-semibold text-slate-700">
            {item.organization}
            {item.country ? <span className="text-slate-400"> · {item.country}</span> : null}
          </p>
          {(item.commune || item.lat != null) && (
            <p className="mt-1 flex items-center gap-1 text-sm text-slate-500">
              <MapPin className="size-4" />
              {item.commune ?? "Unknown commune"}
              {item.lat != null && item.lng != null && (
                <a
                  className="ml-1 inline-flex items-center gap-0.5 text-teal-700 hover:underline"
                  href={`https://www.google.com/maps?q=${item.lat},${item.lng}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  map <ExternalLink className="size-3" />
                </a>
              )}
            </p>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-xs uppercase text-slate-400">Reported</dt>
            <dd>{formatDate(item.reportedAt)}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-slate-400">Repair declared</dt>
            <dd>{formatDate(item.submittedAt)}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-xs uppercase text-slate-400">Declared by</dt>
            <dd>{item.submittedBy ?? "—"}</dd>
          </div>
        </dl>

        {item.description && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{item.description}</p>}
        {item.note && (
          <p className="rounded-xl border border-teal-100 bg-teal-50 p-3 text-sm text-teal-900">
            <span className="font-semibold">Institution note: </span>
            {item.note}
          </p>
        )}

        {item.after && <RepairCheck after={item.after} />}

        <div className="mt-auto space-y-3">
          {mode === "idle" && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setMode("confirm")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <CheckCircle2 className="size-4" /> Confirm repaired
              </button>
              <button
                type="button"
                onClick={() => setMode("reject")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50"
              >
                <XCircle className="size-4" /> Send back
              </button>
            </div>
          )}

          {mode === "confirm" && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm">
              <p className="font-semibold text-emerald-900">Confirm that {item.ref} is repaired?</p>
              <p className="mt-1 text-emerald-800">The pothole leaves the institution&apos;s active map and moves to its archives, with the before and after photos.</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => decide("approve")}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white disabled:opacity-60"
                >
                  {pending ? "Saving…" : "Yes, it is repaired"}
                </button>
                <button type="button" disabled={pending} onClick={() => setMode("idle")} className="rounded-lg px-3 py-1.5 text-slate-600 hover:bg-white">
                  Cancel
                </button>
              </div>
            </div>
          )}

          {mode === "reject" && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm">
              <label className="font-semibold text-rose-900" htmlFor={`reason-${item.id}`}>
                Why is the repair refused?
              </label>
              <textarea
                id={`reason-${item.id}`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={1000}
                rows={3}
                placeholder="e.g. The after photo does not show the same place."
                className="mt-2 w-full rounded-lg border border-rose-200 bg-white p-2 text-slate-800"
              />
              <p className="mt-1 text-xs text-rose-800">The institution sees this reason; the pothole goes back to “in progress”.</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={pending || !reason.trim()}
                  onClick={() => decide("reject")}
                  className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white disabled:opacity-60"
                >
                  {pending ? "Saving…" : "Send back"}
                </button>
                <button type="button" disabled={pending} onClick={() => setMode("idle")} className="rounded-lg px-3 py-1.5 text-slate-600 hover:bg-white">
                  Cancel
                </button>
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="text-sm font-semibold text-rose-700">
              {error}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

function BeforeAfter({ before, after }: { before: string | null; after: string | null }) {
  const [split, setSplit] = useState(50);
  if (!before || !after) {
    const only = after ?? before;
    return (
      <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl bg-slate-100 text-sm text-slate-400">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {only ? <img src={only} alt="" className="h-full w-full object-cover" /> : "No photo"}
      </div>
    );
  }
  return (
    <div className="relative aspect-[4/3] select-none overflow-hidden rounded-xl bg-slate-900">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={after} alt="After the repair" className="absolute inset-0 h-full w-full object-cover" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={before}
        alt="Before the repair"
        className="absolute inset-0 h-full w-full object-cover"
        style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
      />
      <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow" style={{ left: `${split}%` }} />
      <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">Before</span>
      <span className="absolute right-3 top-3 rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">After</span>
      <input
        type="range"
        min={0}
        max={100}
        value={split}
        onChange={(e) => setSplit(Number(e.target.value))}
        aria-label="Compare before and after"
        className="absolute inset-x-4 bottom-3 accent-white"
      />
    </div>
  );
}
