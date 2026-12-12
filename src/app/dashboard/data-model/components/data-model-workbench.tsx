"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Database, Filter, KeyRound, Table2 } from "lucide-react";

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

export default function DataModelWorkbench({ model, schemaError }: { model: DatabaseModel | null; schemaError: string }) {
  const tables = model?.tables ?? [];
  const relationships = model?.relationships ?? [];
  const canvasRef = useRef<HTMLDivElement>(null);
  const [positions, setPositions] = useState<Record<string, Position>>(() => initialPositions(tables));
  const [drag, setDrag] = useState<DragState | null>(null);
  const [selectedSchemas, setSelectedSchemas] = useState<string[]>([]);

  useEffect(() => {
    setPositions((current) => ({ ...initialPositions(tables), ...current }));
  }, [tables]);

  const schemas = useMemo(() => Array.from(new Set(tables.map((table) => table.schema))).sort(), [tables]);
  const visibleTables = useMemo(
    () => selectedSchemas.length === 0 ? tables : tables.filter((table) => selectedSchemas.includes(table.schema)),
    [tables, selectedSchemas],
  );
  const visibleRelationships = useMemo(() => {
    const visibleKeys = new Set(visibleTables.map((table) => tableKey(table.schema, table.name)));
    return relationships.filter((relationship) =>
      visibleKeys.has(tableKey(relationship.sourceSchema, relationship.sourceTable)) &&
      visibleKeys.has(tableKey(relationship.targetSchema, relationship.targetTable)),
    );
  }, [relationships, visibleTables]);
  const width = Math.max(1100, ...visibleTables.map((table) => (positions[tableKey(table.schema, table.name)]?.x ?? CANVAS_PADDING) + CARD_WIDTH + CANVAS_PADDING));
  const height = Math.max(520, ...visibleTables.map((table) =>
    (positions[tableKey(table.schema, table.name)]?.y ?? CANVAS_PADDING) + CARD_HEADER_HEIGHT + Math.max(table.columns.length, 1) * COLUMN_HEIGHT + CANVAS_PADDING,
  ));
  const tableKeys = useMemo(() => new Set(visibleTables.map((table) => tableKey(table.schema, table.name))), [visibleTables]);

  function toggleSchema(schema: string) {
    setSelectedSchemas((current) => {
      if (current.length === 0) return [schema];
      const next = current.includes(schema)
        ? current.filter((item) => item !== schema)
        : [...current, schema];
      return next.length === 0 || next.length === schemas.length ? [] : next;
    });
  }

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

        {!schemaError && tables.length > 0 && (
          <div className="space-y-3 border-b border-slate-100 px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-1 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500"><Filter size={14} />Filter table categories</span>
              <button
                type="button"
                onClick={() => setSelectedSchemas([])}
                aria-pressed={selectedSchemas.length === 0}
                className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold transition ${selectedSchemas.length === 0 ? "border-teal-700 bg-teal-700 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-teal-400 hover:text-teal-800"}`}
              >All ({tables.length})</button>
              {schemas.map((schema) => {
                const count = tables.filter((table) => table.schema === schema).length;
                const active = selectedSchemas.length === 0 || selectedSchemas.includes(schema);
                return (
                  <button
                    key={schema}
                    type="button"
                    onClick={() => toggleSchema(schema)}
                    aria-pressed={active}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold transition ${active ? "border-teal-200 bg-teal-50 text-teal-900" : "border-slate-200 bg-white text-slate-400 hover:border-teal-300 hover:text-teal-800"}`}
                  >{schema} ({count})</button>
                );
              })}
            </div>
            <p className="text-xs text-slate-500">Showing {visibleTables.length} of {tables.length} tables and {visibleRelationships.length} relationships. Select one or more schemas to filter.</p>
          </div>
        )}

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
                {visibleRelationships.map((relationship, index) => {
                  const sourceKey = tableKey(relationship.sourceSchema, relationship.sourceTable);
                  const targetKey = tableKey(relationship.targetSchema, relationship.targetTable);
                  if (!tableKeys.has(sourceKey) || !tableKeys.has(targetKey)) return null;
                  const source = positions[sourceKey] ?? { x: CANVAS_PADDING, y: CANVAS_PADDING };
                  const target = positions[targetKey] ?? { x: CANVAS_PADDING, y: CANVAS_PADDING };
                  const sourceTable = visibleTables.find((table) => tableKey(table.schema, table.name) === sourceKey);
                  const targetTable = visibleTables.find((table) => tableKey(table.schema, table.name) === targetKey);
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

              {visibleTables.map((table) => {
                const key = tableKey(table.schema, table.name);
                const position = positions[key] ?? { x: CANVAS_PADDING, y: CANVAS_PADDING };
                const foreignKeys = new Set(visibleRelationships.filter((relationship) => relationship.sourceSchema === table.schema && relationship.sourceTable === table.name).flatMap((relationship) => relationship.sourceColumns));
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

    </div>
  );
}
