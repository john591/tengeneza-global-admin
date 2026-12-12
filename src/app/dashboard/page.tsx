import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Building2,
  Globe2,
  Mail,
  MapPin,
  ShieldCheck,
  Users,
} from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";

type Organization = {
  id: string;
  name: string;
  status: string;
  country_code: string | null;
  created_at: string;
};

type Country = { code: string; name: string };
type Invitation = {
  id: string;
  organization_id: string;
  email: string;
  status: string;
  created_at: string;
};

const quickLinks = [
  {
    title: "Register an institution",
    description: "Onboard a new government or public organization.",
    href: "/dashboard/institutions",
    icon: Building2,
  },
  {
    title: "Manage platform users",
    description: "Review users, roles and access permissions.",
    href: "/dashboard/users",
    icon: Users,
  },
  {
    title: "Review security",
    description: "Monitor administrative activity and access.",
    href: "/dashboard/users",
    icon: ShieldCheck,
  },
];

async function countAuthUsers() {
  const admin = createAdminClient();
  const perPage = 1000;
  let count = 0;
  let page = 1;

  while (page <= 1000) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) return { count: null as number | null, error: error.message };
    const users = data.users ?? [];
    count += users.length;
    if (users.length < perPage) return { count, error: null as string | null };
    page += 1;
  }

  return { count, error: "Account count was capped at 1,000,000 records." };
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date);
}

