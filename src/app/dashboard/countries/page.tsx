import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import CountryForm from "./components/country-form";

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
  boundary_license: string | null;
  boundary_year: number | null;
};

export default function CountriesPage() {
  return (
    <main className="mx-auto max-w-7xl space-y-8">
      <header>
        <p className="text-sm font-medium text-teal-700">TENGENEZA GLOBAL ADMIN</p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Country Management</h1>
        <p className="mt-2 text-sm text-slate-500">
          Add countries before registering institutions in them. Administrative subdivisions are imported with each country.
        </p>
      </header>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <CountryForm />
        <Suspense fallback={<CountriesLoading />}>
          <CountriesTable />
        </Suspense>
      </div>

      <p className="text-xs text-slate-500">
        Administrative division data: geoBoundaries. Country-level source and license details are recorded with each imported dataset.
      </p>
    </main>
  );
}

async function CountriesTable() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("countries")
    .select(
      "code, iso3, name, currency, timezone, subdivision_name, subdivision_level, subdivision_count, boundary_source, boundary_license, boundary_year"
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
                <th className="px-4 py-3 font-semibold">Currency / timezone</th>
                <th className="px-4 py-3 text-right font-semibold">Divisions</th>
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
                  <td className="px-4 py-3 text-slate-600">
                    <p>{country.currency.trim()}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{country.timezone}</p>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <p className="font-semibold text-slate-900">{country.subdivision_count}</p>
                    <p className="mt-0.5 max-w-32 text-xs text-slate-500">
                      {country.subdivision_name} · ADM{country.subdivision_level}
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
