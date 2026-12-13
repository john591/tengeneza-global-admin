import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

type AuditEvent = {
  actorUserId: string;
  action: "INSERT" | "UPDATE" | "DELETE" | "SQL";
  tableSchema: string;
  tableName: string;
  recordKey?: Record<string, unknown>;
  oldData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
};

/**
 * Explicit audit entry for operations the database triggers cannot see
 * (auth.users via the GoTrue admin API, SQL editor statements).
 * Never include secrets in oldData/newData. Returns false if the write failed.
 */
export async function recordAuditEvent(event: AuditEvent): Promise<boolean> {
  const { error } = await createAdminClient().from("global_admin_audit_logs").insert({
    actor_user_id: event.actorUserId,
    action: event.action,
    table_schema: event.tableSchema,
    table_name: event.tableName,
    record_key: event.recordKey ?? {},
    old_data: event.oldData ?? null,
    new_data: event.newData ?? null,
  });
  if (error) console.error("Failed to write audit event:", error.message);
  return !error;
}
