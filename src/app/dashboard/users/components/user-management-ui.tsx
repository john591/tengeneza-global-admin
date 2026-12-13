"use client";

import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

export const inputClass = "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";

export type ActionResult = { success: boolean; message: string };
export type Feedback = { text: string; error: boolean } | null;

export function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });
}

const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])";

export function Modal({ title, onClose, children, wide = false, role = "dialog" }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  role?: "dialog" | "alertdialog";
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";

    const dialog = dialogRef.current;
    const focusTimer = window.requestAnimationFrame(() => dialog?.querySelector<HTMLElement>(FOCUSABLE)?.focus());

    function keepFocusInside(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", keepFocusInside);
    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener("keydown", keepFocusInside);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4" onMouseDown={(event) => event.stopPropagation()}>
      <section ref={dialogRef} role={role} aria-modal="true" aria-label={title} tabIndex={-1} className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${wide ? "max-w-5xl" : "max-w-lg"}`}>
        <header className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close dialog" title="Close" className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:border-slate-400 hover:bg-slate-100 hover:text-slate-900">
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto px-6 py-5">{children}</div>
      </section>
    </div>
  );
}

export type ConfirmRequest = {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  run: () => Promise<ActionResult>;
};

/** Replaces window.confirm: accessible, styled, and shows the action's result. */
export function ConfirmDialog({ request, pending, feedback, onConfirm, onClose }: {
  request: ConfirmRequest;
  pending: boolean;
  feedback: Feedback;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal title={request.title} onClose={onClose} role="alertdialog">
      <div className="space-y-4">
        <div className="text-sm leading-6 text-slate-600">{request.body}</div>
        <ActionMessage feedback={feedback} />
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} disabled={pending} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-wait">Cancel</button>
          <button type="button" onClick={onConfirm} disabled={pending} className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-60 ${request.danger ? "bg-red-700 hover:bg-red-800" : "bg-teal-700 hover:bg-teal-800"}`}>
            {pending ? "Working…" : request.confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function ActionMessage({ feedback }: { feedback: Feedback }) {
  if (!feedback) return null;
  return (
    <p role={feedback.error ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${feedback.error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
      {feedback.text}
    </p>
  );
}

export function FormButtons({ onCancel, pending, submitLabel, busyLabel, danger = false }: { onCancel: () => void; pending: boolean; submitLabel: string; busyLabel: string; danger?: boolean }) {
  return (
    <div className="flex justify-end gap-3 pt-2">
      <button type="button" onClick={onCancel} disabled={pending} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-wait">Cancel</button>
      <button type="submit" disabled={pending} className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-60 ${danger ? "bg-red-700 hover:bg-red-800" : "bg-teal-700 hover:bg-teal-800"}`}>{pending ? busyLabel : submitLabel}</button>
    </div>
  );
}

export function Detail({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 rounded-lg bg-slate-50 p-3"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt><dd className="mt-1 break-words text-sm text-slate-900">{value}</dd></div>;
}

const PILL_TONES: Record<string, string> = {
  ACTIVE: "bg-emerald-100 text-emerald-800",
  ACCEPTED: "bg-emerald-100 text-emerald-800",
  PENDING: "bg-amber-100 text-amber-800",
  SUSPENDED: "bg-amber-100 text-amber-800",
  FAILED: "bg-red-100 text-red-800",
  DISABLED: "bg-red-100 text-red-800",
  REMOVED: "bg-slate-100 text-slate-700",
  REVOKED: "bg-slate-100 text-slate-700",
};

export function StatusPill({ status }: { status: string }) {
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${PILL_TONES[status] ?? "bg-slate-100 text-slate-700"}`}>{status.charAt(0) + status.slice(1).toLowerCase()}</span>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-500">{children}</p>;
}
