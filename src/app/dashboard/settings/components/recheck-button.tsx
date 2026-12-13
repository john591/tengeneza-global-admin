"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { RefreshCw } from "lucide-react";

export default function RecheckButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button type="button" onClick={() => startTransition(() => router.refresh())} disabled={pending}
      className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-teal-500 hover:text-teal-800 disabled:cursor-wait disabled:opacity-60">
      <RefreshCw size={15} aria-hidden className={pending ? "animate-spin" : ""} />
      {pending ? "Checking…" : "Run checks again"}
    </button>
  );
}
