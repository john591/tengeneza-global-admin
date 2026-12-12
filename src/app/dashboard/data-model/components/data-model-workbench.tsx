"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent, type PointerEvent } from "react";
import { Database, KeyRound, LoaderCircle, Play, Table2 } from "lucide-react";
import { executeAdminSql, type SqlExecutionResult } from "../actions";

export type DatabaseColumn = {
  name: string;
  type: string;
  nullable: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
};

export type DatabaseTable = {
  schema: string;
  name: string;
  columns: DatabaseColumn[];
};

export type DatabaseRelationship = {
  name: string;
  sourceSchema: string;
  sourceTable: string;
  sourceColumns: string[];
  targetSchema: string;
  targetTable: string;
  targetColumns: string[];
};

export type DatabaseModel = {
  databaseName: string;
  tables: DatabaseTable[];
  relationships: DatabaseRelationship[];
};

type Position = { x: number; y: number };
type DragState = { key: string; offsetX: number; offsetY: number };

const CARD_WIDTH = 320;
const COLUMN_HEIGHT = 34;
const CARD_HEADER_HEIGHT = 48;
const CANVAS_PADDING = 32;
const GRID_X = 360;
const GRID_Y = 390;

function tableKey(schema: string, table: string) {
  return `${schema}.${table}`;
}

function initialPositions(tables: DatabaseTable[]) {
  return Object.fromEntries(tables.map((table, index) => [
    tableKey(table.schema, table.name),
    { x: CANVAS_PADDING + (index % 3) * GRID_X, y: CANVAS_PADDING + Math.floor(index / 3) * GRID_Y },
  ])) as Record<string, Position>;
}

