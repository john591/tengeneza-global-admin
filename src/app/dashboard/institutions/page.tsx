import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Eye } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import EditOrganizationButton from "./components/edit-organization-button";
import DeleteOrganizationButton from "./components/delete-organization-button";
import OrganizationLocationMap from "./components/organization-location-map";
import { getCountryAdministrativeDivisions } from "../countries/actions";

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
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm font-medium text-teal-700">
            TENGENEZA GLOBAL ADMIN
          </p>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">
            Institution Management
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Manage institutions registered on the Tengeneza platform.
          </p>
        </div>

        <Link
          href="/dashboard/institutions/new"
          className="rounded-lg bg-teal-700 px-5 py-3 text-center text-sm font-semibold text-white hover:bg-teal-800"
        >
          + Create New Organization
        </Link>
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
  const provinceById = new Map((provinceRows ?? []).map((province) => [province.id, province]));
  const provinceNamesByOrganization = new Map<string, string[]>();
  for (const assignment of assignments ?? []) {
    const names = provinceNamesByOrganization.get(assignment.organization_id) ?? [];
    const name = provinceNameById.get(assignment.province_id);
    if (name) names.push(name);
    provinceNamesByOrganization.set(assignment.organization_id, names);
  }

  const organizationIds = rawOrganizations.map((organization) => organization.id);
  const { data: communeAssignments } = organizationIds.length
    ? await supabase
        .from("organization_communes")
        .select("organization_id, commune_id")
        .in("organization_id", organizationIds)
    : { data: [] };
  const communeIds = [...new Set((communeAssignments ?? []).map((assignment) => assignment.commune_id))];
  const { data: communeRows } = communeIds.length
    ? await supabase.from("communes").select("id, latitude, longitude").in("id", communeIds)
    : { data: [] };
  const communeById = new Map((communeRows ?? []).map((commune) => [commune.id, commune]));
  const provinceAssignmentsByOrganization = new Map<string, number[]>();
  for (const assignment of assignments ?? []) {
    const ids = provinceAssignmentsByOrganization.get(assignment.organization_id) ?? [];
    ids.push(assignment.province_id);
    provinceAssignmentsByOrganization.set(assignment.organization_id, ids);
  }
  const communeAssignmentsByOrganization = new Map<string, number[]>();
  for (const assignment of communeAssignments ?? []) {
    const ids = communeAssignmentsByOrganization.get(assignment.organization_id) ?? [];
    ids.push(assignment.commune_id);
    communeAssignmentsByOrganization.set(assignment.organization_id, ids);
  }
  function averagePoint(points: { latitude: number | null; longitude: number | null }[]) {
    const valid = points.filter(
      (point): point is { latitude: number; longitude: number } =>
        point.latitude !== null && point.longitude !== null
    );
    if (valid.length === 0) return null;
    return {
      latitude: valid.reduce((sum, point) => sum + point.latitude, 0) / valid.length,
      longitude: valid.reduce((sum, point) => sum + point.longitude, 0) / valid.length,
    };
  }

  const organizationsWithProvinces: Organization[] = organizations.map((organization) => ({
    ...organization,
    provinceNames: provinceNamesByOrganization.get(organization.id) ?? [],
  }));
  const countryNameByCode = new Map(
    countries.map((country) => [country.code.trim(), country.name])
  );
  const countryCodesForMap = [...new Set(organizations.map((organization) => organization.country_code.trim()))];
  const countryMapData = new Map<string, Awaited<ReturnType<typeof getCountryAdministrativeDivisions>>>();
  await Promise.all(countryCodesForMap.map(async (code) => {
    countryMapData.set(code, await getCountryAdministrativeDivisions(code));
  }));
  const coverageByOrganization = new Map<string, { id: string; name: string; countryName: string; kind: "province" | "commune"; geometry: unknown }[]>();
  for (const organization of organizations) {
    const code = organization.country_code.trim();
    const result = countryMapData.get(code);
    if (!result?.success) continue;
    const provinceIds = new Set(provinceAssignmentsByOrganization.get(organization.id) ?? []);
    const communeIds = new Set(communeAssignmentsByOrganization.get(organization.id) ?? []);
    const areas = [
      ...result.provinces
        .filter((province) => provinceIds.has(province.id) && province.geometry)
        .map((province) => ({
          id: `province-${province.id}`,
          name: province.name,
          countryName: countryNameByCode.get(code) ?? code,
          kind: "province" as const,
          geometry: province.geometry,
        })),
      ...result.subdivisions
        .filter((subdivision) => communeIds.has(subdivision.id) && subdivision.geometry)
        .map((subdivision) => ({
          id: `commune-${subdivision.id}`,
          name: subdivision.name,
          countryName: countryNameByCode.get(code) ?? code,
          kind: "commune" as const,
          geometry: subdivision.geometry,
        })),
    ];
    coverageByOrganization.set(organization.id, areas);
  }
  const mapOrganizations = organizations.map((organization) => {
    let latitude = organization.latitude;
    let longitude = organization.longitude;
    let locationSource: "exact" | "commune" | "province" | "country" | null =
      latitude !== null && longitude !== null ? "exact" : null;

    if (locationSource === null) {
      const communePoint = averagePoint(
        (communeAssignmentsByOrganization.get(organization.id) ?? [])
          .map((id) => communeById.get(id))
          .filter((point): point is NonNullable<typeof point> => Boolean(point))
      );
      if (communePoint) {
        ({ latitude, longitude } = communePoint);
        locationSource = "commune";
      }
    }
    if (locationSource === null) {
      const provincePoint = averagePoint(
        (provinceAssignmentsByOrganization.get(organization.id) ?? [])
          .map((id) => provinceById.get(id))
          .filter((point): point is NonNullable<typeof point> => Boolean(point))
      );
      if (provincePoint) {
        ({ latitude, longitude } = provincePoint);
        locationSource = "province";
      }
    }
    if (locationSource === null) {
      const country = countries.find(
        (option) => option.code.trim() === organization.country_code.trim()
      );
      if (country?.latitude != null && country.longitude != null) {
        latitude = country.latitude;
        longitude = country.longitude;
        locationSource = "country";
      }
    }

    return {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      country_code: organization.country_code,
      timezone: organization.timezone,
      currency: organization.currency,
      status: organization.status,
      countryName:
        countryNameByCode.get(organization.country_code.trim()) ??
        organization.country_code.trim(),
      latitude,
      longitude,
      locationSource,
      coverage: coverageByOrganization.get(organization.id) ?? [],
      storedLatitude: organization.latitude,
      storedLongitude: organization.longitude,
    };
  });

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
      <OrganizationLocationMap
        organizations={mapOrganizations}
        countries={countries}
      />
    </>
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