export default async function DashboardPage() {
  const admin = createAdminClient();
  const [organizationResult, countryResult, memberCountResult, invitationResult, pendingInvitationCountResult, authUserResult] = await Promise.all([
    admin.from("organizations").select("id, name, status, country_code, created_at").order("created_at", { ascending: false }),
    admin.from("countries").select("code, name").order("name"),
    admin.from("organization_members").select("id", { count: "exact", head: true }).eq("status", "ACTIVE"),
    admin.from("organization_invitations").select("id, organization_id, email, status, created_at").order("created_at", { ascending: false }).limit(8),
    admin.from("organization_invitations").select("id", { count: "exact", head: true }).eq("status", "PENDING"),
    countAuthUsers(),
  ]);

  const organizations = (organizationResult.data ?? []) as Organization[];
  const countries = (countryResult.data ?? []) as Country[];
  const invitations = (invitationResult.data ?? []) as Invitation[];
  const countryNames = new Map(countries.map((country) => [country.code.trim(), country.name]));
  const activeOrganizations = organizations.filter((organization) => organization.status.toUpperCase() === "ACTIVE").length;
  const pendingOrganizations = organizations.filter((organization) => organization.status.toUpperCase() === "PENDING").length;
  const suspendedOrganizations = organizations.filter((organization) => organization.status.toUpperCase() === "SUSPENDED").length;
  const organizationCountByCountry = new Map<string, number>();
  for (const organization of organizations) {
    const code = organization.country_code?.trim();
    if (code) organizationCountByCountry.set(code, (organizationCountByCountry.get(code) ?? 0) + 1);
  }
  const geographicCoverage = [...organizationCountByCountry.entries()]
    .map(([code, count]) => ({ code, name: countryNames.get(code) ?? code, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 6);
  const maxCountryOrganizations = Math.max(1, ...geographicCoverage.map((country) => country.count));

  const organizationActivities = organizations.slice(0, 6).map((organization) => ({
    key: `organization-${organization.id}`,
    title: organization.name,
    detail: `Institution registered · ${organization.status}`,
    date: organization.created_at,
    icon: Building2,
  }));
  const organizationNames = new Map(organizations.map((organization) => [organization.id, organization.name]));
  const invitationActivities = invitations.slice(0, 6).map((invitation) => ({
    key: `invitation-${invitation.id}`,
    title: invitation.email,
    detail: `Invitation · ${organizationNames.get(invitation.organization_id) ?? "Institution"} · ${invitation.status}`,
    date: invitation.created_at,
    icon: Mail,
  }));
  const recentActivity = [...organizationActivities, ...invitationActivities]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 8);

  const databaseErrors = [
    organizationResult.error?.message,
    countryResult.error?.message,
    memberCountResult.error?.message,
    invitationResult.error?.message,
    pendingInvitationCountResult.error?.message,
    authUserResult.error,
  ].filter((error): error is string => Boolean(error));

  const metrics = [
    {
      title: "Institutions",
      value: organizationResult.error ? "Unavailable" : organizations.length.toLocaleString(),
      description: `${activeOrganizations} active · ${pendingOrganizations} pending · ${suspendedOrganizations} suspended`,
      icon: Building2,
      color: "bg-blue-50 text-blue-700",
    },
    {
      title: "User accounts",
      value: authUserResult.count === null ? "Unavailable" : authUserResult.count.toLocaleString(),
      description: memberCountResult.error ? "Membership count unavailable" : `${memberCountResult.count ?? 0} active institution memberships`,
      icon: Users,
      color: "bg-violet-50 text-violet-700",
    },
    {
      title: "Countries",
      value: countryResult.error ? "Unavailable" : countries.length.toLocaleString(),
      description: `${organizationCountByCountry.size} with registered institutions`,
      icon: Globe2,
      color: "bg-teal-50 text-teal-700",
    },
    {
      title: "Pending invitations",
      value: pendingInvitationCountResult.error ? "Unavailable" : (pendingInvitationCountResult.count ?? 0).toLocaleString(),
      description: "Awaiting acceptance",
      icon: Mail,
      color: "bg-amber-50 text-amber-700",
    },
  ];

  return (
    <div className="mx-auto max-w-[1500px] space-y-8">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm text-teal-700">
            <span className={`h-2 w-2 rounded-full ${databaseErrors.length ? "bg-amber-500" : "bg-teal-500"}`} />
            Global control center
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">Overview</h1>
          <p className="mt-2 text-sm text-slate-500">Live totals and recent records from the Tengeneza database.</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">Database status</p>
          <div className="mt-1 flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${databaseErrors.length ? "bg-amber-500" : "bg-emerald-500"}`} />
            <span className="text-sm font-semibold text-slate-700">{databaseErrors.length ? "Some data unavailable" : "Connected · live data"}</span>
          </div>
        </div>
      </section>

      {databaseErrors.length > 0 && (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">Some dashboard totals could not be loaded.</p>
          <p className="mt-1 break-words">{databaseErrors.join(" · ")}</p>
        </div>
      )}

      <section className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <div key={metric.title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:shadow-md">
              <div className="flex items-start justify-between">
                <div className={`flex h-12 w-12 items-center justify-center rounded-xl ${metric.color}`}><Icon size={23} /></div>
                <ArrowUpRight size={18} className="text-slate-300" />
              </div>
              <p className="mt-6 text-3xl font-bold text-slate-900">{metric.value}</p>
              <p className="mt-1 font-semibold text-slate-700">{metric.title}</p>
              <p className="mt-1 text-xs text-slate-500">{metric.description}</p>
            </div>
          );
        })}
      </section>

      <section className="grid gap-6 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 xl:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Institution status</h2>
              <p className="mt-1 text-sm text-slate-500">Current organization records grouped by status.</p>
            </div>
            <Activity className="text-teal-600" size={23} />
          </div>
          <div className="mt-6 space-y-4">
            {[
              { label: "Active", count: activeOrganizations, color: "bg-emerald-500" },
              { label: "Pending", count: pendingOrganizations, color: "bg-amber-400" },
              { label: "Suspended", count: suspendedOrganizations, color: "bg-rose-400" },
              { label: "Other / closed", count: Math.max(0, organizations.length - activeOrganizations - pendingOrganizations - suspendedOrganizations), color: "bg-slate-400" },
            ].map((status) => (
              <div key={status.label}>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-700">{status.label}</span>
                  <span className="tabular-nums text-slate-500">{status.count.toLocaleString()}</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div className={`h-full rounded-full ${status.color}`} style={{ width: `${organizations.length ? (status.count / organizations.length) * 100 : 0}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">Geographic coverage</h2>
            <MapPin size={22} className="text-teal-600" />
          </div>
          {geographicCoverage.length === 0 ? (
            <div className="mt-6 flex min-h-40 flex-col items-center justify-center rounded-xl bg-slate-50 p-5 text-center">
              <Globe2 size={34} className="text-slate-400" />
              <p className="mt-3 text-sm text-slate-500">No institutions are attached to a country yet.</p>
            </div>
          ) : (
            <ul className="mt-5 space-y-4">
              {geographicCoverage.map((country) => (
                <li key={country.code}>
                  <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                    <span className="truncate font-medium text-slate-700">{country.name}</span>
                    <span className="shrink-0 tabular-nums text-slate-500">{country.count}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-teal-600" style={{ width: `${(country.count / maxCountryOrganizations) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-slate-500">Showing institutions in {organizationCountByCountry.size} countries.</p>
        </div>
      </section>

      <section>
        <div className="mb-4">
          <h2 className="text-lg font-bold text-slate-900">Quick access</h2>
          <p className="mt-1 text-sm text-slate-500">Frequently used administration functions.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {quickLinks.map((item) => {
            const Icon = item.icon;
            return (
              <Link key={item.title} href={item.href} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-300 hover:shadow-md">
                <div className="flex items-center justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700"><Icon size={22} /></div>
                  <ArrowUpRight size={19} className="text-slate-400 transition group-hover:text-teal-600" />
                </div>
                <h3 className="mt-5 font-semibold text-slate-900">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-500">{item.description}</p>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-3">
          <ShieldCheck size={23} className="text-teal-600" />
          <div>
            <h2 className="font-bold text-slate-900">Recent database activity</h2>
            <p className="mt-1 text-sm text-slate-500">Latest institution registrations and invitations.</p>
          </div>
        </div>
        {recentActivity.length === 0 ? (
          <p className="mt-6 border-t border-slate-100 py-8 text-center text-sm text-slate-500">No institution or invitation records are available yet.</p>
        ) : (
          <ul className="mt-5 divide-y divide-slate-100">
            {recentActivity.map((activity) => {
              const Icon = activity.icon;
              return (
                <li key={activity.key} className="flex flex-wrap items-center gap-3 py-3 first:pt-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-slate-600"><Icon size={17} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-800">{activity.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{activity.detail}</p>
                  </div>
                  <time className="text-xs text-slate-500" dateTime={activity.date}>{formatDate(activity.date)} UTC</time>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