function prettyValue(value: unknown) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export default function DataModelWorkbench({ model, schemaError }: { model: DatabaseModel | null; schemaError: string }) {
  const tables = model?.tables ?? [];
  const relationships = model?.relationships ?? [];
  const canvasRef = useRef<HTMLDivElement>(null);
  const [positions, setPositions] = useState<Record<string, Position>>(() => initialPositions(tables));
  const [drag, setDrag] = useState<DragState | null>(null);
  const [query, setQuery] = useState("SELECT * FROM public.organizations LIMIT 20;");
  const [execution, setExecution] = useState<SqlExecutionResult | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    setPositions((current) => ({ ...initialPositions(tables), ...current }));
  }, [tables]);

  const width = useMemo(() => Math.max(1100, Math.ceil(tables.length / 3) * 0 + (Math.min(Math.max(tables.length, 1), 3) * GRID_X) + 100), [tables.length]);
  const rows = Math.max(1, Math.ceil(tables.length / 3));
  const height = CANVAS_PADDING * 2 + rows * GRID_Y;
  const tableKeys = useMemo(() => new Set(tables.map((table) => tableKey(table.schema, table.name))), [tables]);

  function onHeaderPointerDown(event: PointerEvent<HTMLDivElement>, key: string) {
    if (!canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const position = positions[key] ?? { x: CANVAS_PADDING, y: CANVAS_PADDING };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ key, offsetX: event.clientX - rect.left + canvasRef.current.scrollLeft - position.x, offsetY: event.clientY - rect.top + canvasRef.current.scrollTop - position.y });
  }

  function onHeaderPointerMove(event: PointerEvent<HTMLDivElement>, key: string) {
    if (!drag || drag.key !== key || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const nextPosition = {
      x: Math.max(CANVAS_PADDING, event.clientX - rect.left + canvasRef.current.scrollLeft - drag.offsetX),
      y: Math.max(CANVAS_PADDING, event.clientY - rect.top + canvasRef.current.scrollTop - drag.offsetY),
    };
    setPositions((current) => ({ ...current, [key]: nextPosition }));
  }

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
    <div className="space-y-8">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-800"><Database size={20} /></div>
            <div>
              <h2 className="font-semibold text-slate-900">Database schema visualizer</h2>
              <p className="mt-0.5 text-sm text-slate-500">Database: <strong className="font-semibold text-slate-800">{model?.databaseName ?? "Unavailable"}</strong></p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-medium text-slate-600">
            <span className="rounded-full bg-slate-100 px-3 py-1.5">{tables.length} tables</span>
            <span className="rounded-full bg-slate-100 px-3 py-1.5">{relationships.length} relationships</span>
          </div>
        </header>

        {schemaError ? (
          <div role="alert" className="m-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">The schema could not be loaded.</p>
            <p className="mt-1">Apply <code className="rounded bg-white px-1.5 py-0.5">lib/supabase/migrations/20261212000600_global_admin_data_model.sql</code> in the Supabase SQL Editor, then reload this page.</p>
            <p className="mt-2 text-xs text-amber-800">Details: {schemaError}</p>
          </div>
        ) : tables.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">No user tables were found in this database.</p>
        ) : (
          <div ref={canvasRef} className="max-h-[760px] overflow-auto bg-[#f3f7f8]">
            <div className="relative" style={{ width, height }}>
              <svg className="pointer-events-none absolute inset-0 z-0" width={width} height={height} aria-label="Foreign key relationships">
                <defs>
                  <marker id="data-model-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="strokeWidth">
                    <path d="M0,0 L8,4 L0,8 z" fill="#0f766e" />
                  </marker>
                </defs>
                {relationships.map((relationship, index) => {
                  const sourceKey = tableKey(relationship.sourceSchema, relationship.sourceTable);
                  const targetKey = tableKey(relationship.targetSchema, relationship.targetTable);
                  if (!tableKeys.has(sourceKey) || !tableKeys.has(targetKey)) return null;
                  const source = positions[sourceKey] ?? { x: CANVAS_PADDING, y: CANVAS_PADDING };
                  const target = positions[targetKey] ?? { x: CANVAS_PADDING, y: CANVAS_PADDING };
                  const sourceTable = tables.find((table) => tableKey(table.schema, table.name) === sourceKey);
                  const targetTable = tables.find((table) => tableKey(table.schema, table.name) === targetKey);
                  const sourceY = source.y + CARD_HEADER_HEIGHT + Math.max(0, relationship.sourceColumns.length - 1) * COLUMN_HEIGHT + COLUMN_HEIGHT / 2;
                  const targetColumnIndex = Math.max(0, targetTable?.columns.findIndex((column) => column.name === relationship.targetColumns[0]) ?? 0);
                  const targetY = target.y + CARD_HEADER_HEIGHT + Math.max(0, targetColumnIndex) * COLUMN_HEIGHT + COLUMN_HEIGHT / 2;
                  const x1 = source.x + CARD_WIDTH;
                  const x2 = target.x;
                  const bend = Math.max(48, Math.abs(x2 - x1) * 0.45);
                  const path = `M ${x1} ${sourceY} C ${x1 + bend} ${sourceY}, ${x2 - bend} ${targetY}, ${x2} ${targetY}`;
                  return <path key={`${relationship.name}-${index}`} d={path} fill="none" stroke="#0f766e" strokeWidth="2" strokeOpacity="0.7" markerEnd="url(#data-model-arrow)"><title>{`${relationship.sourceSchema}.${relationship.sourceTable}(${relationship.sourceColumns.join(", ")}) → ${relationship.targetSchema}.${relationship.targetTable}(${relationship.targetColumns.join(", ")})`}</title></path>;
                })}
              </svg>

              {tables.map((table) => {
                const key = tableKey(table.schema, table.name);
                const position = positions[key] ?? { x: CANVAS_PADDING, y: CANVAS_PADDING };
                const foreignKeys = new Set(relationships.filter((relationship) => relationship.sourceSchema === table.schema && relationship.sourceTable === table.name).flatMap((relationship) => relationship.sourceColumns));
                return (
                  <article key={key} className="absolute z-10 w-[320px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-md" style={{ left: position.x, top: position.y }}>
                    <div
                      onPointerDown={(event) => onHeaderPointerDown(event, key)}
                      onPointerMove={(event) => onHeaderPointerMove(event, key)}
                      onPointerUp={() => setDrag(null)}
                      onPointerCancel={() => setDrag(null)}
                      className="flex touch-none cursor-grab items-center justify-between gap-3 border-b border-slate-100 bg-[#10283A] px-3.5 py-3 text-white active:cursor-grabbing"
                      title="Drag to move this table"
                    >
                      <span className="flex min-w-0 items-center gap-2"><Table2 size={16} className="shrink-0 text-teal-300" /><span className="truncate text-sm font-semibold">{table.name}</span></span>
                      <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-200">{table.schema}</span>
                    </div>
                    <div className="divide-y divide-slate-100 px-3.5">
                      {table.columns.map((column) => (
                        <div key={column.name} className="flex min-h-[34px] items-center justify-between gap-2 py-1.5 text-xs">
                          <span className="flex min-w-0 items-center gap-1.5 truncate font-medium text-slate-800">
                            {column.primaryKey && <KeyRound size={12} className="shrink-0 text-amber-600" />}
                            {column.name}
                            {foreignKeys.has(column.name) && <span className="shrink-0 rounded bg-teal-50 px-1 py-0.5 text-[9px] font-semibold text-teal-800">FK</span>}
                          </span>
                          <span className="shrink-0 max-w-[145px] truncate text-right font-mono text-[10px] text-slate-500" title={`${column.type}${column.nullable ? " · nullable" : " · not null"}${column.defaultValue ? ` · default ${column.defaultValue}` : ""}`}>
                            {column.type}{column.nullable ? "?" : ""}
                          </span>
                        </div>
                      ))}
                      {table.columns.length === 0 && <p className="py-3 text-xs text-slate-400">No columns</p>}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
        {!schemaError && tables.length > 0 && <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Drag a table by its header to rearrange the diagram. Lines represent foreign-key relationships. No table records are loaded here.</p>}
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-800"><Play size={18} /></div>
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
            className="min-h-56 w-full resize-y rounded-xl border border-slate-700 bg-[#0b1722] p-4 font-mono text-sm leading-6 text-emerald-100 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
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
    </div>
  );
}
