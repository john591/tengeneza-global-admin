"use client";

import { useState, useTransition, type FormEvent } from "react";
import { LoaderCircle, Play, TerminalSquare } from "lucide-react";
import { executeAdminSql, type SqlExecutionResult } from "../actions";

function prettyValue(value: unknown) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export default function SqlEditor() {
  const [query, setQuery] = useState("SELECT * FROM public.organizations LIMIT 20;");
  const [execution, setExecution] = useState<SqlExecutionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function handleExecute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setExecution(null);
    startTransition(async () => {
      setExecution(await executeAdminSql(query));
    });
  }

  const result = execution?.success ? execution.result : null;
  const resultColumns = result?.kind === "rows" && result.rows.length > 0
    ? Object.keys(result.rows[0])
    : [];

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-800"><TerminalSquare size={19} /></div>
        <div>
          <h2 className="font-semibold text-slate-900">SQL Editor</h2>
          <p className="mt-0.5 text-sm text-slate-500">Run one SQL statement as an active Global Admin. Results are limited to 500 rows and 15 seconds.</p>
        </div>
      </header>
      <form onSubmit={handleExecute} className="space-y-4 p-5">
        <label htmlFor="data-model-sql" className="sr-only">SQL statement</label>
        <textarea
          id="data-model-sql"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          className="min-h-72 w-full resize-y rounded-xl border border-slate-700 bg-[#0b1722] p-4 font-mono text-sm leading-6 text-emerald-100 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
          placeholder="SELECT * FROM public.organizations LIMIT 20;"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">Statements execute with the database privileges reserved for this Global Admin tool.</p>
          <button type="submit" disabled={pending || !query.trim()} className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-wait disabled:opacity-50">
            {pending ? <LoaderCircle size={16} className="animate-spin" /> : <Play size={15} fill="currentColor" />}
            {pending ? "Running query..." : "Run SQL"}
          </button>
        </div>

        {execution && !execution.success && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{execution.message}</p>}
        {execution?.success && result?.kind === "command" && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Statement completed. Rows affected: {result.rowsAffected}.</p>}
        {execution?.success && result?.kind === "rows" && (
          <div className="space-y-2">
            <p role="status" className="text-sm text-slate-600">{result.rowCount} rows returned.{result.truncated ? " Showing the first 500 rows." : ""}</p>
            {result.rows.length === 0 ? <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">Query completed with no rows.</p> : (
              <div className="max-h-[560px] overflow-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-max text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-slate-600"><tr>{resultColumns.map((column) => <th key={column} className="whitespace-nowrap px-3 py-2.5 font-semibold">{column}</th>)}</tr></thead>
                  <tbody className="divide-y divide-slate-100">{result.rows.map((row, rowIndex) => <tr key={rowIndex} className="odd:bg-white even:bg-slate-50">{resultColumns.map((column) => <td key={column} className="max-w-96 whitespace-pre-wrap break-words px-3 py-2 font-mono text-slate-700">{prettyValue(row[column])}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </form>
    </section>
  );
}
