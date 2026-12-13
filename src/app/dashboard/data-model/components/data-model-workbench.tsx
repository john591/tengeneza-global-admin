"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Database, Filter, KeyRound, LayoutGrid, Minus, Plus, Search, ShieldAlert, Table2 } from "lucide-react";

import {
  isServerOnly,
  rlsProblem,
  tableKey,
  type DatabaseModel,
  type DatabaseRelationship,
} from "../types";
import { autoLayout, cardColumns, cardHeight, CARD_WIDTH, edgePath, HEADER_HEIGHT, PADDING, ROW_HEIGHT, type Position } from "./diagram-layout";
import TableDetails from "./table-details";

type DragState = { key: string; offsetX: number; offsetY: number; startX: number; startY: number; moved: boolean };

const ZOOM_STEPS = [0.5, 0.75, 1];
const STORAGE_PREFIX = "tengeneza:data-model-layout:";

export default function DataModelWorkbench({ model, schemaError }: { model: DatabaseModel | null; schemaError: string }) {
  const tables = useMemo(() => model?.tables ?? [], [model]);
  const relationships = useMemo(() => model?.relationships ?? [], [model]);
  const schemas = useMemo(() => Array.from(new Set(tables.map((table) => table.schema))).sort(), [tables]);
  const storageKey = `${STORAGE_PREFIX}${model?.databaseName ?? "default"}`;

  const canvasRef = useRef<HTMLDivElement>(null);
  // Default to the application schema; Supabase's own schemas (auth, storage…) add noise.
  const [selectedSchemas, setSelectedSchemas] = useState<string[]>(() => (schemas.includes("public") && schemas.length > 1 ? ["public"] : []));
  const [search, setSearch] = useState("");
  const [zoom, setZoom] = useState(1);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, Position>>({});
  const [drag, setDrag] = useState<DragState | null>(null);

  // Restore the layout the admin arranged last time (browser-only, after hydration).
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) setOverrides(JSON.parse(saved) as Record<string, Position>);
    } catch {
      // Ignore unreadable or blocked storage: the automatic layout still works.
    }
  }, [storageKey]);

  function saveOverrides(next: Record<string, Position>) {
    setOverrides(next);
    try {
      if (Object.keys(next).length) window.localStorage.setItem(storageKey, JSON.stringify(next));
      else window.localStorage.removeItem(storageKey);
    } catch {
      // Storage full or blocked: the layout simply is not remembered.
    }
  }

  const visibleTables = useMemo(
    () => (selectedSchemas.length === 0 ? tables : tables.filter((table) => selectedSchemas.includes(table.schema))),
    [tables, selectedSchemas],
  );
  const visibleKeys = useMemo(() => new Set(visibleTables.map((table) => tableKey(table.schema, table.name))), [visibleTables]);
  const visibleRelationships = useMemo(() => relationships.filter((relationship) =>
    visibleKeys.has(tableKey(relationship.sourceSchema, relationship.sourceTable)) &&
    visibleKeys.has(tableKey(relationship.targetSchema, relationship.targetTable)),
  ), [relationships, visibleKeys]);

  // Columns that take part in a visible relationship, per table.
  const linkedColumns = useMemo(() => {
    const linked = new Map<string, Set<string>>();
    const add = (key: string, columns: string[]) => {
      if (!linked.has(key)) linked.set(key, new Set());
      columns.forEach((column) => linked.get(key)!.add(column));
    };
    for (const relationship of visibleRelationships) {
      add(tableKey(relationship.sourceSchema, relationship.sourceTable), relationship.sourceColumns);
      add(tableKey(relationship.targetSchema, relationship.targetTable), relationship.targetColumns);
    }
    return linked;
  }, [visibleRelationships]);

  const cards = useMemo(() => new Map(visibleTables.map((table) => {
    const key = tableKey(table.schema, table.name);
    const shown = cardColumns(table, linkedColumns.get(key) ?? new Set());
    return [key, { table, ...shown, height: cardHeight(shown.columns.length, shown.hidden) }];
  })), [visibleTables, linkedColumns]);

  const automatic = useMemo(
    () => autoLayout(visibleTables, visibleRelationships, (key) => cards.get(key)?.height ?? HEADER_HEIGHT),
    [visibleTables, visibleRelationships, cards],
  );
  const positionOf = (key: string): Position => overrides[key] ?? automatic[key] ?? { x: PADDING, y: PADDING };

  const width = Math.max(1000, ...[...cards.keys()].map((key) => positionOf(key).x + CARD_WIDTH + PADDING * 3));
  const height = Math.max(520, ...[...cards.entries()].map(([key, card]) => positionOf(key).y + card.height + PADDING));

  const needle = search.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!needle) return null;
    return new Set(visibleTables
      .filter((table) => table.name.toLowerCase().includes(needle) || table.columns.some((column) => column.name.toLowerCase().includes(needle)))
      .map((table) => tableKey(table.schema, table.name)));
  }, [needle, visibleTables]);

  const exposedTables = useMemo(() => tables.filter((table) => rlsProblem(table)), [tables]);
  const serverOnlyCount = useMemo(() => tables.filter(isServerOnly).length, [tables]);
  const selectedTable = selectedKey ? tables.find((table) => tableKey(table.schema, table.name) === selectedKey) ?? null : null;

  function toggleSchema(schema: string) {
    setSelectedSchemas((current) => {
      if (current.length === 0) return [schema];
      const next = current.includes(schema) ? current.filter((item) => item !== schema) : [...current, schema];
      return next.length === 0 || next.length === schemas.length ? [] : next;
    });
  }

  function focusTable(key: string) {
    setSelectedKey(key);
    const table = tables.find((candidate) => tableKey(candidate.schema, candidate.name) === key);
    if (table && !visibleKeys.has(key)) setSelectedSchemas((current) => (current.length ? [...current, table.schema] : current));
    const position = positionOf(key);
    canvasRef.current?.scrollTo({
      left: Math.max(0, position.x * zoom - 80),
      top: Math.max(0, position.y * zoom - 60),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }

  function canvasPoint(event: PointerEvent) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left + canvas.scrollLeft) / zoom,
      y: (event.clientY - rect.top + canvas.scrollTop) / zoom,
    };
  }

  function onHeaderPointerDown(event: PointerEvent<HTMLDivElement>, key: string) {
    if (!canvasRef.current || event.button !== 0) return;
    const point = canvasPoint(event);
    const position = positionOf(key);
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ key, offsetX: point.x - position.x, offsetY: point.y - position.y, startX: event.clientX, startY: event.clientY, moved: false });
  }

  function onHeaderPointerMove(event: PointerEvent<HTMLDivElement>, key: string) {
    if (!drag || drag.key !== key || !canvasRef.current) return;
    const moved = drag.moved || Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4;
    if (!moved) return;
    if (!drag.moved) setDrag({ ...drag, moved: true });
    const point = canvasPoint(event);
    setOverrides((current) => ({
      ...current,
      [key]: { x: Math.max(PADDING, Math.round(point.x - drag.offsetX)), y: Math.max(PADDING, Math.round(point.y - drag.offsetY)) },
    }));
  }

  function onHeaderPointerUp(key: string) {
    if (!drag) return;
    if (drag.moved) saveOverrides({ ...overrides });
    else setSelectedKey((current) => (current === key ? null : key));
    setDrag(null);
  }

  function onHeaderKeyDown(event: KeyboardEvent<HTMLDivElement>, key: string) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setSelectedKey((current) => (current === key ? null : key));
      return;
    }
    const step = event.shiftKey ? 80 : 20;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (!delta) return;
    event.preventDefault();
    const position = positionOf(key);
    saveOverrides({ ...overrides, [key]: { x: Math.max(PADDING, position.x + delta[0]), y: Math.max(PADDING, position.y + delta[1]) } });
  }

  function anchorY(key: string, column: string) {
    const card = cards.get(key);
    const index = card?.columns.findIndex((candidate) => candidate.name === column) ?? -1;
    const position = positionOf(key);
    return index < 0 ? position.y + HEADER_HEIGHT / 2 : position.y + HEADER_HEIGHT + index * ROW_HEIGHT + ROW_HEIGHT / 2;
  }

  const isRelated = (relationship: DatabaseRelationship) => !selectedKey ||
    tableKey(relationship.sourceSchema, relationship.sourceTable) === selectedKey ||
    tableKey(relationship.targetSchema, relationship.targetTable) === selectedKey;

  if (schemaError) {
    return (
      <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <p className="font-semibold">The schema could not be loaded.</p>
        <p className="mt-1">{schemaError}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {exposedTables.length > 0 && (
        <section role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <p className="flex items-center gap-2 font-semibold"><ShieldAlert size={17} aria-hidden /> {exposedTables.length} API-exposed table{exposedTables.length === 1 ? "" : "s"} with row-level security turned off</p>
          <p className="mt-1">Tables in the <code>public</code> schema are reachable through the Supabase Data API. With RLS off, anyone holding the public anon key can read and change their rows, subject only to table grants. Enable RLS and add the policies the client apps need.</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {exposedTables.map((table) => {
              const key = tableKey(table.schema, table.name);
              return (
                <li key={key}>
                  <button type="button" onClick={() => focusTable(key)} className="cursor-pointer rounded-full border border-red-300 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-red-800 hover:bg-red-100">
                    {table.name} · RLS off
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-800"><Database size={20} aria-hidden /></div>
            <div>
              <h2 className="font-semibold text-slate-900">Database schema visualizer</h2>
              <p className="mt-0.5 text-sm text-slate-500">Database: <strong className="font-semibold text-slate-800">{model?.databaseName ?? "Unavailable"}</strong></p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-medium text-slate-600">
            <span className="rounded-full bg-slate-100 px-3 py-1.5">{tables.length} tables</span>
            <span className="rounded-full bg-slate-100 px-3 py-1.5">{relationships.length} relationships</span>
            {serverOnlyCount > 0 && <span className="rounded-full bg-slate-100 px-3 py-1.5" title="RLS on with no policy: denied to API clients, reachable only from the server">{serverOnlyCount} server-only</span>}
          </div>
        </header>

        {tables.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">No tables were found in this database.</p>
        ) : (
          <>
            <div className="space-y-3 border-b border-slate-100 px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-1 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500"><Filter size={14} aria-hidden />Schemas</span>
                <button type="button" onClick={() => setSelectedSchemas([])} aria-pressed={selectedSchemas.length === 0}
                  className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold transition ${selectedSchemas.length === 0 ? "border-teal-700 bg-teal-700 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-teal-400 hover:text-teal-800"}`}>All ({tables.length})</button>
                {schemas.map((schema) => {
                  const count = tables.filter((table) => table.schema === schema).length;
                  const active = selectedSchemas.length === 0 || selectedSchemas.includes(schema);
                  return (
                    <button key={schema} type="button" onClick={() => toggleSchema(schema)} aria-pressed={active}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold transition ${active ? "border-teal-200 bg-teal-50 text-teal-900" : "border-slate-200 bg-white text-slate-400 hover:border-teal-300 hover:text-teal-800"}`}>{schema} ({count})</button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="relative min-w-60 flex-1">
                  <span className="sr-only">Find a table or column</span>
                  <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a table or column…"
                    onKeyDown={(event) => {
                      const first = matches && [...matches][0];
                      if (event.key === "Enter" && first) focusTable(first);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" />
                </label>
                {matches && <span className="text-xs text-slate-500" aria-live="polite">{matches.size} matching table{matches.size === 1 ? "" : "s"}{matches.size ? " · Enter to jump" : ""}</span>}
                <div className="ml-auto flex items-center gap-1" role="group" aria-label="Zoom">
                  <button type="button" onClick={() => setZoom(ZOOM_STEPS[Math.max(0, ZOOM_STEPS.indexOf(zoom) - 1)])} disabled={zoom === ZOOM_STEPS[0]} aria-label="Zoom out" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><Minus size={15} /></button>
                  <span className="w-12 text-center text-xs tabular-nums text-slate-600">{Math.round(zoom * 100)}%</span>
                  <button type="button" onClick={() => setZoom(ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, ZOOM_STEPS.indexOf(zoom) + 1)])} disabled={zoom === ZOOM_STEPS[ZOOM_STEPS.length - 1]} aria-label="Zoom in" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><Plus size={15} /></button>
                  <button type="button" onClick={() => saveOverrides({})} disabled={Object.keys(overrides).length === 0} className="ml-2 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><LayoutGrid size={14} aria-hidden /> Auto layout</button>
                </div>
              </div>
              <p className="text-xs text-slate-500">Showing {visibleTables.length} of {tables.length} tables and {visibleRelationships.length} relationships.</p>
            </div>

            <div className={selectedTable ? "grid lg:grid-cols-[minmax(0,1fr)_380px]" : ""}>
              <div ref={canvasRef} className="max-h-[760px] overflow-auto bg-[#f3f7f8]">
                <div style={{ width: width * zoom, height: height * zoom }}>
                  <div className="relative origin-top-left" style={{ width, height, transform: `scale(${zoom})` }}>
                    <svg className="pointer-events-none absolute inset-0 z-0" width={width} height={height} aria-hidden="true">
                      <defs>
                        <marker id="data-model-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="strokeWidth">
                          <path d="M0,0 L8,4 L0,8 z" fill="#0f766e" />
                        </marker>
                      </defs>
                      {visibleRelationships.map((relationship) => {
                        const sourceKey = tableKey(relationship.sourceSchema, relationship.sourceTable);
                        const targetKey = tableKey(relationship.targetSchema, relationship.targetTable);
                        const related = isRelated(relationship);
                        const path = edgePath(
                          positionOf(sourceKey), anchorY(sourceKey, relationship.sourceColumns[0]),
                          positionOf(targetKey), anchorY(targetKey, relationship.targetColumns[0]),
                        );
                        return <path key={`${sourceKey}:${relationship.name}`} d={path} fill="none" stroke="#0f766e" strokeWidth={related && selectedKey ? 2.5 : 2} strokeOpacity={related ? 0.75 : 0.12} markerEnd="url(#data-model-arrow)" />;
                      })}
                    </svg>

                    {[...cards.entries()].map(([key, card]) => {
                      const { table } = card;
                      const position = positionOf(key);
                      const linked = linkedColumns.get(key) ?? new Set<string>();
                      const dimmed = (matches && !matches.has(key)) || (selectedKey && selectedKey !== key && !visibleRelationships.some((relationship) => isRelated(relationship) && (tableKey(relationship.sourceSchema, relationship.sourceTable) === key || tableKey(relationship.targetSchema, relationship.targetTable) === key)));
                      const problem = rlsProblem(table);
                      const selected = selectedKey === key;
                      return (
                        <article key={key} aria-label={`Table ${key}`} className={`absolute z-10 overflow-hidden rounded-xl border bg-white shadow-md transition-opacity ${selected ? "border-teal-600 ring-2 ring-teal-500" : "border-slate-200"} ${dimmed ? "opacity-30" : ""}`} style={{ left: position.x, top: position.y, width: CARD_WIDTH }}>
                          <div
                            role="button"
                            tabIndex={0}
                            aria-pressed={selected}
                            aria-label={`${key}. Press Enter for details, arrow keys to move.`}
                            onPointerDown={(event) => onHeaderPointerDown(event, key)}
                            onPointerMove={(event) => onHeaderPointerMove(event, key)}
                            onPointerUp={() => onHeaderPointerUp(key)}
                            onPointerCancel={() => setDrag(null)}
                            onKeyDown={(event) => onHeaderKeyDown(event, key)}
                            className="flex touch-none cursor-grab select-none items-center justify-between gap-3 bg-[#10283A] px-3.5 text-white outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-300 active:cursor-grabbing"
                            style={{ height: HEADER_HEIGHT }}
                            title="Click for details · drag to move"
                          >
                            <span className="flex min-w-0 items-center gap-2"><Table2 size={15} aria-hidden className="shrink-0 text-teal-300" /><span className="truncate text-sm font-semibold">{table.name}</span></span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              {problem && <span title="Row-level security is off: exposed through the Data API" className="rounded bg-red-500/90 px-1.5 py-0.5 text-[10px] font-semibold">RLS off</span>}
                              {isServerOnly(table) && <span title="RLS on with no policy: API clients are denied, only the server can access it" className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-slate-100">server-only</span>}
                              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-200">{table.schema}</span>
                            </span>
                          </div>
                          <div className="px-3.5">
                            {card.columns.map((column) => (
                              <div key={column.name} className="flex items-center justify-between gap-2 border-t border-slate-100 text-xs first:border-t-0" style={{ height: ROW_HEIGHT }}>
                                <span className={`flex min-w-0 items-center gap-1.5 truncate ${search && column.name.toLowerCase().includes(needle) ? "font-bold text-teal-800" : "font-medium text-slate-800"}`}>
                                  {column.primaryKey && <KeyRound size={12} aria-label="Primary key" className="shrink-0 text-amber-600" />}
                                  <span className="truncate">{column.name}</span>
                                  {linked.has(column.name) && !column.primaryKey && <span className="shrink-0 rounded bg-teal-50 px-1 py-0.5 text-[9px] font-semibold text-teal-800">FK</span>}
                                </span>
                                <span className="max-w-[130px] shrink-0 truncate text-right font-mono text-[10px] text-slate-500" title={`${column.type}${column.nullable ? " · nullable" : " · not null"}${column.defaultValue ? ` · default ${column.defaultValue}` : ""}`}>
                                  {column.type}{column.nullable ? "?" : ""}
                                </span>
                              </div>
                            ))}
                            {card.hidden > 0 && <p className="flex items-center border-t border-slate-100 text-xs text-slate-400" style={{ height: ROW_HEIGHT }}>+{card.hidden} more column{card.hidden === 1 ? "" : "s"}</p>}
                            {table.columns.length === 0 && <p className="flex items-center text-xs text-slate-400" style={{ height: ROW_HEIGHT }}>No columns</p>}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              </div>

              {selectedTable && (
                <TableDetails
                  table={selectedTable}
                  relationships={relationships}
                  onClose={() => setSelectedKey(null)}
                  onSelect={focusTable}
                />
              )}
            </div>
            <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
              Click a table for details; drag its header (or focus it and use the arrow keys) to move it. Your layout is saved in this browser. No table records are loaded here — use the <Link href="/dashboard/data-model/sql-editor" className="font-semibold text-teal-800 hover:underline">SQL editor</Link> to query data.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
