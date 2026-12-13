"use client";

import { useEffect, useState, useTransition, type FormEvent, type KeyboardEvent } from "react";
import { Copy, Download, History, LoaderCircle, Lock, Play, TerminalSquare, Unlock, X } from "lucide-react";

import { executeAdminSql, type SqlExecutionResult } from "../actions";
import { destructiveReason, looksReadOnly } from "./sql-safety";

const DEFAULT_QUERY = "SELECT * FROM public.organizations LIMIT 20;";
const HISTORY_KEY = "tengeneza:sql-editor-history";
const HISTORY_LIMIT = 20;

type HistoryEntry = { query: string; ranAt: string; ok: boolean; readOnly: boolean };

function prettyValue(value: unknown) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function toCsv(columns: string[], rows: Record<string, unknown>[]) {
  const cell = (value: unknown) => {
    const text = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    // Quote, and defuse spreadsheet formulas in exported cells.
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return [columns.map(cell).join(","), ...rows.map((row) => columns.map((column) => cell(row[column])).join(","))].join("\r\n");
}

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function readHistory(): HistoryEntry[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(HISTORY_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.slice(0, HISTORY_LIMIT) : [];
  } catch {
    return [];
  }
}

export default function SqlEditor({ initialQuery }: { initialQuery?: string }) {
  const [query, setQuery] = useState(initialQuery || DEFAULT_QUERY);
  const [readOnly, setReadOnly] = useState(true);
  const [execution, setExecution] = useState<SqlExecutionResult | null>(null);
  const [confirming, setConfirming] = useState<{ reason: string } | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    setHistory(readHistory());
  }, []);

  function remember(entry: HistoryEntry) {
    const next = [entry, ...history.filter((item) => item.query !== entry.query)].slice(0, HISTORY_LIMIT);
    setHistory(next);
    try {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    } catch {
      // History is a convenience; ignore blocked storage.
    }
  }

  function run() {
    const sql = query.trim();
    if (!sql || pending) return;
    setExecution(null);
    setCopied(false);
    startTransition(async () => {
      let result: SqlExecutionResult;
      try {
        result = await executeAdminSql(sql, { readOnly });
      } catch {
        result = { success: false, message: "The request failed. Check your connection and try again." };
      }
      setExecution(result);
      remember({ query: sql, ranAt: new Date().toISOString(), ok: result.success, readOnly });
    });
  }

  function requestRun() {
    const reason = !readOnly ? destructiveReason(query) : null;
    if (reason) {
      setConfirmText("");
      setConfirming({ reason });
      return;
    }
    run();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    requestRun();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      requestRun();
    }
  }

  const result = execution?.success ? execution.result : null;
  const resultColumns = result?.kind === "rows" ? [...new Set(result.rows.flatMap((row) => Object.keys(row)))] : [];
  const suggestReadWrite = readOnly && !looksReadOnly(query) && query.trim().length > 0;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-800"><TerminalSquare size={19} aria-hidden /></div>
          <div>
            <h2 className="font-semibold text-slate-900">SQL Editor</h2>
            <p className="mt-0.5 text-sm text-slate-500">One statement at a time · up to 500 rows · 15-second timeout.</p>
          </div>
        </div>
        <div role="radiogroup" aria-label="Execution mode" className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
          <button type="button" role="radio" aria-checked={readOnly} onClick={() => setReadOnly(true)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold ${readOnly ? "bg-white text-teal-800 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>
            <Lock size={14} aria-hidden /> Read-only
          </button>
          <button type="button" role="radio" aria-checked={!readOnly} onClick={() => setReadOnly(false)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold ${!readOnly ? "bg-amber-500 text-white shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>
            <Unlock size={14} aria-hidden /> Read-write
          </button>
        </div>
      </header>

      <form onSubmit={handleSubmit} className="space-y-4 p-5">
        {!readOnly && (
          <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <strong>Read-write mode.</strong> Statements can change or delete production data. Destructive statements ask for confirmation first.
          </p>
        )}
        <label htmlFor="data-model-sql" className="sr-only">SQL statement</label>
        <textarea
          id="data-model-sql"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-describedby="sql-editor-hint"
          className={`min-h-72 w-full resize-y rounded-xl border bg-[#0b1722] p-4 font-mono text-sm leading-6 text-emerald-100 outline-none focus:ring-2 ${readOnly ? "border-slate-700 focus:border-teal-500 focus:ring-teal-100" : "border-amber-500 focus:border-amber-400 focus:ring-amber-100"}`}
          placeholder={DEFAULT_QUERY}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id="sql-editor-hint" className="text-xs text-slate-500">
            Press <kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-sans text-[11px]">Ctrl</kbd>/<kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-sans text-[11px]">⌘</kbd> + <kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-sans text-[11px]">Enter</kbd> to run.
            {suggestReadWrite && " This looks like a write: it will fail in read-only mode."}
          </p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setShowHistory((value) => !value)} aria-expanded={showHistory} disabled={history.length === 0}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
              <History size={15} aria-hidden /> History
            </button>
            <button type="submit" disabled={pending || !query.trim()} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold text-white transition disabled:cursor-wait disabled:opacity-50 ${readOnly ? "bg-teal-700 hover:bg-teal-800" : "bg-amber-600 hover:bg-amber-700"}`}>
              {pending ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <Play size={15} fill="currentColor" aria-hidden />}
              {pending ? "Running…" : readOnly ? "Run (read-only)" : "Run (read-write)"}
            </button>
          </div>
        </div>

        {showHistory && history.length > 0 && (
          <section aria-label="Recent statements" className="rounded-xl border border-slate-200">
            <header className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Recent statements (this browser)</h3>
              <button type="button" onClick={() => { setHistory([]); try { window.localStorage.removeItem(HISTORY_KEY); } catch {} setShowHistory(false); }} className="cursor-pointer text-xs font-semibold text-slate-500 hover:text-red-700">Clear</button>
            </header>
            <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
              {history.map((entry) => (
                <li key={`${entry.ranAt}-${entry.query.slice(0, 20)}`}>
                  <button type="button" onClick={() => { setQuery(entry.query); setShowHistory(false); }} className="flex w-full cursor-pointer items-start gap-3 px-4 py-2 text-left hover:bg-slate-50">
                    <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${entry.ok ? "bg-emerald-500" : "bg-red-500"}`} aria-label={entry.ok ? "Succeeded" : "Failed"} />
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-700">{entry.query.replace(/\s+/g, " ")}</span>
                    <span className="shrink-0 text-[11px] text-slate-400">{entry.readOnly ? "read-only" : "read-write"} · {new Date(entry.ranAt).toLocaleString("en", { dateStyle: "short", timeStyle: "short" })}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {execution && !execution.success && <p role="alert" className="whitespace-pre-wrap rounded-lg border border-red-200 bg-red-50 p-3 font-mono text-sm text-red-800">{execution.message}</p>}
        {result?.kind === "command" && (
          <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            Statement completed. Rows affected: {result.rowsAffected.toLocaleString()}.{result.durationMs !== null && ` (${result.durationMs} ms)`}
          </p>
        )}
        {result?.kind === "rows" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="text-sm text-slate-600">
                {result.rowCount.toLocaleString()} row{result.rowCount === 1 ? "" : "s"} returned{result.truncated ? " (first 500 shown)" : ""}{result.durationMs !== null && ` in ${result.durationMs} ms`}.
              </p>
              {result.rows.length > 0 && (
                <div className="flex gap-2">
                  <button type="button" onClick={async () => { await navigator.clipboard.writeText(JSON.stringify(result.rows, null, 2)); setCopied(true); }} className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Copy size={13} aria-hidden /> {copied ? "Copied" : "Copy JSON"}</button>
                  <button type="button" onClick={() => download(`query-${Date.now()}.csv`, toCsv(resultColumns, result.rows), "text/csv;charset=utf-8")} className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Download size={13} aria-hidden /> CSV</button>
                  <button type="button" onClick={() => download(`query-${Date.now()}.json`, JSON.stringify(result.rows, null, 2), "application/json")} className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Download size={13} aria-hidden /> JSON</button>
                </div>
              )}
            </div>
            {result.rows.length === 0 ? <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">Query completed with no rows.</p> : (
              <div className="max-h-[560px] overflow-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-max text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-slate-600"><tr><th scope="col" className="px-3 py-2.5 text-right font-semibold text-slate-400">#</th>{resultColumns.map((column) => <th key={column} scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">{column}</th>)}</tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.rows.map((row, rowIndex) => (
                      <tr key={rowIndex} className="odd:bg-white even:bg-slate-50">
                        <td className="px-3 py-2 text-right tabular-nums text-slate-400">{rowIndex + 1}</td>
                        {resultColumns.map((column) => <td key={column} className={`max-w-96 whitespace-pre-wrap break-words px-3 py-2 font-mono ${row[column] === null || row[column] === undefined ? "italic text-slate-400" : "text-slate-700"}`}>{prettyValue(row[column])}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </form>

      {confirming && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4">
          <section role="alertdialog" aria-modal="true" aria-labelledby="sql-confirm-title" className="w-full max-w-lg rounded-2xl bg-white shadow-2xl"
            onKeyDown={(event) => { if (event.key === "Escape") setConfirming(null); }}>
            <header className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 id="sql-confirm-title" className="text-lg font-semibold text-slate-900">Run a destructive statement?</h2>
              <button type="button" onClick={() => setConfirming(null)} aria-label="Cancel" className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
            </header>
            <form className="space-y-4 px-6 py-5" onSubmit={(event) => {
              event.preventDefault();
              if (confirmText !== "RUN") return;
              setConfirming(null);
              run();
            }}>
              <p className="text-sm leading-6 text-slate-700">{confirming.reason}</p>
              <pre className="max-h-40 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-xs text-emerald-100">{query.trim()}</pre>
              <label className="block text-sm font-medium text-slate-700">
                Type <span className="font-bold text-red-700">RUN</span> to confirm
                <input autoFocus value={confirmText} onChange={(event) => setConfirmText(event.target.value)} autoComplete="off" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
              </label>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setConfirming(null)} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
                <button type="submit" disabled={confirmText !== "RUN"} className="cursor-pointer rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50">Run statement</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
