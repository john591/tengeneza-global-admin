import { tableKey, type DatabaseRelationship, type DatabaseTable } from "../types";

export type Position = { x: number; y: number };

export const CARD_WIDTH = 300;
export const ROW_HEIGHT = 30;
export const HEADER_HEIGHT = 44;
export const MAX_CARD_ROWS = 14;
export const PADDING = 32;
const COLUMN_GAP = 120;
const ROW_GAP = 28;
const MAX_PER_COLUMN = 6;

/**
 * Columns shown on a card. Long tables are trimmed to MAX_CARD_ROWS, always
 * keeping key and relationship columns so every edge has an anchor.
 */
export function cardColumns(table: DatabaseTable, linkedColumns: Set<string>) {
  if (table.columns.length <= MAX_CARD_ROWS) return { columns: table.columns, hidden: 0 };
  const important = table.columns.filter((column) => column.primaryKey || linkedColumns.has(column.name));
  const budget = Math.max(0, MAX_CARD_ROWS - 1 - important.length);
  let others = 0;
  const columns = table.columns.filter((column) => {
    if (column.primaryKey || linkedColumns.has(column.name)) return true;
    others += 1;
    return others <= budget;
  });
  return { columns, hidden: table.columns.length - columns.length };
}

export function cardHeight(rows: number, hidden: number) {
  return HEADER_HEIGHT + Math.max(rows + (hidden ? 1 : 0), 1) * ROW_HEIGHT;
}

/**
 * Layered layout: a table referenced by others sits to the left of the
 * tables that reference it, so most edges read left-to-right and fewer cross.
 * Each layer wraps after MAX_PER_COLUMN cards.
 */
export function autoLayout(tables: DatabaseTable[], relationships: DatabaseRelationship[], heightOf: (key: string) => number) {
  const keys = new Set(tables.map((table) => tableKey(table.schema, table.name)));
  const targets = new Map<string, Set<string>>();
  for (const relationship of relationships) {
    const source = tableKey(relationship.sourceSchema, relationship.sourceTable);
    const target = tableKey(relationship.targetSchema, relationship.targetTable);
    if (source === target || !keys.has(source) || !keys.has(target)) continue;
    if (!targets.has(source)) targets.set(source, new Set());
    targets.get(source)!.add(target);
  }

  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const depthOf = (key: string): number => {
    const known = depth.get(key);
    if (known !== undefined) return known;
    if (visiting.has(key)) return 0; // cycle: break it here
    visiting.add(key);
    let value = 0;
    for (const target of targets.get(key) ?? []) value = Math.max(value, depthOf(target) + 1);
    visiting.delete(key);
    depth.set(key, value);
    return value;
  };

  const layers = new Map<number, string[]>();
  for (const table of tables) {
    const key = tableKey(table.schema, table.name);
    const layer = depthOf(key);
    if (!layers.has(layer)) layers.set(layer, []);
    layers.get(layer)!.push(key);
  }

  const positions: Record<string, Position> = {};
  let x = PADDING;
  for (const layer of [...layers.keys()].sort((a, b) => a - b)) {
    const members = layers.get(layer)!.sort();
    for (let start = 0; start < members.length; start += MAX_PER_COLUMN) {
      let y = PADDING;
      for (const key of members.slice(start, start + MAX_PER_COLUMN)) {
        positions[key] = { x, y };
        y += heightOf(key) + ROW_GAP;
      }
      x += CARD_WIDTH + COLUMN_GAP;
    }
  }
  return positions;
}

/** Cubic edge between the nearest sides of two cards. */
export function edgePath(source: Position, sourceY: number, target: Position, targetY: number) {
  const sourceRight = source.x + CARD_WIDTH;
  const targetRight = target.x + CARD_WIDTH;
  let x1: number;
  let x2: number;
  let direction1: number;
  let direction2: number;
  if (sourceRight + 40 <= target.x) {
    [x1, x2, direction1, direction2] = [sourceRight, target.x, 1, -1];
  } else if (targetRight + 40 <= source.x) {
    [x1, x2, direction1, direction2] = [source.x, targetRight, -1, 1];
  } else {
    // Overlapping horizontally: loop out on the right of both cards.
    [x1, x2, direction1, direction2] = [sourceRight, targetRight, 1, 1];
  }
  const bend = Math.max(50, Math.abs(x2 - x1) * 0.4);
  return `M ${x1} ${sourceY} C ${x1 + direction1 * bend} ${sourceY}, ${x2 + direction2 * bend} ${targetY}, ${x2} ${targetY}`;
}
