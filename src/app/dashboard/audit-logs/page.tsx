import PageHeader from "@/components/page-header";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { requireSuperuser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import AuditLogTable, { type AuditLogEntry } from "./audit-log-table";

export default function AuditLogsPage() {
  return <AuditLogsContent />;
}

async function AuditLogsContent() {
  await connection();
  const auth = await requireSuperuser();
  if (!auth.ok) redirect(auth.reason === "unauthenticated" ? "/login" : "/dashboard");
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("global_admin_audit_logs")
    .select("id, occurred_at, actor_user_id, action, table_schema, table_name, record_key, old_data, new_data")
    .order("occurred_at", { ascending: false })
    .limit(250);

  return (
    <main className="mx-auto w-full max-w-[1500px] space-y-8">
      <PageHeader title="Audit log" description="The 250 most recent privileged changes: institutions, memberships, roles, invitations, accounts, countries and SQL editor statements." />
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
