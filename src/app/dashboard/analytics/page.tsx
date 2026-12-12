import Link from "next/link";
import { ArrowUpRight, BarChart3, Building2, Globe2, Users } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";

type Organization = { id: string; name: string; status: string; country_code: string | null; created_at: string };
type Country = { code: string; name: string };
type Membership = { status: string };
type RoleRow = { role: string; revoked_at: string | null };
type Invitation = { status: string };

function makeMonthSeries(organizations: Organization[]) {
  const current = new Date();
  current.setUTCDate(1);
  current.setUTCHours(0, 0, 0, 0);
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - (5 - index), 1));
    return {
      key: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`,
      label: new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(date),
      count: 0,
    };
  });
  const byMonth = new Map(months.map((month) => [month.key, month]));
  for (const organization of organizations) {
    const date = new Date(organization.created_at);
    if (Number.isNaN(date.getTime())) continue;
    const month = byMonth.get(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`);
    if (month) month.count += 1;
  }
  return months;
}

function countBy<T>(rows: T[], key: (row: T) => string) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const label = key(row).trim() || "Unassigned";
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function Metric({ label, value, note, icon: Icon }: { label: string; value: number; note: string; icon: typeof Building2 }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-800"><Icon size={20} /></div>
      <p className="mt-5 text-3xl font-bold tabular-nums text-slate-900">{value.toLocaleString()}</p>
      <h2 className="mt-1 font-semibold text-slate-700">{label}</h2>
      <p className="mt-1 text-xs text-slate-500">{note}</p>
    </article>
  );
}

