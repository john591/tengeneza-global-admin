"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";

/** The institution's Core Platform address, opening in a new tab, with a copy button. */
export default function TenantLink({ href, label }: { href: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1.5 text-sm">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-w-0 items-center gap-1 font-medium text-teal-700 hover:text-teal-800 hover:underline"
      >
        <span className="truncate">{label}</span>
        <ExternalLink size={14} aria-hidden="true" className="shrink-0" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
      <button
        type="button"
        onClick={copy}
        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        aria-label={copied ? "Address copied" : "Copy institution address"}
        title={copied ? "Copied" : "Copy address"}
      >
        {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
      </button>
    </span>
  );
}
