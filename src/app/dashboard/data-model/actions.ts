"use server";

import { createClient } from "@/lib/supabase/server";

export type SqlExecutionResult =
  | { success: false; message: string }
  | {
      success: true;
      result:
        | { kind: "rows"; rows: Record<string, unknown>[]; rowCount: number; truncated: boolean }
        | { kind: "command"; rowsAffected: number };
    };

export async function executeAdminSql(query: string): Promise<SqlExecutionResult> {
  const sql = query?.trim();
  if (!sql) return { success: false, message: "Enter a SQL statement to run." };
  if (sql.length > 50000) return { success: false, message: "SQL statements are limited to 50,000 characters." };

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { success: false, message: "Your session has expired. Please sign in again." };

  const { data: isSuperuser, error: roleError } = await supabase.rpc("is_active_superuser");
  if (roleError || isSuperuser !== true) return { success: false, message: "Active Global Admin access is required." };

  const { data, error } = await supabase.rpc("global_admin_execute_sql", { p_query: sql });
  if (error) return { success: false, message: error.message };
  if (!data || typeof data !== "object" || !("kind" in data)) {
    return { success: false, message: "The SQL runner returned an invalid response." };
  }

  const result = data as {
    kind: string;
    rows?: unknown;
    rowCount?: number;
    truncated?: boolean;
    rowsAffected?: number;
  };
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
      },
    };
  }
  if (result.kind === "command") {
    return { success: true, result: { kind: "command", rowsAffected: Number(result.rowsAffected ?? 0) } };
  }
  return { success: false, message: "The SQL runner returned an unknown result type." };
}
