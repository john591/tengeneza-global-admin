import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowLeft, Building2, Globe2, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import MemberGrowthChart from "../components/member-growth-chart";
import {
  ManageProvinceAssignmentsButton,
  ManageProvinceCommunesButton,
} from "../components/manage-geography-button";
import EditOrganizationButton from "../components/edit-organization-button";
import { tenantUrl } from "@/lib/institutions/tenant-url";
import TenantLink from "@/components/tenant-link";
import { isEmailConfigured } from "@/lib/email/resend";
import InstitutionReportButton from "../components/institution-report-button";
import type { SentReport } from "../report-types";
import { createAdminClient } from "@/lib/supabase/admin";


type Organization = {
  id: string;
  name: string;
  slug: string;
  country_code: string;
  timezone: string;
  currency: string | null;
  status: string;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
};

type Country = {
  code: string;
  iso3: string | null;
  name: string;
  currency: string;
  timezone: string;
  subdivision_name: string;
  subdivision_level: number;
  subdivision_count: number;
  boundary_source: string | null;
  boundary_source_url: string | null;
  boundary_license: string | null;
  boundary_year: number | null;
  created_at: string;
  updated_at: string;
};

type CountryOption = {
  code: string;
  name: string;
  currency: string;
  timezone: string;
  iso3: string | null;
  subdivision_count: number;
};

type Province = {
  id: number;
  code: string;
  nom: string;
  country_code: string;
  geom: unknown;
};

