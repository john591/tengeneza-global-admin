import PageHeader from "@/components/page-header";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { requireSuperuser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import MonthlyReportsTable, { type OrgReportRow } from "./monthly-reports-table";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function previousMonth() {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default function MonthlyReportsPage({ searchParams }: PageProps<"/dashboard/monthly-reports">) {
  return <Content searchParams={searchParams} />;
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const auth = await requireSuperuser();
  if (!auth.ok) redirect(auth.reason === "unauthenticated" ? "/login" : "/dashboard");
  const requested = (await searchParams).month;
  const month = typeof requested === "string" && MONTH.test(requested) ? requested : previousMonth();

  const admin = createAdminClient();
  const [{ data: orgs }, reports] = await Promise.all([
    admin.from("organizations").select("id, name, slug, country_code, status").eq("status", "ACTIVE").order("name"),
    admin.from("organization_reports").select("id, organization_id, created_at, sent_at, summary").eq("kind", "MONTHLY").eq("period_start", `${month}-01`),
  ]);

  if (reports.error) {
    return (
      <main className="mx-auto w-full max-w-[1500px] space-y-8">
        <PageHeader title="Monthly reports" description="Monthly PDF and Excel reports sent to each institution." />
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <h2 className="font-bold">Monthly reports are not installed yet.</h2>
          <p className="mt-2">
            Apply <code className="rounded bg-white px-1.5 py-0.5">core-platform/supabase/organization_reports.sql</code> in Supabase. It creates the
            <code className="mx-1 rounded bg-white px-1.5 py-0.5">organization_reports</code> table and the private <code className="rounded bg-white px-1.5 py-0.5">organization-reports</code> bucket.
          </p>
          <p className="mt-2 text-xs text-amber-800">Details: {reports.error.message}</p>
        </div>
      </main>
    );
  }

  const byOrg = new Map((reports.data ?? []).map((r) => [r.organization_id, r]));
  const rows: OrgReportRow[] = (orgs ?? []).map((o) => {
    const r = byOrg.get(o.id);
    return {
      id: o.id,
      name: o.name,
      slug: o.slug,
      country: o.country_code,
      createdAt: r?.created_at ?? null,
      sentAt: r?.sent_at ?? null,
      summary: (r?.summary ?? {}) as Record<string, string>,
    };
  });

  return (
    <main className="mx-auto w-full max-w-[1500px] space-y-8">
      <PageHeader
        title="Monthly reports"
        description="Produce each institution's monthly report (PDF and Excel) and email its administrators. Sending again replaces the month's files."
      />
      <MonthlyReportsTable month={month} rows={rows} secretConfigured={(process.env.INTERNAL_API_SECRET ?? "").length >= 32} />
    </main>
  );
}
