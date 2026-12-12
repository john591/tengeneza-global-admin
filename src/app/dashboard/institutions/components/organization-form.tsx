
"use client";
import { createOrganization } from "../actions";
import Link from "next/link";

import { useState } from "react";
import ProvinceMultiSelect from "./province-multi-select";
import CommuneMultiSelect from "./commune-multi-select";

type CountryOption = {
  code: string;
  name: string;
  currency: string;
  timezone: string;
};

export default function OrganizationForm({
  countries,
}: {
  countries: CountryOption[];
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [countryCode, setCountryCode] = useState(countries[0]?.code.trim() ?? "");
  const [provinceIds, setProvinceIds] = useState<number[]>([]);
  const [communeIds, setCommuneIds] = useState<number[]>([]);
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const selectedCountry = countries.find(
    (country) => country.code.trim() === countryCode
  );

  function generateSlug(value: string) {
    return value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("Saving organization...");
    setSaving(true);

    try {
      const result = await createOrganization({
        name,
        slug,
        countryCode,
        provinceIds,
        communeIds,
        latitude: latitude === "" ? null : Number(latitude),
        longitude: longitude === "" ? null : Number(longitude),
      });

      if (!result.success) {
        setMessage(`Error: ${result.message}`);
        return;
      }

      setMessage(
        `Success! ${result.organization?.name} has been registered. Status: ${result.organization?.status ?? "ACTIVE"}.`
      );

      setName("");
      setSlug("");
      setLatitude("");
      setLongitude("");
    } catch {
      setMessage("Error: The organization could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-8">
        <p className="text-sm font-medium text-teal-600">
          INSTITUTION MANAGEMENT
        </p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">
          Create New Organization
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Register a new institution on the Tengeneza platform.
        </p>
      </div>

      {countries.length === 0 ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <p className="font-semibold">
            Import a country&apos;s subdivisions before creating an institution there.
          </p>
          <Link
            href="/dashboard/countries"
            className="mt-3 inline-flex cursor-pointer rounded-lg bg-[#123B50] px-4 py-2.5 font-semibold text-white hover:bg-[#167D83]"
          >
            Open Country Management
          </Link>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="space-y-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:p-8"
        >
        <section>
          <h2 className="mb-5 text-lg font-semibold text-slate-900">
            Institution details
          </h2>

          <div className="grid gap-5 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className="mb-2 block text-sm font-medium text-slate-700">
                Organization name *
              </label>
              <input
                required
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setSlug(generateSlug(event.target.value));
                }}
                placeholder="e.g. City of Kinshasa"
                className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-2 block text-sm font-medium text-slate-700">
                Organization slug *
              </label>
              <input
                required
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                value={slug}
                onChange={(event) =>
                  setSlug(generateSlug(event.target.value))
                }
                placeholder="city-of-kinshasa"
                className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              />
              <p className="mt-2 text-xs text-slate-500">
                Tenant address: {slug || "your-organization"}.core-platform.tengeneza.app
              </p>
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">
                Country *
              </label>

              <select
                required
                value={countryCode}
                onChange={(event) => {
                  setCountryCode(event.target.value);
                  setProvinceIds([]);
                  setCommuneIds([]);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-teal-600"
              >
                <option value="">Select a country</option>
                {countries.map((country) => (
                  <option key={country.code} value={country.code.trim()}>
                    {country.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <ProvinceMultiSelect
                countryCode={countryCode}
                value={provinceIds}
                onChange={(ids) => {
                  setProvinceIds(ids);
                  setCommuneIds([]);
                }}
              />
            </div>
            <div className="md:col-span-2">
              <CommuneMultiSelect
                countryCode={countryCode}
                provinceIds={provinceIds}
                value={communeIds}
                onChange={setCommuneIds}
              />
            </div>

            <label className="text-sm font-medium text-slate-700">
              Latitude *
              <input
                required
                type="number"
                min="-90"
                max="90"
                step="any"
                value={latitude}
                onChange={(event) => setLatitude(event.target.value)}
                placeholder="e.g. -4.325"
                className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 text-sm font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Longitude *
              <input
                required
                type="number"
                min="-180"
                max="180"
                step="any"
                value={longitude}
                onChange={(event) => setLongitude(event.target.value)}
                placeholder="e.g. 15.307"
                className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 text-sm font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              />
            </label>
            <p className="text-xs text-slate-500 md:col-span-2">
              Enter decimal coordinates for the institution&apos;s location. Latitude ranges from -90 to 90; longitude ranges from -180 to 180. The map will place a marker at this point.
            </p>

            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">
                Currency
              </label>
              <input
                value={selectedCountry?.currency ?? ""}
                readOnly
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-700"
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-2 block text-sm font-medium text-slate-700">
                Timezone
              </label>
              <input
                value={selectedCountry?.timezone ?? ""}
                readOnly
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-700"
              />
            </div>
          </div>
        </section>

        <section className="border-t border-slate-100 pt-6">
          <h2 className="text-lg font-semibold text-slate-900">Account status</h2>
          <div className="mt-3 flex items-center gap-3">
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
              ACTIVE
            </span>
            <p className="text-sm text-slate-500">
              The organization will be available immediately after creation.
            </p>
          </div>
        </section>

        {message && (
          <div className="rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
            {message}
          </div>
        )}

        <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => window.history.back()}
            className="rounded-lg border border-slate-300 px-5 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>

          <button
            type="submit"
            disabled={saving || provinceIds.length === 0}
            aria-busy={saving}
            className="rounded-lg bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-wait disabled:opacity-60"
          >
            {saving ? "Saving organization..." : "Create Organization"}
          </button>
        </div>
        </form>
      )}
    </div>
  );
}
