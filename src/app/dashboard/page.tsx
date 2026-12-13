import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Globe2,
  Mail,
  MapPinOff,
  Plus,
  ShieldAlert,
  UserPlus,
  Users,
  UserX,
  type LucideIcon,
} from "lucide-react";

import PageHeader from "@/components/page-header";
import { requireSuperuser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AnalyticsSnapshot } from "./analytics/types";

type Attention = { id: string; tone: "critical" | "warning"; icon: LucideIcon; title: string; detail: string; href: string };

const STALE_INVITATION_DAYS = 7;

function greeting(name: string | null) {
  const hour = new Date().getUTCHours();
  const part = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return name ? `${part}, ${name.split(" ")[0]}` : part;
}

function relativeTime(value: string) {
  const seconds = (new Date(value).getTime() - Date.now()) / 1000;
  const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [unit, size] of steps) if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  return "just now";
}

export default async function DashboardPage() {
  await connection();
  const auth = await requireSuperuser();
  if (!auth.ok) redirect(auth.reason === "unauthenticated" ? "/login" : "/login?error=unauthorized");
  const name = typeof auth.user.user_metadata?.full_name === "string" ? auth.user.user_metadata.full_name : null;

  return (
    <div className="mx-auto max-w-[1400px] space-y-8">
      <PageHeader
        title={greeting(name)}
        description="What needs your attention across institutions, people and geography."
        actions={
          <>
            <Link href="/dashboard/institutions/new" className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-800">
              <Plus size={16} aria-hidden /> New institution
            </Link>
            <Link href="/dashboard/users" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-teal-500 hover:text-teal-800">
              <UserPlus size={16} aria-hidden /> Manage users
            </Link>
          </>
        }
      />

      <Suspense fallback={<OverviewSkeleton />}>
        <OverviewContent supabase={auth.supabase} />
      </Suspense>
    </div>
  );
}

