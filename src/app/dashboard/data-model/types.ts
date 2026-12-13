export type DatabaseColumn = {
  name: string;
  type: string;
  nullable: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
  unique?: boolean;
  comment?: string | null;
};

export type DatabaseIndex = { name: string; unique: boolean; primary: boolean; definition: string };

export type DatabaseTable = {
  schema: string;
  name: string;
  columns: DatabaseColumn[];
  // Present once migration 20261213000600 is applied.
  comment?: string | null;
  rlsEnabled?: boolean;
  rlsForced?: boolean;
  policyCount?: number;
  estimatedRows?: number;
  sizeBytes?: number;
  indexes?: DatabaseIndex[];
};

export type DatabaseRelationship = {
  name: string;
  sourceSchema: string;
  sourceTable: string;
  sourceColumns: string[];
  targetSchema: string;
  targetTable: string;
  targetColumns: string[];
  onDelete?: string;
};

export type DatabaseModel = {
  databaseName: string;
  generatedAt?: string;
  tables: DatabaseTable[];
  relationships: DatabaseRelationship[];
};

/** Schemas exposed through the Supabase Data API, where missing RLS is a data leak. */
export const API_SCHEMAS = new Set(["public"]);

export function tableKey(schema: string, table: string) {
  return `${schema}.${table}`;
}

/** The only real exposure: a table reachable through the Data API with RLS turned off. */
export function rlsProblem(table: DatabaseTable): "disabled" | null {
  if (!API_SCHEMAS.has(table.schema) || table.rlsEnabled === undefined) return null;
  return table.rlsEnabled ? null : "disabled";
}

/**
 * RLS on with no policy means deny-all for API clients (anon and signed-in
 * users): only the service role and security-definer functions can reach the
 * rows. That is secure, and intended for server-only tables.
 */
export function isServerOnly(table: DatabaseTable) {
  return API_SCHEMAS.has(table.schema) && table.rlsEnabled === true && table.policyCount === 0;
}

export function formatBytes(bytes: number | undefined) {
  if (bytes === undefined) return "—";
  const units = ["B", "kB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value < 10 && unit > 0 ? 1 : 0)} ${units[unit]}`;
}

export function quoteIdent(name: string) {
  return /^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replaceAll('"', '""')}"`;
}
