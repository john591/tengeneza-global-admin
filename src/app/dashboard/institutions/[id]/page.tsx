import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, CalendarDays, Globe2, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import MemberGrowthChart from "../components/member-growth-chart";


type Organization = {
  id: string;
  name: string;
  slug: string;
  country_code: string;
  timezone: string;
  currency: string | null;
  status: string;
  created_at: string;
  updated_at: string;
};

type Member = {
  user_id: string;
  user_email: string;
  full_name: string;
  telephone: string | null;
  membership_status: string;
  is_primary_admin: boolean;
  joined_at: string | null;
  role: string;
};

function formatDate(value: string | null) {
  if (!value) return "Not joined";
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
}

export default async function InstitutionDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: organizationData, error: organizationError } = await supabase
    .from("organizations")
    .select("id, name, slug, country_code, timezone, currency, status, created_at, updated_at")
    .eq("id", id)
    .maybeSingle();

  if (organizationError || !organizationData) notFound();
  const organization = organizationData as Organization;

  const { data: countryData } = await supabase
    .from("countries")
    .select("name")
    .eq("code", organization.country_code.trim())
    .maybeSingle();
  const countryName = countryData?.name ?? organization.country_code.trim();

  const { data: memberData, error: memberError } = await supabase.rpc(
    "get_organization_member_directory",
    { p_organization_id: organization.id }
  );
  const members = (memberData ?? []) as Member[];
  const activeMembers = members.filter(
    (member) => member.membership_status.toUpperCase() === "ACTIVE"
  ).length;
  const primaryAdmins = members.filter((member) => member.is_primary_admin).length;
  const invitedMembers = members.filter(
    (member) => member.membership_status.toUpperCase() === "INVITED"
  ).length;
  const joinedDates = members.map((member) => member.joined_at);

  return (
    <section className="mx-auto max-w-7xl space-y-6">
      <div>
        <Link
          href="/dashboard/institutions"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-teal-700"
        >
          <ArrowLeft size={16} />
          Back to institutions
        </Link>
        <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium uppercase tracking-wide text-teal-700">
              Institution details
            </p>
            <h1 className="mt-1 text-3xl font-bold text-slate-900">
              {organization.name}
            </h1>
            <p className="mt-1 text-sm text-slate-500">{organization.slug}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={`/dashboard/institutions/${organization.id}/users`}
              className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              Gérer les utilisateurs
            </Link>
            <span
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                organization.status === "ACTIVE"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {organization.status}
            </span>
          </div>
        </div>
      </div>

      <section className="w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-5">
        <div className="mb-4 flex items-center gap-3">
          <div className="rounded-lg bg-teal-50 p-2 text-teal-700">
            <Users size={18} />
          </div>
          <div>
            <h2 className="font-semibold text-slate-900">Institution analytics</h2>
            <p className="text-sm text-slate-500">Membership overview for this institution</p>
          </div>
        </div>

        {memberError ? (
          <p role="alert" className="rounded-lg bg-red-50 p-4 text-sm text-red-800">
            Could not load institution analytics: {memberError.message}. Apply the member-directory migration in Supabase.
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
            <div className="grid grid-cols-2 gap-2.5">
              <article className="rounded-xl bg-slate-50 p-3">
                <p className="text-sm text-slate-500">Total members</p>
                <p className="mt-1.5 text-2xl font-bold text-slate-900">{members.length}</p>
              </article>
              <article className="rounded-xl bg-emerald-50 p-3">
                <p className="text-sm text-emerald-800">Active members</p>
                <p className="mt-1.5 text-2xl font-bold text-emerald-900">{activeMembers}</p>
              </article>
              <article className="rounded-xl bg-teal-50 p-3">
                <p className="text-sm text-teal-800">Primary admins</p>
                <p className="mt-1.5 text-2xl font-bold text-teal-900">{primaryAdmins}</p>
              </article>
              <article className="rounded-xl bg-blue-50 p-3">
                <p className="text-sm text-blue-800">Invited members</p>
                <p className="mt-1.5 text-2xl font-bold text-blue-900">
                  {invitedMembers}
                </p>
              </article>
            </div>

            <MemberGrowthChart joinedDates={joinedDates} />
          </div>
        )}
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[1.5fr_0.85fr]">
        <section className="order-2 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex items-center gap-3">
            <Building2 size={20} className="text-teal-700" />
            <h2 className="font-semibold text-slate-900">Organization information</h2>
          </div>
          <dl className="space-y-4">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Name</dt>
              <dd className="mt-1 text-sm font-medium text-slate-800">{organization.name}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Slug</dt>
              <dd className="mt-1 text-sm text-slate-700">{organization.slug}</dd>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Country</dt>
                <dd className="mt-1 flex items-center gap-2 text-sm text-slate-700">
                  <Globe2 size={15} /> {countryName}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Currency</dt>
                <dd className="mt-1 text-sm text-slate-700">{organization.currency?.trim() || "—"}</dd>
              </div>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Timezone</dt>
              <dd className="mt-1 text-sm text-slate-700">{organization.timezone}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Created</dt>
              <dd className="mt-1 flex items-center gap-2 text-sm text-slate-700">
                <CalendarDays size={15} /> {formatDate(organization.created_at)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Last updated</dt>
              <dd className="mt-1 text-sm text-slate-700">{formatDate(organization.updated_at)}</dd>
            </div>
          </dl>
        </section>

        <section className="order-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-6 py-5">
            <h2 className="font-semibold text-slate-900">Institution users</h2>
            <p className="mt-1 text-sm text-slate-500">
              {memberError ? "Membership data is unavailable." : `${members.length} user${members.length === 1 ? "" : "s"} linked to this institution`}
            </p>
          </div>
          {memberError ? (
            <p className="p-6 text-sm text-red-700">{memberError.message}</p>
          ) : members.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">
              No users are linked to this institution yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-semibold">User</th>
                    <th className="px-5 py-3 font-semibold">Role</th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 font-semibold">Joined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {members.map((member) => (
                    <tr key={member.user_id}>
                      <td className="px-5 py-4">
                        <p className="font-medium text-slate-800">
                          {member.full_name || member.user_email || member.user_id}
                          {member.is_primary_admin && (
                            <span className="ml-2 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                              PRIMARY ADMIN
                            </span>
                          )}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {member.user_email || member.telephone || member.user_id}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-slate-600">{member.role}</td>
                      <td className="px-5 py-4">
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                          {member.membership_status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 text-slate-600">
                        {formatDate(member.joined_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
