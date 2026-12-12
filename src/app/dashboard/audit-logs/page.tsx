import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import AuditLogTable, { type AuditLogEntry } from "./audit-log-table";

export default function AuditLogsPage() {
  return <AuditLogsContent />;
}

async function AuditLogsContent() {
  await connection();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("global_admin_audit_logs")
    .select("id, occurred_at, actor_user_id, action, table_schema, table_name, record_key, old_data, new_data")
    .order("occurred_at", { ascending: false })
    .limit(250);

  return (
    <main className="mx-auto w-full max-w-[1500px] space-y-8">
      <header>
        <p className="text-sm font-medium text-teal-700">TENGENEZA GLOBAL ADMIN</p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Audit logs</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-500">Review recent changes to organizations, memberships, roles, invitations, countries and geographic assignments.</p>
      </header>
      {error ? (
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <h2 className="font-bold">Audit logging is not installed yet.</h2>
          <p className="mt-2">Apply <code className="rounded bg-white px-1.5 py-0.5">lib/supabase/migrations/20261212000800_global_admin_audit_logs.sql</code> in Supabase. It creates the audit table and records inserts, updates and deletes for the supported platform tables.</p>
          <p className="mt-2 text-xs text-amber-800">Details: {error.message}</p>
        </div>
      ) : (
        <AuditLogTable entries={(data ?? []) as AuditLogEntry[]} />
      )}
    </main>
  );
}
