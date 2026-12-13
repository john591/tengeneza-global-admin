"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, KeyRound, ShieldAlert, ShieldCheck, TerminalSquare, X } from "lucide-react";

import { formatBytes, isServerOnly, quoteIdent, rlsProblem, tableKey, type DatabaseRelationship, type DatabaseTable } from "../types";

export default function TableDetails({ table, relationships, onClose, onSelect }: {
  table: DatabaseTable;
  relationships: DatabaseRelationship[];
  onClose: () => void;
  onSelect: (key: string) => void;
}) {
  const key = tableKey(table.schema, table.name);
  const outgoing = relationships.filter((relationship) => tableKey(relationship.sourceSchema, relationship.sourceTable) === key);
  const incoming = relationships.filter((relationship) => tableKey(relationship.targetSchema, relationship.targetTable) === key);
  const problem = rlsProblem(table);
  const query = `SELECT *\nFROM ${quoteIdent(table.schema)}.${quoteIdent(table.name)}\nLIMIT 50;`;

  return (
    <aside aria-label={`Details for ${key}`} className="max-h-[760px] overflow-y-auto border-t border-slate-200 bg-white lg:border-l lg:border-t-0">
      <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-100 bg-white px-5 py-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{table.schema}</p>
          <h3 className="truncate font-mono text-base font-semibold text-slate-900">{table.name}</h3>
          {table.comment && <p className="mt-1 text-sm text-slate-600">{table.comment}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close table details" className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"><X size={16} /></button>
      </header>

      <div className="space-y-6 px-5 py-4 text-sm">
        <dl className="grid grid-cols-2 gap-3">
          <Fact label="Rows (estimate)" value={table.estimatedRows === undefined ? "—" : table.estimatedRows.toLocaleString()} />
          <Fact label="Size on disk" value={formatBytes(table.sizeBytes)} />
          <Fact label="Columns" value={String(table.columns.length)} />
          <Fact label="Indexes" value={table.indexes ? String(table.indexes.length) : "—"} />
        </dl>

        {table.rlsEnabled !== undefined && (
          <div className={`flex gap-2 rounded-lg p-3 ${problem ? "bg-red-50 text-red-900" : table.rlsEnabled ? "bg-emerald-50 text-emerald-900" : "bg-slate-50 text-slate-700"}`}>
            {problem || !table.rlsEnabled ? <ShieldAlert size={17} aria-hidden className="mt-0.5 shrink-0" /> : <ShieldCheck size={17} aria-hidden className="mt-0.5 shrink-0" />}
            <p>
              <strong>Row-level security {table.rlsEnabled ? "on" : "off"}</strong>
              {table.rlsEnabled && <> · {table.policyCount ?? 0} polic{table.policyCount === 1 ? "y" : "ies"}{table.rlsForced ? " · forced for owner" : ""}</>}
              {problem === "disabled" && <span className="mt-1 block text-xs">This table is exposed through the Data API without RLS.</span>}
              {isServerOnly(table) && <span className="mt-1 block text-xs">Server-only: with no policy, API clients (anon and signed-in users) are denied. Only the service role and security-definer functions can access it. Add a policy only if a client app must read it directly.</span>}
            </p>
          </div>
        )}

        <Link href={`/dashboard/data-model/sql-editor?q=${encodeURIComponent(query)}`} className="inline-flex items-center gap-2 rounded-lg border border-teal-300 px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-50">
          <TerminalSquare size={15} aria-hidden /> Query in SQL editor
        </Link>

        <section>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Columns</h4>
          <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
            {table.columns.map((column) => (
              <li key={column.name} className="px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 font-mono text-xs font-semibold text-slate-800">
                    {column.primaryKey && <KeyRound size={12} aria-label="Primary key" className="shrink-0 text-amber-600" />}
                    <span className="truncate">{column.name}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-slate-500">{column.type}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {[column.nullable ? "nullable" : "not null", column.unique ? "unique" : null, column.defaultValue ? `default ${column.defaultValue}` : null].filter(Boolean).join(" · ")}
                </p>
                {column.comment && <p className="mt-0.5 text-[11px] text-slate-600">{column.comment}</p>}
              </li>
            ))}
          </ul>
        </section>

        <RelationList title="References" icon="out" relationships={outgoing} onSelect={onSelect} />
        <RelationList title="Referenced by" icon="in" relationships={incoming} onSelect={onSelect} />

        {table.indexes && table.indexes.length > 0 && (
          <section>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Indexes</h4>
            <ul className="mt-2 space-y-2">
              {table.indexes.map((index) => (
                <li key={index.name} className="rounded-lg bg-slate-50 p-2.5">
                  <p className="flex items-center gap-2 font-mono text-xs font-semibold text-slate-800">
                    {index.name}
                    {index.primary ? <Badge>primary</Badge> : index.unique ? <Badge>unique</Badge> : null}
                  </p>
                  <p className="mt-1 break-words font-mono text-[11px] text-slate-500">{index.definition}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </aside>
  );
}

function RelationList({ title, icon, relationships, onSelect }: {
  title: string;
  icon: "in" | "out";
  relationships: DatabaseRelationship[];
  onSelect: (key: string) => void;
}) {
  return (
    <section>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title} ({relationships.length})</h4>
      {relationships.length === 0 ? <p className="mt-2 text-xs text-slate-400">None</p> : (
        <ul className="mt-2 space-y-1.5">
          {relationships.map((relationship) => {
            const otherKey = icon === "out"
              ? tableKey(relationship.targetSchema, relationship.targetTable)
              : tableKey(relationship.sourceSchema, relationship.sourceTable);
            const ownColumns = icon === "out" ? relationship.sourceColumns : relationship.targetColumns;
            const otherColumns = icon === "out" ? relationship.targetColumns : relationship.sourceColumns;
            return (
              <li key={`${relationship.sourceSchema}.${relationship.sourceTable}.${relationship.name}`}>
                <button type="button" onClick={() => onSelect(otherKey)} className="flex w-full cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-2 text-left hover:border-teal-400 hover:bg-teal-50/40">
                  {icon === "out" ? <ArrowRight size={14} aria-hidden className="mt-0.5 shrink-0 text-teal-700" /> : <ArrowLeft size={14} aria-hidden className="mt-0.5 shrink-0 text-teal-700" />}
                  <span className="min-w-0 font-mono text-xs">
                    <span className="text-slate-500">{ownColumns.join(", ")} {icon === "out" ? "→" : "←"}</span>{" "}
                    <span className="font-semibold text-slate-800">{otherKey}</span>
                    <span className="text-slate-500">({otherColumns.join(", ")})</span>
                    {relationship.onDelete && relationship.onDelete !== "NO ACTION" && <span className="mt-0.5 block text-[10px] text-slate-500">on delete {relationship.onDelete.toLowerCase()}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg bg-slate-50 p-2.5"><dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt><dd className="mt-0.5 font-semibold tabular-nums text-slate-900">{value}</dd></div>;
}

function Badge({ children }: { children: React.ReactNode }) {
  return <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">{children}</span>;
}
