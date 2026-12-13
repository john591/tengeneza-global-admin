import PageHeader from "@/components/page-header";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import CountryForm from "./components/country-form";
import CountryAdministrativeBrowser from "./components/country-administrative-browser";
import GenerateCountryCoordinatesButton from "./components/generate-country-coordinates-button";
import OchaReimportButton from "./components/ocha-reimport-button";

export const maxDuration = 60;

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
  latitude: number | null;
  longitude: number | null;
};

export default function CountriesPage() {
  return (
    <main className="w-full space-y-8">
      <PageHeader title="Countries" description="Add a country before registering institutions in it. Its provinces and communes are imported with it and define where institutions can operate." />

      <div className="space-y-6">
        <CountryForm />
        <Suspense fallback={<CountriesLoading />}>
          <CountriesContent />
        </Suspense>
      </div>

      <p className="text-xs text-slate-500">
        Administrative division data: OCHA Common Operational Datasets via HDX (CC BY-IGO), or geoBoundaries where OCHA has no data.
        The source and license of each country are recorded with its import and shown in the table above.
      </p>
    </main>
  );
}

async function CountriesContent() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("countries")
    .select(
      "code, iso3, name, currency, timezone, subdivision_name, subdivision_level, subdivision_count, boundary_source, boundary_source_url, boundary_license, boundary_year, latitude, longitude"
    )
    .order("name");
  const countries = (data ?? []) as Country[];

  if (error) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
        Unable to load countries: {error.message}. Apply the country migration in Supabase.
      </div>
    );
  }

  return (
    <>
      <CountryAdministrativeBrowser countries={countries} />
      <CountriesTable countries={countries} />
    </>
  );
}

function CountriesTable({ countries }: { countries: Country[] }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4">
        <h2 className="font-semibold text-slate-900">Countries in the database</h2>
        <p className="mt-1 text-sm text-slate-500">{countries.length} registered</p>
      </div>
      {countries.length === 0 ? (
        <p className="p-6 text-sm text-slate-500">No countries have been added yet.</p>
      ) : (
        <div className="max-h-[680px] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Country</th>
                <th className="px-4 py-3 font-semibold">Currency</th>
                <th className="px-4 py-3 font-semibold">Timezone</th>
                <th className="px-4 py-3 font-semibold">Divisions</th>
                <th className="px-4 py-3 font-semibold">Coordinates</th>
                <th className="px-4 py-3 font-semibold">Source</th>
                <th className="px-4 py-3 font-semibold">Year / license</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {countries.map((country) => (
                <tr key={country.code}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{country.name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {country.code.trim()}{country.iso3 ? ` · ${country.iso3.trim()}` : ""}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{country.currency.trim()}</td>
                  <td className="px-4 py-3 text-slate-600">{country.timezone}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{country.subdivision_count}</p>
                    <p className="mt-0.5 max-w-40 text-xs text-slate-500">
                      {country.subdivision_name} · ADM{country.subdivision_level}
                    </p>
                    {country.iso3 && (
                      <OchaReimportButton countryCode={country.code.trim()} countryName={country.name} />
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <p className="tabular-nums text-slate-700">
                      {country.latitude !== null && country.longitude !== null
                        ? `${country.latitude}, ${country.longitude}`
                        : "Not generated"}
                    </p>
                    <div className="mt-1">
                      <GenerateCountryCoordinatesButton countryCode={country.code.trim()} />
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {country.boundary_source_url ? (
                      <a
                        href={country.boundary_source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-teal-700 underline decoration-teal-200 underline-offset-2 hover:text-teal-900"
                      >
                        {country.boundary_source ?? "Open source"}
                      </a>
                    ) : (
                      country.boundary_source ?? "—"
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    <p>{country.boundary_year ?? "—"}</p>
                    <p className="mt-0.5 max-w-40 text-xs text-slate-500">
                      {country.boundary_license ?? "—"}
                    </p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function CountriesLoading() {
  return <div className="h-64 animate-pulse rounded-2xl bg-slate-200" />;
}
