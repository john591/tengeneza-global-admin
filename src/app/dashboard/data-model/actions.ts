"use server";

import { recordAuditEvent } from "@/lib/audit";
import { requireSuperuser } from "@/lib/auth";

export type SqlExecutionResult =
  | { success: false; message: string }
  | {
      success: true;
      result:
        | { kind: "rows"; rows: Record<string, unknown>[]; rowCount: number; truncated: boolean; durationMs: number | null; readOnly: boolean }
        | { kind: "command"; rowsAffected: number; durationMs: number | null; readOnly: boolean };
    };

/**
 * Runs one statement through global_admin_execute_sql. Read-only is the
 * default: the database rejects any write unless the caller explicitly asks
 * for read-write mode (which the editor only does after a confirmation).
 */
export async function executeAdminSql(query: string, options: { readOnly?: boolean } = {}): Promise<SqlExecutionResult> {
  const readOnly = options.readOnly !== false;
  const sql = query?.trim();
  if (!sql) return { success: false, message: "Enter a SQL statement to run." };
  if (sql.length > 50000) return { success: false, message: "SQL statements are limited to 50,000 characters." };

  const auth = await requireSuperuser();
  if (!auth.ok) {
    return {
      success: false,
      message: auth.reason === "unauthenticated"
        ? "Your session has expired. Please sign in again."
        : "Active Global Admin access is required.",
    };
  }
  const { supabase, user } = auth;

  // Fail closed: if the attempt cannot be recorded, the statement is not run.
  const logged = await recordAuditEvent({
    actorUserId: user.id,
    action: "SQL",
    tableSchema: "public",
    tableName: "sql_editor",
    recordKey: { phase: "attempt" },
    newData: { query: sql, read_only: readOnly },
  });
  if (!logged) return { success: false, message: "The audit log is unavailable, so the statement was not run." };

  const { data, error } = await supabase.rpc("global_admin_execute_sql", { p_query: sql, p_read_only: readOnly });
  if (error) {
    await recordAuditEvent({
      actorUserId: user.id, action: "SQL", tableSchema: "public", tableName: "sql_editor",
      recordKey: { phase: "result" }, newData: { status: "error", error: error.message, query: sql.slice(0, 200) },
    });
    if (error.code === "PGRST202") {
      return { success: false, message: "The SQL editor needs migration 20261213000600_analytics_and_data_model.sql. Apply it in Supabase, then try again." };
    }
    if (error.code === "25006") {
      return { success: false, message: "This statement writes data, but the editor is in read-only mode. Switch to read-write mode to run it." };
    }
    // Database errors are shown as-is: in a SQL editor they are the useful part.
    return { success: false, message: error.message };
  }
  if (!data || typeof data !== "object" || !("kind" in data)) {
    return { success: false, message: "The SQL runner returned an invalid response." };
  }

  await recordAuditEvent({
    actorUserId: user.id, action: "SQL", tableSchema: "public", tableName: "sql_editor",
    recordKey: { phase: "result" }, newData: { status: "ok", read_only: readOnly, query: sql.slice(0, 200) },
  });

  const result = data as {
    kind: string;
    rows?: unknown;
    rowCount?: number;
    truncated?: boolean;
    rowsAffected?: number;
    durationMs?: number;
  };
  const durationMs = typeof result.durationMs === "number" ? result.durationMs : null;
  if (result.kind === "rows") {
    const rows = Array.isArray(result.rows)
      ? result.rows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object" && !Array.isArray(row))
      : [];
    return {
      success: true,
      result: {
        kind: "rows",
        rows,
        rowCount: Number(result.rowCount ?? rows.length),
        truncated: Boolean(result.truncated),
        durationMs,
        readOnly,
      },
    };
  }
  if (result.kind === "command") {
    return { success: true, result: { kind: "command", rowsAffected: Number(result.rowsAffected ?? 0), durationMs, readOnly } };
  }
  return { success: false, message: "The SQL runner returned an unknown result type." };
}
