"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Building2, Search, X } from "lucide-react";
import { getCountryAdministrativeDivisions, getCountryInstitutions } from "../actions";
import WorldCountryMap from "./world-country-map";

type CountryOption = {
  code: string;
  name: string;
  subdivision_name: string;
  subdivision_level: number;
  subdivision_count: number;
  latitude: number | null;
  longitude: number | null;
};

type Province = {
  id: number;
  code: string;
  name: string;
  countryCode: string;
  hasGeometry: boolean;
  latitude: number | null;
  longitude: number | null;
};

type Subdivision = {
  id: number;
  code: string;
  name: string;
  level: number;
  countryCode: string;
  provinceId: number | null;
  hasGeometry: boolean;
  provinceName: string;
  latitude: number | null;
  longitude: number | null;
};

type Institution = {
  id: string;
  name: string;
  slug: string;
  status: string;
  country_code: string;
  timezone: string;
  currency: string;
};

type MapArea = { code: string; name: string; geometry: unknown };

export default function CountryAdministrativeBrowser({
  countries,
}: {
  countries: CountryOption[];
}) {
  const initialCountry =
    countries.find((country) => country.subdivision_count > 0) ?? countries[0];
  const [countryCode, setCountryCode] = useState(initialCountry?.code.trim() ?? "");
  const [provinces, setProvinces] = useState<Province[]>([]);
  const [subdivisions, setSubdivisions] = useState<Subdivision[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [provinceSearch, setProvinceSearch] = useState("");
  const [institutionsOpen, setInstitutionsOpen] = useState(false);
  const [institutionsLoading, setInstitutionsLoading] = useState(false);
  const [institutionsError, setInstitutionsError] = useState("");
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [mapFeatures, setMapFeatures] = useState<MapArea[]>([]);
  const [subdivisionMapFeatures, setSubdivisionMapFeatures] = useState<MapArea[]>([]);
  const [institutionProvinceCodes, setInstitutionProvinceCodes] = useState<string[]>([]);
  const [institutionSubdivisionCodes, setInstitutionSubdivisionCodes] = useState<string[]>([]);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const registeredCountryCodes = useMemo(
    () => countries.map((country) => country.code.trim()),
    [countries]
  );
  const selectCountry = useCallback((code: string) => {
    setCountryCode(code);
    setProvinceSearch("");
  }, []);
  const selectedCountry = countries.find(
    (country) => country.code.trim() === countryCode
  );
  const filteredProvinces = useMemo(() => {
    const query = provinceSearch.trim().toLocaleLowerCase();
    if (!query) return provinces;
    return provinces.filter((province) =>
      `${province.name} ${province.code} ${province.id}`.toLocaleLowerCase().includes(query)
    );
  }, [provinces, provinceSearch]);

  async function openInstitutions() {
    if (!countryCode) return;
    setInstitutionsOpen(true);
    setInstitutionsLoading(true);
    setInstitutionsError("");
    try {
      const result = await getCountryInstitutions(countryCode);
      if (!result.success) {
        setInstitutionsError(result.message);
        setInstitutions([]);
      } else {
        setInstitutions(result.institutions);
      }
    } catch {
      setInstitutionsError("Could not load this country's institutions.");
      setInstitutions([]);
    } finally {
      setInstitutionsLoading(false);
    }
  }

  useEffect(() => {
    let active = true;

    async function loadCountryData() {
      if (!countryCode) {
        setLoading(false);
        setProvinces([]);
        setSubdivisions([]);
        setMapFeatures([]);
        setSubdivisionMapFeatures([]);
        setInstitutionProvinceCodes([]);
        setInstitutionSubdivisionCodes([]);
        return;
      }

      setLoading(true);
      setError("");
      try {
        const result = await getCountryAdministrativeDivisions(countryCode);
        if (!active) return;
        if (!result.success) {
          setError(result.message);
          setProvinces([]);
          setSubdivisions([]);
          setMapFeatures([]);
          setSubdivisionMapFeatures([]);
          setInstitutionProvinceCodes([]);
          setInstitutionSubdivisionCodes([]);
          return;
        }
        setProvinces(result.provinces);
        setSubdivisions(result.subdivisions);
        setMapFeatures(result.mapFeatures);
        setSubdivisionMapFeatures(result.subdivisionMapFeatures);
        setInstitutionProvinceCodes(result.institutionProvinceCodes);
        setInstitutionSubdivisionCodes(result.institutionSubdivisionCodes);
        setMapUnavailable(result.mapUnavailable);
      } catch {
        if (!active) return;
        setError("Could not load this country's administrative data.");
        setProvinces([]);
        setSubdivisions([]);
        setMapFeatures([]);
        setSubdivisionMapFeatures([]);
        setInstitutionProvinceCodes([]);
        setInstitutionSubdivisionCodes([]);
        setMapUnavailable(true);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadCountryData();
    return () => {
      active = false;
    };
  }, [countryCode]);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-col justify-between gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-end">
        <div>
          <h2 className="font-semibold text-slate-900">Provinces and subdivisions</h2>
          <p className="mt-1 text-sm text-slate-500">
            Choose a country to review its imported administrative areas.
          </p>
        </div>
        <label className="w-full text-sm font-medium text-slate-700 sm:max-w-xs">
          Country
          <select
            value={countryCode}
            onChange={(event) => selectCountry(event.target.value)}
            disabled={countries.length === 0}
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 outline-none focus:border-teal-600 disabled:cursor-wait disabled:bg-slate-100"
          >
            {countries.map((country) => (
              <option key={country.code} value={country.code.trim()}>
                {country.name}
              </option>
            ))}
          </select>
        </label>
      </header>

      {!selectedCountry ? (
        <p className="p-5 text-sm text-slate-500">Add a country to view its subdivisions.</p>
      ) : (
        <div className="space-y-5 p-5">
          <div className="min-w-0">
            <p className="mb-3 text-sm text-slate-600">
              Country centre: {selectedCountry.latitude ?? "—"}, {selectedCountry.longitude ?? "—"}
            </p>
            <WorldCountryMap
              countryCode={selectedCountry.code}
              countryName={selectedCountry.name}
              countryLatitude={selectedCountry.latitude}
              countryLongitude={selectedCountry.longitude}
              features={mapFeatures}
              subdivisionFeatures={subdivisionMapFeatures}
              institutionProvinceCodes={institutionProvinceCodes}
              institutionSubdivisionCodes={institutionSubdivisionCodes}
              registeredCountryCodes={registeredCountryCodes}
              onSelectCountry={selectCountry}
              onSelectProvince={setProvinceSearch}
            />
            {loading && (
              <p role="status" className="mt-2 text-sm text-slate-500">
                Loading administrative areas for {selectedCountry.name}… The globe stays visible.
              </p>
            )}
            {error && (
              <p role="alert" className="mt-2 rounded-lg bg-red-50 p-4 text-sm text-red-800">
                {error}
              </p>
            )}
            {mapUnavailable && mapFeatures.length === 0 && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Province boundaries could not be loaded. The Mapbox globe remains available.
              </p>
            )}
          </div>
          {!loading && !error && (
          <div className="grid min-w-0 gap-5 xl:grid-cols-2">
          <div className="flex min-w-0 flex-wrap items-end gap-3 xl:col-span-2">
            <label className="min-w-56 flex-1 text-sm font-medium text-slate-700 sm:max-w-md">
              Search provinces
              <span className="relative mt-2 block">
                <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={provinceSearch}
                  onChange={(event) => setProvinceSearch(event.target.value)}
                  placeholder="Province name or code"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                />
              </span>
            </label>
            <button
              type="button"
              onClick={openInstitutions}
              className="inline-flex h-[42px] items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-4 text-sm font-semibold text-teal-800 transition hover:border-teal-300 hover:bg-teal-100 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-offset-2"
            >
              <Building2 size={17} />
              Institution
            </button>
          </div>
          <DivisionTable
            title="Provinces"
            count={filteredProvinces.length}
            emptyMessage="No provinces were imported for this country."
            columns={[
              { key: "id", label: "ID" },
              { key: "name", label: "Name" },
              { key: "code", label: "Code" },
              { key: "countryCode", label: "Country" },
              { key: "latitude", label: "Latitude" },
              { key: "longitude", label: "Longitude" },
              { key: "geometry", label: "Geometry" },
            ]}
            rows={filteredProvinces.map((province) => ({
              id: province.id,
              name: province.name,
              code: province.code,
              countryCode: province.countryCode,
              latitude: province.latitude ?? "—",
              longitude: province.longitude ?? "—",
              geometry: province.hasGeometry ? "Stored" : "—",
            }))}
          />
          <DivisionTable
            title={selectedCountry.subdivision_name || "Subdivisions"}
            count={subdivisions.length}
            emptyMessage="No subdivisions were imported for this country."
            columns={[
              { key: "id", label: "ID" },
              { key: "name", label: "Name" },
              { key: "code", label: "Code" },
              { key: "provinceId", label: "Province ID" },
              { key: "provinceName", label: "Province" },
              { key: "countryCode", label: "Country" },
              { key: "latitude", label: "Latitude" },
              { key: "longitude", label: "Longitude" },
            ]}
            rows={subdivisions.map((subdivision) => ({
              id: subdivision.id,
              name: subdivision.name,
              code: subdivision.code,
              provinceId: subdivision.provinceId ?? "—",
              provinceName: subdivision.provinceName,
              countryCode: subdivision.countryCode,
              latitude: subdivision.latitude ?? "—",
              longitude: subdivision.longitude ?? "—",
            }))}
          />
          </div>
          )}
        </div>
      )}
      {institutionsOpen && selectedCountry && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setInstitutionsOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="country-institutions-title"
            className="flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between border-b border-slate-200 p-5 sm:p-6">
              <div>
                <h2 id="country-institutions-title" className="text-lg font-semibold text-slate-900">
                  Institutions in {selectedCountry.name}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {institutions.length} institution{institutions.length === 1 ? "" : "s"} registered
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInstitutionsOpen(false)}
                aria-label="Close institutions"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X size={20} />
              </button>
            </header>
            {institutionsLoading ? (
              <p role="status" className="p-6 text-sm text-slate-500">Loading institutions…</p>
            ) : institutionsError ? (
              <p role="alert" className="m-5 rounded-lg bg-red-50 p-4 text-sm text-red-800">{institutionsError}</p>
            ) : institutions.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">No institutions are registered in this country.</p>
            ) : (
              <div className="overflow-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      {["Institution", "Slug", "Status", "Country", "Timezone", "Currency"].map((heading) => (
                        <th key={heading} className="border-b border-slate-200 px-4 py-3 font-semibold">{heading}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {institutions.map((institution) => (
                      <tr key={institution.id} className="even:bg-sky-50/60">
                        <td className="px-4 py-3 font-medium text-slate-900">{institution.name}</td>
                        <td className="px-4 py-3 text-slate-600">{institution.slug}</td>
                        <td className="px-4 py-3 text-slate-600">{institution.status}</td>
                        <td className="px-4 py-3 text-slate-600">{institution.country_code}</td>
                        <td className="px-4 py-3 text-slate-600">{institution.timezone}</td>
                        <td className="px-4 py-3 text-slate-600">{institution.currency}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <footer className="flex justify-end border-t border-slate-200 p-4">
              <button
                type="button"
                onClick={() => setInstitutionsOpen(false)}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                Close
              </button>
            </footer>
          </section>
        </div>
      )}
    </section>
  );
}

function DivisionTable({
  title,
  count,
  emptyMessage,
  columns,
  rows,
}: {
  title: string;
  count: number;
  emptyMessage: string;
  columns: { key: string; label: string }[];
  rows: { id: number; [key: string]: number | string }[];
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200">
      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-3">
        <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
        <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-slate-600">
          {count}
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="p-4 text-sm text-slate-500">{emptyMessage}</p>
      ) : (
        <div className="max-h-[520px] overflow-auto">
          <table className="w-full min-w-max text-left text-sm">
            <thead className="sticky top-0 bg-white text-xs uppercase tracking-wide text-slate-500">
              <tr>
                {columns.map((column) => (
                  <th key={column.key} className="border-b border-slate-100 px-4 py-3 font-semibold">
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr
                  key={row.id}
                  className={index % 2 === 0 ? "bg-white" : "bg-sky-50/70"}
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className="border-b border-slate-100 px-4 py-2.5 text-slate-700"
                    >
                      {row[column.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