export default async function AnalyticsPage() {
  const admin = createAdminClient();
  const [organizationResult, countryResult, membershipResult, roleResult, invitationResult] = await Promise.all([
    admin.from("organizations").select("id, name, status, country_code, created_at").order("created_at", { ascending: false }),
    admin.from("countries").select("code, name"),
    admin.from("organization_members").select("status"),
    admin.from("user_roles").select("role, revoked_at").is("revoked_at", null),
    admin.from("organization_invitations").select("status"),
  ]);
  const organizations = (organizationResult.data ?? []) as Organization[];
  const countries = (countryResult.data ?? []) as Country[];
  const memberships = (membershipResult.data ?? []) as Membership[];
  const roles = (roleResult.data ?? []) as RoleRow[];
  const invitations = (invitationResult.data ?? []) as Invitation[];
  const countryNames = new Map(countries.map((country) => [country.code.trim(), country.name]));
  const statusRows = countBy(organizations, (row) => row.status.toUpperCase());
  const membershipRows = countBy(memberships, (row) => row.status.toUpperCase());
  const invitationRows = countBy(invitations, (row) => row.status.toUpperCase());
  const roleCounts = countBy(roles, (row) => row.role.toUpperCase());
  const countryCounts = countBy(organizations.filter((row) => row.country_code), (row) => countryNames.get(row.country_code?.trim() ?? "") ?? row.country_code ?? "Unassigned").slice(0, 8);
  const months = makeMonthSeries(organizations);
  const maxMonthly = Math.max(1, ...months.map((month) => month.count));
  const errors = [organizationResult, countryResult, membershipResult, roleResult, invitationResult]
    .filter((result) => result.error)
    .map((result) => result.error!.message);

  return (
    <main className="mx-auto w-full max-w-[1500px] space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-teal-700">TENGENEZA GLOBAL ADMIN</p>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">Analytics</h1>
          <p className="mt-2 text-sm text-slate-500">Current platform statistics calculated from Supabase records.</p>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">Live database aggregates</span>
      </header>

      {errors.length > 0 && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><p className="font-semibold">Some analytics could not be loaded.</p><p className="mt-1 break-words">{errors.join(" · ")}</p></div>}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Institutions" value={organizations.length} note="Organizations registered" icon={Building2} />
        <Metric label="Countries" value={countries.length} note="Countries configured" icon={Globe2} />
        <Metric label="Memberships" value={memberships.length} note="Organization membership records" icon={Users} />
        <Metric label="Invitations" value={invitations.length} note="Invitation records" icon={BarChart3} />
      </section>

      <section className="grid gap-6 xl:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div><h2 className="font-bold text-slate-900">Institution registrations</h2><p className="mt-1 text-sm text-slate-500">Created per month over the last six months.</p></div>
            <BarChart3 size={21} className="text-teal-700" />
          </div>
          <div className="mt-8 grid h-56 grid-cols-6 items-end gap-3 border-b border-slate-200 pb-2">
            {months.map((month) => (
              <div key={month.key} className="flex h-full flex-col items-center justify-end gap-2">
                <span className="text-xs font-semibold tabular-nums text-slate-600">{month.count}</span>
                <div className="flex h-40 w-full items-end rounded-t-md bg-slate-50">
                  <div className="w-full rounded-t-md bg-teal-600 transition-all" style={{ height: `${month.count ? Math.max(8, (month.count / maxMonthly) * 100) : 0}%` }} title={`${month.count} registrations`} />
                </div>
                <span className="text-xs text-slate-500">{month.label}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">Based on organization creation timestamps.</p>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-bold text-slate-900">Institutions by status</h2>
          <p className="mt-1 text-sm text-slate-500">Status distribution from organization records.</p>
          {statusRows.length === 0 ? <p className="mt-8 text-sm text-slate-500">No institutions recorded yet.</p> : <ul className="mt-6 space-y-4">{statusRows.map((row) => <DistributionRow key={row.label} label={row.label} count={row.count} total={organizations.length} />)}</ul>}
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-bold text-slate-900">Memberships and invitations</h2>
          <p className="mt-1 text-sm text-slate-500">Current status of access records.</p>
          <div className="mt-5 grid gap-6 sm:grid-cols-2">
            <StatusGroup title="Membership status" rows={membershipRows} />
            <StatusGroup title="Invitation status" rows={invitationRows} />
          </div>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-bold text-slate-900">Institutions by country</h2>
          <p className="mt-1 text-sm text-slate-500">Top countries by registered institutions.</p>
          {countryCounts.length === 0 ? <p className="mt-8 text-sm text-slate-500">No institution country assignments found.</p> : <ul className="mt-6 space-y-4">{countryCounts.map((row) => <DistributionRow key={row.label} label={row.label} count={row.count} total={organizations.length} />)}</ul>}
          <Link href="/dashboard/countries" className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-teal-800 hover:text-teal-950">Manage countries <ArrowUpRight size={15} /></Link>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm xl:col-span-2">
          <h2 className="font-bold text-slate-900">Active role assignments</h2>
          <p className="mt-1 text-sm text-slate-500">Role counts excluding revoked assignments.</p>
          {roleCounts.length === 0 ? <p className="mt-6 text-sm text-slate-500">No active role assignments found.</p> : <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{roleCounts.map((row) => <div key={row.label} className="rounded-xl bg-slate-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{row.label}</p><p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{row.count.toLocaleString()}</p></div>)}</div>}
        </article>
      </section>
    </main>
  );
}

function DistributionRow({ label, count, total }: { label: string; count: number; total: number }) {
  const width = total ? (count / total) * 100 : 0;
  return <li><div className="mb-1.5 flex justify-between gap-3 text-sm"><span className="truncate font-medium text-slate-700">{label}</span><span className="tabular-nums text-slate-500">{count.toLocaleString()}</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-600" style={{ width: `${width}%` }} /></div></li>;
}

function StatusGroup({ title, rows }: { title: string; rows: { label: string; count: number }[] }) {
  return <div><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>{rows.length ? <ul className="mt-3 space-y-2">{rows.map((row) => <li key={row.label} className="flex justify-between gap-2 text-sm"><span className="text-slate-700">{row.label}</span><span className="font-semibold tabular-nums text-slate-900">{row.count}</span></li>)}</ul> : <p className="mt-3 text-sm text-slate-500">No records.</p>}</div>;
}