async function OverviewContent({ supabase }: { supabase: Awaited<ReturnType<typeof requireSuperuser>>["supabase"] }) {
  const admin = createAdminClient();
  const staleBefore = new Date(Date.now() - STALE_INVITATION_DAYS * 86400_000).toISOString();

  const [analytics, organizations, primaryAdmins, coverage, staleInvitations, failedInvitations, unlinkedCommunes, recent] = await Promise.all([
    supabase.rpc("global_admin_analytics", { p_months: 6 }),
    admin.from("organizations").select("id, name, status").neq("status", "CLOSED"),
    admin.from("organization_members").select("organization_id").eq("is_primary_admin", true).eq("status", "ACTIVE"),
    admin.from("organization_provinces").select("organization_id"),
    admin.from("organization_invitations").select("id", { count: "exact", head: true }).eq("status", "PENDING").lt("created_at", staleBefore),
    admin.from("organization_invitations").select("id", { count: "exact", head: true }).eq("status", "FAILED"),
    admin.from("communes").select("id", { count: "exact", head: true }).is("province_id", null),
    admin.from("global_admin_audit_logs").select("id, occurred_at, action, table_name, record_key").order("occurred_at", { ascending: false }).limit(8),
  ]);

  const snapshot = (analytics.error ? null : analytics.data) as AnalyticsSnapshot | null;
  const openOrganizations = organizations.data ?? [];
  const withPrimaryAdmin = new Set((primaryAdmins.data ?? []).map((row) => row.organization_id));
  const withCoverage = new Set((coverage.data ?? []).map((row) => row.organization_id));
  const activeWithoutAdmin = openOrganizations.filter((organization) => organization.status === "ACTIVE" && !withPrimaryAdmin.has(organization.id));
  const withoutCoverage = openOrganizations.filter((organization) => !withCoverage.has(organization.id));

  const attention: Attention[] = [];
  if (snapshot && snapshot.globalAdmins < 2) {
    attention.push({ id: "admins", tone: "critical", icon: ShieldAlert, title: "Only one active Global Admin", detail: "If this account is lost, nobody can administer the platform. Add a second one.", href: "/dashboard/users" });
  }
  if (activeWithoutAdmin.length) {
    attention.push({ id: "no-admin", tone: "critical", icon: UserX, title: `${activeWithoutAdmin.length} active institution${activeWithoutAdmin.length === 1 ? "" : "s"} without a primary administrator`, detail: `${activeWithoutAdmin.slice(0, 3).map((organization) => organization.name).join(", ")}${activeWithoutAdmin.length > 3 ? "…" : ""} cannot manage their team.`, href: "/dashboard/institutions" });
  }
  if (withoutCoverage.length) {
    attention.push({ id: "no-coverage", tone: "warning", icon: MapPinOff, title: `${withoutCoverage.length} institution${withoutCoverage.length === 1 ? "" : "s"} without a coverage area`, detail: "No province is assigned, so no report can be routed to them.", href: "/dashboard/institutions" });
  }
  if (failedInvitations.count) {
    attention.push({ id: "failed", tone: "warning", icon: Mail, title: `${failedInvitations.count} invitation${failedInvitations.count === 1 ? "" : "s"} failed to send`, detail: "Resend them from Users → Invitations.", href: "/dashboard/users" });
  }
  if (staleInvitations.count) {
    attention.push({ id: "stale", tone: "warning", icon: Mail, title: `${staleInvitations.count} invitation${staleInvitations.count === 1 ? "" : "s"} pending for over ${STALE_INVITATION_DAYS} days`, detail: "The invitee may have missed the email. Resend or delete them.", href: "/dashboard/users" });
  }
  if (unlinkedCommunes.count) {
    attention.push({ id: "communes", tone: "warning", icon: Globe2, title: `${unlinkedCommunes.count.toLocaleString()} communes not linked to a province`, detail: "Run “Generate / refresh” or re-import the country from OCHA.", href: "/dashboard/countries" });
  }
  const loadFailed = [analytics.error, organizations.error, primaryAdmins.error, coverage.error].some(Boolean);

  const organizationsTotal = snapshot?.organizations.total ?? 0;
  const activeInstitutions = Number(snapshot?.organizations.byStatus.ACTIVE ?? 0);

  return (
    <>
      <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile href="/dashboard/institutions" icon={Building2} label="Institutions" value={organizationsTotal} detail={`${activeInstitutions} active`} />
        <StatTile href="/dashboard/users" icon={Users} label="User accounts" value={snapshot?.users.total} detail={snapshot ? `${snapshot.users.activeLast30Days} active in the last 30 days` : undefined} />
        <StatTile href="/dashboard/countries" icon={Globe2} label="Countries" value={snapshot?.countries.configured} detail={snapshot ? `${snapshot.countries.withInstitutions} with institutions` : undefined} />
        <StatTile href="/dashboard/users" icon={Mail} label="Pending invitations" value={snapshot ? Number(snapshot.invitations.PENDING ?? 0) : undefined} detail={staleInvitations.count ? `${staleInvitations.count} older than ${STALE_INVITATION_DAYS} days` : "Awaiting acceptance"} />
      </section>

      <section className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Needs attention" description="Problems that stop institutions or the platform from working.">
          {loadFailed && <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Some checks could not run. Reload the page; if it persists, see Settings.</p>}
          {attention.length === 0 && !loadFailed ? (
            <div className="mt-5 flex items-center gap-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">
              <CheckCircle2 size={20} aria-hidden className="shrink-0" />
              <p><strong>All clear.</strong> Every active institution has an administrator and a coverage area, and no invitation is stuck.</p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {attention.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.id}>
                    <Link href={item.href} className="group -mx-2 flex items-start gap-3 rounded-lg px-2 py-3 hover:bg-slate-50">
                      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${item.tone === "critical" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}>
                        <Icon size={16} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-sm font-medium text-slate-900">
                          <span className="sr-only">{item.tone === "critical" ? "Critical:" : "Warning:"}</span>
                          {item.title}
                        </span>
                        <span className="mt-0.5 block text-xs leading-5 text-slate-500">{item.detail}</span>
                      </span>
                      <ArrowRight size={16} aria-hidden className="mt-1.5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-teal-700" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Recent activity" description="Latest privileged changes, from the audit log." action={<Link href="/dashboard/audit-logs" className="text-sm font-semibold text-teal-800 hover:text-teal-950">View all</Link>}>
          {recent.error ? (
            <p className="mt-5 text-sm text-slate-500">The audit log is unavailable.</p>
          ) : (recent.data ?? []).length === 0 ? (
            <p className="mt-5 text-sm text-slate-500">No activity recorded yet.</p>
          ) : (
            <ol className="mt-4 space-y-3">
              {(recent.data ?? []).map((entry) => (
                <li key={entry.id} className="flex items-start gap-3 text-sm">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${entry.action === "DELETE" ? "bg-red-500" : entry.action === "INSERT" ? "bg-emerald-500" : entry.action === "SQL" ? "bg-slate-800" : "bg-sky-500"}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-slate-800">{describeEvent(entry.action, entry.table_name)}</span>
                    <time dateTime={entry.occurred_at} className="text-xs text-slate-500" title={new Date(entry.occurred_at).toUTCString()}>{relativeTime(entry.occurred_at)}</time>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </section>

      {snapshot && (
        <section className="grid gap-6 lg:grid-cols-2">
          <Panel title="Institutions by status" description="Where registered institutions are in their lifecycle." action={<Link href="/dashboard/analytics" className="text-sm font-semibold text-teal-800 hover:text-teal-950">Analytics</Link>}>
            <Bars rows={Object.entries(snapshot.organizations.byStatus).map(([label, count]) => ({ label: label.charAt(0) + label.slice(1).toLowerCase(), count: Number(count) })).sort((a, b) => b.count - a.count)} total={organizationsTotal} empty="No institutions yet." />
          </Panel>
          <Panel title="Institutions by country" description="Top countries by registered institutions." action={<Link href="/dashboard/countries" className="text-sm font-semibold text-teal-800 hover:text-teal-950">Countries</Link>}>
            <Bars rows={snapshot.topCountries.slice(0, 6).map((row) => ({ label: row.name, count: row.count }))} total={organizationsTotal} empty="No institution has a country yet." />
          </Panel>
        </section>
      )}
    </>
  );
}

const TABLE_LABELS: Record<string, string> = {
  organizations: "institution",
  organization_members: "membership",
  organization_invitations: "invitation",
  user_roles: "role assignment",
  global_admins: "Global Admin access",
  countries: "country",
  provinces: "province",
  communes: "commune",
  organization_provinces: "institution coverage",
  organization_communes: "institution communes",
  users: "user account",
  sql_editor: "SQL statement",
};

function describeEvent(action: string, table: string) {
  const subject = TABLE_LABELS[table] ?? table.replaceAll("_", " ");
  if (action === "SQL") return "SQL editor statement";
  const verb = action === "INSERT" ? "Created" : action === "DELETE" ? "Deleted" : "Updated";
  return `${verb} ${subject}`;
}

function StatTile({ href, icon: Icon, label, value, detail }: { href: string; icon: LucideIcon; label: string; value: number | undefined; detail?: string }) {
  return (
    <Link href={href} className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-300 hover:shadow">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-slate-600">{label}</span>
        <Icon size={18} aria-hidden className="text-slate-400 group-hover:text-teal-700" />
      </div>
      <p className="mt-3 text-3xl font-semibold tabular-nums tracking-tight text-slate-900">{value === undefined ? "—" : value.toLocaleString()}</p>
      {detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}
    </Link>
  );
}

function Panel({ title, description, action, children }: { title: string; description: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold text-slate-900">{title}</h2>
          <p className="mt-0.5 text-sm text-slate-500">{description}</p>
        </div>
        {action}
      </div>
      {children}
    </article>
  );
}

function Bars({ rows, total, empty }: { rows: { label: string; count: number }[]; total: number; empty: string }) {
  if (!rows.length) return <p className="mt-5 text-sm text-slate-500">{empty}</p>;
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <ul className="mt-5 space-y-3.5">
      {rows.map((row) => (
        <li key={row.label}>
          <div className="mb-1.5 flex justify-between gap-3 text-sm">
            <span className="truncate text-slate-700">{row.label}</span>
            <span className="shrink-0 tabular-nums text-slate-500">{row.count.toLocaleString()}<span className="text-slate-400"> · {total ? Math.round((row.count / total) * 100) : 0}%</span></span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
            <div className="h-full rounded-full bg-teal-600" style={{ width: `${(row.count / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function OverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading overview">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-[118px] animate-pulse rounded-xl bg-slate-200/60" />)}
      </div>
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="h-72 animate-pulse rounded-xl bg-slate-200/60" />
        <div className="h-72 animate-pulse rounded-xl bg-slate-200/60" />
      </div>
    </div>
  );
}