type Commune = {
  id: number;
  province_id: number | null;
  code: string;
  nom: string;
  country_code: string;
  administrative_level: number;
  geom: unknown;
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
    .select("id, name, slug, country_code, timezone, currency, status, latitude, longitude, created_at, updated_at, created_by")
    .eq("id", id)
    .maybeSingle();

  if (organizationError || !organizationData) notFound();
  const organization = organizationData as Organization;
  const tenant = tenantUrl(organization.slug);

  const { data: countryData } = await supabase
    .from("countries")
    .select("code, iso3, name, currency, timezone, subdivision_name, subdivision_level, subdivision_count, boundary_source, boundary_source_url, boundary_license, boundary_year, created_at, updated_at")
    .eq("code", organization.country_code.trim())
    .maybeSingle();
  const country = countryData as Country | null;
  const { data: countryOptionsData } = await supabase
    .from("countries")
    .select("code, name, currency, timezone, iso3, subdivision_count")
    .order("name");
  const countryOptions = ((countryOptionsData ?? []) as CountryOption[]).filter(
    (option) => option.subdivision_count > 0 || option.code.trim() === organization.country_code.trim()
  );

  const { data: assignmentData, error: assignmentError } = await supabase
    .from("organization_provinces")
    .select("province_id")
    .eq("organization_id", organization.id);
  const provinceIds = (assignmentData ?? []).map((assignment) => assignment.province_id);
  const { data: provinceData, error: provinceError } = provinceIds.length
    ? await supabase
        .from("provinces")
        .select("id, code, nom, country_code, geom")
        .in("id", provinceIds)
        .order("nom")
    : { data: [], error: null };
  const provinces = (provinceData ?? []) as Province[];
  const { data: countryProvinceData, error: countryProvinceError } = await supabase
    .from("provinces")
    .select("id, code, nom")
    .eq("country_code", organization.country_code.trim())
    .order("nom");
  const allCountryProvinceOptions = (countryProvinceData ?? []).map((province) => ({
    id: province.id,
    code: province.code,
    name: province.nom,
  }));
  const { data: assignedCommuneData, error: assignedCommuneError } = await supabase
    .from("organization_communes")
    .select("commune_id")
    .eq("organization_id", organization.id);
  const directlyAttachedCommuneIds = new Set(
    (assignedCommuneData ?? []).map((assignment) => assignment.commune_id)
  );
  const isScopeDirectAssigned =
    organization.status.toUpperCase() !== "SUSPENDED" &&
    organization.status.toUpperCase() !== "CLOSED";
  const directProvinceCount = isScopeDirectAssigned ? provinces.length : 0;
  const directCommuneCount = isScopeDirectAssigned ? directlyAttachedCommuneIds.size : 0;
  const communes: Commune[] = [];
  let communeError: { message: string } | null = null;
  if (provinces.length > 0) {
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase
        .from("communes")
        .select("id, province_id, code, nom, country_code, administrative_level, geom")
        .in("province_id", provinces.map((province) => province.id))
        .order("nom")
        .range(offset, offset + pageSize - 1);
      if (error) {
        communeError = error;
        break;
      }
      communes.push(...((data ?? []) as Commune[]));
      if (!data || data.length < pageSize) break;
    }
  }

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
  // organization_reports is server-only (RLS without policies): read it with the service role.
  const { data: sentReportData } = await createAdminClient()
    .from("organization_reports")
    .select("id, kind, title, period_start, period_end, pdf_path, xlsx_path, sent_at, created_at")
    .eq("organization_id", organization.id)
    .order("period_start", { ascending: false })
    .limit(50);
  const sentReports: SentReport[] = (sentReportData ?? []).map((report) => ({
    id: report.id,
    kind: report.kind,
    title: report.title,
    periodStart: report.period_start,
    periodEnd: report.period_end,
    hasPdf: Boolean(report.pdf_path),
    hasXlsx: Boolean(report.xlsx_path),
    sentAt: report.sent_at,
    createdAt: report.created_at,
  }));
  const reportRecipients = [
    ...new Map(
      members
        .filter((member) => member.membership_status.toUpperCase() === "ACTIVE" && member.user_email)
        .map((member) => [member.user_id, {
          userId: member.user_id,
          name: member.full_name || member.user_email,
          email: member.user_email,
          isPrimaryAdmin: member.is_primary_admin,
        }] as const)
    ).values(),
  ].sort((a, b) => Number(b.isPrimaryAdmin) - Number(a.isPrimaryAdmin) || a.name.localeCompare(b.name));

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
            <div className="mt-1">
              {tenant ? (
                <TenantLink href={tenant.href} label={tenant.label} />
              ) : (
                <p className="text-sm text-slate-500">{organization.slug}</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={`/dashboard/institutions/${organization.id}/users`}
              className="inline-flex items-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-800"
            >
              <Users size={16} aria-hidden="true" className="mr-2" />
              Manage users
            </Link>
            <InstitutionReportButton
              organizationId={organization.id}
              organizationName={organization.name}
              recipients={reportRecipients}
              sentReports={sentReports}
              emailConfigured={isEmailConfigured()}
            />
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
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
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
              <article className="rounded-xl bg-violet-50 p-3">
                <p className="text-sm text-violet-800">Total provinces attached</p>
                <p className="mt-1.5 text-2xl font-bold text-violet-900">
                  {directProvinceCount}
                </p>
              </article>
              <article className="rounded-xl bg-amber-50 p-3">
                <p className="text-sm text-amber-800">Total subdivisions / communes</p>
                <p className="mt-1.5 text-2xl font-bold text-amber-900">
                  {directCommuneCount}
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
          <div className="space-y-6">
            <DetailSection
              title="Organization details"
              action={
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    organization.status.toUpperCase() === "ACTIVE"
                      ? "bg-emerald-100 text-emerald-800"
                      : organization.status.toUpperCase() === "SUSPENDED"
                        ? "bg-amber-100 text-amber-800"
                        : organization.status.toUpperCase() === "CLOSED"
                          ? "bg-slate-200 text-slate-700"
                          : "bg-blue-50 text-blue-700"
                  }`}>
                    {organization.status}
                  </span>
                  <EditOrganizationButton
                    organization={{
                      id: organization.id,
                      name: organization.name,
                      slug: organization.slug,
                      country_code: organization.country_code,
                      timezone: organization.timezone,
                      currency: organization.currency?.trim() ?? "",
                      status: organization.status,
                      latitude: organization.latitude,
                      longitude: organization.longitude,
                    }}
                    countries={countryOptions}
                  />
                </div>
              }
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <InfoField label="Name" value={organization.name} />
                <InfoField label="Slug" value={organization.slug} />
                <InfoField label="Organization ID" value={organization.id} />
                <InfoField label="Timezone" value={organization.timezone} />
                <InfoField label="Currency" value={organization.currency?.trim() || "—"} />
                <InfoField
                  label="Map coordinates"
                  value={
                    organization.latitude !== null && organization.longitude !== null
                      ? `${organization.latitude}, ${organization.longitude}`
                      : "Not set"
                  }
                />
                <InfoField label="Created by (user ID)" value={organization.created_by ?? "—"} />
                <InfoField label="Created" value={formatDate(organization.created_at)} />
                <InfoField label="Last updated" value={formatDate(organization.updated_at)} />
              </div>
            </DetailSection>

            <DetailSection title="Attached country">
              {country ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <InfoField label="Country" value={country.name} icon={<Globe2 size={14} />} />
                  <InfoField label="ISO codes" value={`${country.code.trim()}${country.iso3 ? ` · ${country.iso3.trim()}` : ""}`} />
                  <InfoField label="Currency" value={country.currency.trim()} />
                  <InfoField label="Timezone" value={country.timezone} />
                  <InfoField label="Subdivision type" value={country.subdivision_name} />
                  <InfoField label="Subdivision level / count" value={`ADM${country.subdivision_level} · ${country.subdivision_count}`} />
                  <InfoField label="Boundary source" value={country.boundary_source ?? "—"} />
                  <InfoField label="Boundary year / license" value={`${country.boundary_year ?? "—"} · ${country.boundary_license ?? "—"}`} />
                  <InfoField label="Country record created" value={formatDate(country.created_at)} />
                  <InfoField label="Country record updated" value={formatDate(country.updated_at)} />
                  {country.boundary_source_url && (
                    <div className="sm:col-span-2">
                      <a href={country.boundary_source_url} target="_blank" rel="noreferrer" className="text-sm font-medium text-teal-700 underline underline-offset-2 hover:text-teal-900">
                        Open boundary dataset source
                      </a>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-500">Country record not found for {organization.country_code.trim()}.</p>
              )}
            </DetailSection>

            <DetailSection title="Attached provinces and subdivisions">
              <div className="mb-4 flex items-center justify-between gap-3">
                <p className="text-sm text-slate-600">Add or detach provinces for this institution.</p>
                {!countryProvinceError && organization.status.toUpperCase() !== "CLOSED" && (
                  <ManageProvinceAssignmentsButton
                    organizationId={organization.id}
                    options={allCountryProvinceOptions}
                    selectedIds={provinces.map((province) => province.id)}
                  />
                )}
              </div>
              {assignmentError || provinceError ? (
                <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                  Could not load province assignments: {(assignmentError ?? provinceError)?.message}. Apply the organization-provinces migration in Supabase.
                </p>
              ) : provinces.length === 0 ? (
                <p className="text-sm text-amber-700">No provinces are assigned to this institution yet.</p>
              ) : (
                <>
                {assignedCommuneError && (
                  <p role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                    Could not load direct commune assignments. Apply the organization-communes migration in Supabase.
                  </p>
                )}
                <div className="space-y-4">
                  {provinces.map((province) => {
                    const provinceCommunes = communes.filter((commune) => commune.province_id === province.id);
                    const assignedProvinceCommunes = provinceCommunes.filter((commune) => directlyAttachedCommuneIds.has(commune.id));
                    const attachedInProvince = assignedProvinceCommunes.length;
                    return (
                      <article key={province.id} className="overflow-hidden rounded-xl border border-slate-200">
                        <div className="grid gap-3 bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-4">
                          <InfoField label="Province" value={province.nom} />
                          <InfoField label="Province ID / code" value={`${province.id} · ${province.code}`} />
                          <InfoField label="Country code" value={province.country_code.trim()} />
                          <InfoField
                            label="Institution coverage"
                            value={organization.status.toUpperCase() === "SUSPENDED"
                              ? "Not Direct Assigned"
                              : provinceCommunes.length === 0
                                ? "Province assigned"
                                : `${attachedInProvince} of ${provinceCommunes.length} subdivisions assigned`}
                            warning={organization.status.toUpperCase() === "SUSPENDED"}
                          />
                        </div>
                        <div className="border-t border-slate-200 px-4 py-3">
                          <div className="flex items-center justify-between gap-3">
                            <h4 className="text-sm font-semibold text-slate-800">
                              Subdivisions / communes ({attachedInProvince} assigned · {provinceCommunes.length} in province)
                            </h4>
                            {organization.status.toUpperCase() !== "CLOSED" && (
                              <ManageProvinceCommunesButton
                                organizationId={organization.id}
                                provinceId={province.id}
                                provinceName={province.nom}
                                options={provinceCommunes.map((commune) => ({
                                  id: commune.id,
                                  name: commune.nom,
                                  code: commune.code,
                                  description: `ADM${commune.administrative_level}`,
                                }))}
                                selectedIds={provinceCommunes
                                  .filter((commune) => directlyAttachedCommuneIds.has(commune.id))
                                  .map((commune) => commune.id)}
                              />
                            )}
                          </div>
                          {communeError ? (
                            <p role="alert" className="mt-2 text-sm text-red-700">Could not load communes: {communeError.message}</p>
                          ) : assignedProvinceCommunes.length === 0 ? (
                            <p className="mt-2 text-sm text-slate-500">No subdivisions are assigned to this institution in this province.</p>
                          ) : (
                            <div className="mt-3 overflow-auto">
                              <table className="w-full min-w-[680px] text-left text-sm">
                                <thead className="bg-white text-xs uppercase tracking-wide text-slate-500">
                                  <tr>
                                    {["ID", "Province ID", "Name", "Code", "Country", "Institution scope"].map((heading) => (
                                      <th key={heading} className="border-b border-slate-100 px-3 py-2 font-semibold">{heading}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {assignedProvinceCommunes.map((commune) => (
                                    <tr key={commune.id} className="even:bg-sky-50/60">
                                      <td className="px-3 py-2 text-slate-600">{commune.id}</td>
                                      <td className="px-3 py-2 text-slate-600">{commune.province_id ?? "—"}</td>
                                      <td className="px-3 py-2 font-medium text-slate-800">{commune.nom}</td>
                                      <td className="px-3 py-2 text-slate-600">{commune.code}</td>
                                      <td className="px-3 py-2 text-slate-600">{commune.country_code.trim()}</td>
                                      <td className="px-3 py-2">
                                        <span className={`rounded-full px-2 py-1 text-xs font-medium ${organization.status.toUpperCase() === "SUSPENDED" ? "bg-amber-100 text-amber-800" : "bg-teal-100 text-teal-800"}`}>
                                          {organization.status.toUpperCase() === "SUSPENDED"
                                            ? "Not Direct Assigned"
                                            : "Direct Assigned"}
                                        </span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
                </>
              )}
            </DetailSection>
          </div>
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

function DetailSection({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function InfoField({
  label,
  value,
  icon,
  warning = false,
}: {
  label: string;
  value: string;
  icon?: ReactNode;
  warning?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className={`mt-1 flex min-w-0 items-center gap-1.5 break-words text-sm ${warning ? "font-semibold text-amber-800" : "text-slate-700"}`}>
        {icon}
        {value}
      </dd>
    </div>
  );
}
