import PageHeader from "@/components/page-header";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Eye, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import EditOrganizationButton from "./components/edit-organization-button";
import DeleteOrganizationButton from "./components/delete-organization-button";
import OrganizationLocationMap from "./components/organization-location-map";
import { getInstitutionMapData } from "@/lib/institutions/map-data";

type Organization = {
  id: string;
  name: string;
  slug: string;
  country_code: string;
  timezone: string;
  currency: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
  provinceNames: string[];
};

type CountryOption = {
  code: string;
  name: string;
  currency: string;
  timezone: string;
  iso3: string | null;
  subdivision_count: number;
  latitude: number | null;
  longitude: number | null;
};

export default function InstitutionsPage() {
  return (
    <section className="mx-auto max-w-7xl">
      <div className="mb-8">
        <PageHeader
          title="Institutions"
          description="Institutions registered on the Tengeneza platform, where they operate, and who manages them."
          actions={
            <Link
              href="/dashboard/institutions/new"
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-800"
            >
              <Plus size={16} aria-hidden /> New institution
            </Link>
          }
        />
      </div>

      <Suspense fallback={<OrganizationsLoading />}>
        <OrganizationsTable />
      </Suspense>
    </section>
  );
}

async function OrganizationsTable() {
  await connection();
  const supabase = await createClient();
  const [organizationResult, countryResult] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name, slug, country_code, timezone, currency, status, latitude, longitude"),
    supabase
      .from("countries")
      .select("code, name, currency, timezone, iso3, subdivision_count, latitude, longitude")
      .order("name"),
  ]);
  const rawOrganizations = organizationResult.data ?? [];
  const organizations = rawOrganizations as Omit<Organization, "provinceNames">[];
  const countries = (countryResult.data ?? []) as CountryOption[];

  const { data: assignments, error: assignmentError } = rawOrganizations.length
    ? await supabase
        .from("organization_provinces")
        .select("organization_id, province_id")
        .in("organization_id", rawOrganizations.map((organization) => organization.id))
    : { data: [] };
  const provinceIds = [...new Set((assignments ?? []).map((assignment) => assignment.province_id))];
  const { data: provinceRows, error: provinceError } = provinceIds.length
    ? await supabase.from("provinces").select("id, nom, latitude, longitude").in("id", provinceIds)
    : { data: [] };
  const provinceNameById = new Map((provinceRows ?? []).map((province) => [province.id, province.nom]));
  const provinceNamesByOrganization = new Map<string, string[]>();
  for (const assignment of assignments ?? []) {
    const names = provinceNamesByOrganization.get(assignment.organization_id) ?? [];
    const name = provinceNameById.get(assignment.province_id);
    if (name) names.push(name);
    provinceNamesByOrganization.set(assignment.organization_id, names);
  }

  const organizationsWithProvinces: Organization[] = organizations.map((organization) => ({
    ...organization,
    provinceNames: provinceNamesByOrganization.get(organization.id) ?? [],
  }));

  return organizationResult.error ? (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
      Unable to load organizations: {organizationResult.error.message}
    </div>
  ) : countryResult.error ? (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
      Unable to load country options: {countryResult.error.message}. Apply the country migration in Supabase.
    </div>
  ) : assignmentError || provinceError ? (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
      Unable to load institution province assignments: {(assignmentError ?? provinceError)?.message}
    </div>
  ) : (
    <>
      {organizations.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="text-lg font-semibold text-slate-800">No organizations to display</h2>
          <p className="mt-2 text-sm text-slate-500">Your registered institutions will appear here.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-4 font-semibold">Organization</th>
                  <th className="px-5 py-4 font-semibold">Country</th>
                  <th className="px-5 py-4 font-semibold">Provinces</th>
                  <th className="px-5 py-4 font-semibold">Currency</th>
                  <th className="px-5 py-4 font-semibold">Status</th>
                  <th className="px-3 py-4 text-center font-semibold">Edit</th>
                  <th className="px-3 py-4 text-center font-semibold">Delete</th>
                  <th className="px-3 py-4 text-center font-semibold">View</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {organizationsWithProvinces.map((organization) => (
                  <tr key={organization.id}>
                    <td className="px-5 py-4">
                      <p className="font-semibold text-slate-900">{organization.name}</p>
                      <p className="mt-1 text-xs text-slate-500">{organization.slug}</p>
                    </td>
                    <td className="px-5 py-4 text-slate-600">
                      {countries.find(
                        (country) => country.code.trim() === organization.country_code.trim()
                      )?.name ?? organization.country_code.trim()}
                    </td>
                    <td className="px-5 py-4 text-slate-600">
                      {organization.provinceNames.length > 0
                        ? organization.provinceNames.join(", ")
                        : <span className="font-medium text-amber-700">No provinces assigned</span>}
                    </td>
                    <td className="px-5 py-4 text-slate-600">{organization.currency}</td>
                    <td className="px-5 py-4">
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          organization.status.toUpperCase() === "ACTIVE"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {organization.status}
                      </span>
                    </td>
                    <td className="px-3 py-4 text-center">
                      <EditOrganizationButton
                        organization={organization}
                        countries={countries.filter(
                          (country) =>
                            country.subdivision_count > 0 ||
                            country.code.trim() === organization.country_code.trim()
                        )}
                      />
                    </td>
                    <td className="px-3 py-4 text-center">
                      <DeleteOrganizationButton
                        organizationId={organization.id}
                        organizationName={organization.name}
                        canDelete={organization.status.toUpperCase() === "CLOSED"}
                      />
                    </td>
                    <td className="px-3 py-4 text-center">
                      <Link
                        href={`/dashboard/institutions/${organization.id}`}
                        aria-label={`View ${organization.name}`}
                        title="View"
                        className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-blue-50 hover:text-blue-700"
                      >
                        <Eye size={17} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Suspense fallback={<MapLoading />}>
        <InstitutionMapSection />
      </Suspense>
    </>
  );
}

async function InstitutionMapSection() {
  await connection();
  const data = await getInstitutionMapData();
  if (!data.ok) {
    return (
      <div role="alert" className="mt-8 rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        {data.message}
      </div>
    );
  }
  return <OrganizationLocationMap organizations={data.organizations} countries={data.countries} />;
}

function MapLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mt-8 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
    >
      <p className="px-6 py-4 text-sm text-slate-500">Loading institution map...</p>
      <div className="h-[600px] animate-pulse bg-slate-50" />
    </div>
  );
}

function OrganizationsLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      <p className="px-5 py-4 text-sm text-slate-500">Loading institutions...</p>
      <div className="h-12 animate-pulse bg-slate-50" />
      <div className="h-16 animate-pulse border-t border-slate-100" />
      <div className="h-16 animate-pulse border-t border-slate-100" />
    </div>
  );
}
