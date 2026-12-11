import Link from "next/link";
import { Suspense } from "react";
import { Eye } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import EditOrganizationButton from "./components/edit-organization-button";
import DeleteOrganizationButton from "./components/delete-organization-button";

type Organization = {
  id: string;
  name: string;
  slug: string;
  country_code: string;
  timezone: string;
  currency: string;
  status: string;
};

type CountryOption = {
  code: string;
  name: string;
  currency: string;
  timezone: string;
  iso3: string | null;
  subdivision_count: number;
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
  const supabase = await createClient();
  const [organizationResult, countryResult] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name, slug, country_code, timezone, currency, status"),
    supabase
      .from("countries")
      .select("code, name, currency, timezone, iso3, subdivision_count")
      .order("name"),
  ]);
  const organizations = (organizationResult.data ?? []) as Organization[];
  const countries = (countryResult.data ?? []) as CountryOption[];

  return organizationResult.error ? (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
      Unable to load organizations: {organizationResult.error.message}
    </div>
  ) : countryResult.error ? (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
      Unable to load country options: {countryResult.error.message}. Apply the country migration in Supabase.
    </div>
  ) : organizations.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="text-lg font-semibold text-slate-800">
            No organizations to display
          </h2>
          <p className="mt-2 text-sm text-slate-500">
            Your registered institutions will appear here.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-4 font-semibold">Organization</th>
                  <th className="px-5 py-4 font-semibold">Country</th>
                  <th className="px-5 py-4 font-semibold">Currency</th>
                  <th className="px-5 py-4 font-semibold">Status</th>
                  <th className="px-3 py-4 text-center font-semibold">Edit</th>
                  <th className="px-3 py-4 text-center font-semibold">Delete</th>
                  <th className="px-3 py-4 text-center font-semibold">View</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {organizations.map((organization) => (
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
