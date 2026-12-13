import PageHeader from "@/components/page-header";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Activity, ArrowUpRight, Building2, Globe2, ShieldCheck, Users } from "lucide-react";

import { requireSuperuser } from "@/lib/auth";
import MonthlyBarChart from "./components/monthly-bar-chart";
import { Delta, DistributionList, Metric, Panel, formatLabel } from "./components/analytics-parts";
import { RANGES, countRows, sumCounts, type AnalyticsSnapshot, type Range } from "./types";

function rangeOf(value: string | string[] | undefined): Range {
  const parsed = Number(Array.isArray(value) ? value[0] : value);
  return (RANGES as readonly number[]).includes(parsed) ? (parsed as Range) : 12;
}

function percent(part: number, whole: number) {
  return whole ? Math.round((part / whole) * 100) : 0;
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const auth = await requireSuperuser();
  if (!auth.ok) redirect(auth.reason === "unauthenticated" ? "/login" : "/dashboard");

  const range = rangeOf((await searchParams).range);
  const { data, error } = await auth.supabase.rpc("global_admin_analytics", { p_months: range });
  const snapshot = (error ? null : data) as AnalyticsSnapshot | null;

  return (
    <main className="mx-auto w-full max-w-[1500px] space-y-8">
      <PageHeader title="Analytics" description={<>Platform activity aggregated in the database.{snapshot && <> Updated {new Date(snapshot.generatedAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}.</>}</>} actions={
        <nav aria-label="Time range" className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
          {RANGES.map((value) => (
            <Link key={value} href={value === 12 ? "/dashboard/analytics" : `/dashboard/analytics?range=${value}`} aria-current={value === range ? "page" : undefined}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold ${value === range ? "bg-teal-700 text-white" : "text-slate-600 hover:bg-slate-50"}`}>
              {value} months
            </Link>
          ))}
        </nav>
      } />

      {!snapshot ? (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          <p className="font-semibold">Analytics could not be loaded.</p>
          <p className="mt-1">
            {error?.code === "PGRST202"
              ? <>Apply the migration <code className="rounded bg-white px-1.5 py-0.5">20261213000600_analytics_and_data_model.sql</code> in Supabase, then reload this page.</>
              : "The database did not return analytics. Reload the page, and check the Supabase logs if the problem persists."}
          </p>
        </div>
      ) : (
        <AnalyticsContent snapshot={snapshot} />
      )}
    </main>
  );
}

function AnalyticsContent({ snapshot }: { snapshot: AnalyticsSnapshot }) {
  const { users, organizations } = snapshot;
  const organizationStatus = countRows(organizations.byStatus);
  const membershipRows = countRows(snapshot.memberships);
  const invitationRows = countRows(snapshot.invitations);
  const invitationTotal = sumCounts(snapshot.invitations);
  const accepted = Number(snapshot.invitations.ACCEPTED ?? 0);
  const failed = Number(snapshot.invitations.FAILED ?? 0);
  const activeInstitutions = Number(organizations.byStatus.ACTIVE ?? 0);

  return (
    <>
      <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Institutions" value={organizations.total} note={`${activeInstitutions.toLocaleString()} active · ${organizations.newLast30Days} new in the last 30 days`} icon={Building2}>
          <Delta current={organizations.newLast30Days} previous={organizations.newPrevious30Days} />
        </Metric>
        <Metric label="User accounts" value={users.total} note={`${users.newLast30Days} new in the last 30 days`} icon={Users}>
          <Delta current={users.newLast30Days} previous={users.newPrevious30Days} />
        </Metric>
        <Metric label="Active users" value={users.activeLast30Days} note={`${percent(users.activeLast30Days, users.total)}% of accounts signed in during the last 30 days`} icon={Activity} />
        <Metric label="Countries" value={snapshot.countries.configured} note={`${snapshot.countries.withInstitutions} with at least one institution`} icon={Globe2} />
      </section>

      <section aria-label="Trends" className="grid gap-6 xl:grid-cols-3">
        <MonthlyBarChart title="Institution registrations" description="Institutions created per month." unit="institutions" points={snapshot.series.map((point) => ({ month: point.month, value: point.organizations }))} />
        <MonthlyBarChart title="New user accounts" description="Accounts created per month." unit="accounts" points={snapshot.series.map((point) => ({ month: point.month, value: point.users }))} />
        <MonthlyBarChart title="Invitations sent" description="Organization invitations created per month." unit="invitations" points={snapshot.series.map((point) => ({ month: point.month, value: point.invitations }))} />
      </section>

      <section className="grid gap-6 xl:grid-cols-2">
        <Panel title="Account health" description="Where user accounts stand today.">
          <dl className="mt-5 grid gap-3 sm:grid-cols-2">
            <HealthItem label="Email confirmed" value={users.confirmed} total={users.total} />
            <HealthItem label="Never signed in" value={users.neverSignedIn} total={users.total} hint="Created but never used" />
            <HealthItem label="Disabled" value={users.disabled} total={users.total} hint="Sign-in blocked" />
            <HealthItem label="Active Global Admins" value={snapshot.globalAdmins} hint={snapshot.globalAdmins < 2 ? "Add a second admin to avoid lock-out" : undefined} icon />
          </dl>
          <Link href="/dashboard/users" className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-teal-800 hover:text-teal-950">Manage users <ArrowUpRight size={15} /></Link>
        </Panel>

        <Panel title="Institutions by status" description="Lifecycle of registered institutions.">
          <DistributionList rows={organizationStatus} total={organizations.total} empty="No institutions recorded yet." />
          <Link href="/dashboard/institutions" className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-teal-800 hover:text-teal-950">Manage institutions <ArrowUpRight size={15} /></Link>
        </Panel>

        <Panel title="Invitations" description={invitationTotal ? `${percent(accepted, invitationTotal)}% accepted · ${percent(failed, invitationTotal)}% failed to send` : "Invitation outcomes."}>
          <DistributionList rows={invitationRows} total={invitationTotal} empty="No invitations sent yet." />
        </Panel>

        <Panel title="Organization memberships" description="Status of membership records.">
          <DistributionList rows={membershipRows} total={sumCounts(snapshot.memberships)} empty="No memberships recorded yet." />
        </Panel>

        <Panel title="Institutions by country" description="Top countries by registered institutions.">
          <DistributionList rows={snapshot.topCountries.map((row) => ({ label: row.name, count: row.count }))} total={organizations.total} empty="No institution has a country yet." />
          <Link href="/dashboard/countries" className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-teal-800 hover:text-teal-950">Manage countries <ArrowUpRight size={15} /></Link>
        </Panel>

        <Panel title="Active role assignments" description="Organization roles, excluding revoked ones.">
          {snapshot.roles.length === 0 ? <p className="mt-6 text-sm text-slate-500">No active role assignments found.</p> : (
            <dl className="mt-5 grid gap-3 sm:grid-cols-2">
              {snapshot.roles.map((row) => (
                <div key={row.role} className="rounded-xl bg-slate-50 p-4">
                  <dt className="font-mono text-xs font-semibold text-slate-500" title={formatLabel(row.role)}>{row.role}</dt>
                  <dd className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{row.count.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          )}
        </Panel>
      </section>
    </>
  );
}

function HealthItem({ label, value, total, hint, icon = false }: { label: string; value: number; total?: number; hint?: string; icon?: boolean }) {
  return (
    <div className="rounded-xl bg-slate-50 p-4">
      <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{icon && <ShieldCheck size={13} aria-hidden />}{label}</dt>
      <dd className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
        {value.toLocaleString()}
        {total !== undefined && <span className="ml-2 text-sm font-medium text-slate-500">{percent(value, total)}%</span>}
      </dd>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
