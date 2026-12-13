"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, X } from "lucide-react";
import { getOrganizationCommuneIds, getOrganizationProvinceIds } from "../geography-actions";
import { updateOrganization } from "../actions";
import ProvinceMultiSelect from "./province-multi-select";
import CommuneMultiSelect from "./commune-multi-select";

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
};

type CountryOption = {
  code: string;
  name: string;
  currency: string;
  timezone: string;
};

export default function EditOrganizationButton({
  organization,
  countries,
}: {
  organization: Organization;
  countries: CountryOption[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [name, setName] = useState(organization.name);
  const [slug, setSlug] = useState(organization.slug);
  const [countryCode, setCountryCode] = useState(organization.country_code.trim());
  const [status, setStatus] = useState(organization.status.toUpperCase());
  const [latitude, setLatitude] = useState(organization.latitude?.toString() ?? "");
  const [longitude, setLongitude] = useState(organization.longitude?.toString() ?? "");
  const [provinceIds, setProvinceIds] = useState<number[]>([]);
  const [communeIds, setCommuneIds] = useState<number[]>([]);
  const [loadingProvinces, setLoadingProvinces] = useState(false);
  const selectedCountry = countries.find(
    (country) => country.code.trim() === countryCode
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage("");

    try {
      const result = await updateOrganization(organization.id, {
        name,
        slug,
        countryCode,
        provinceIds,
        communeIds,
        latitude: latitude === "" ? null : Number(latitude),
        longitude: longitude === "" ? null : Number(longitude),
        status: status as "PENDING" | "ACTIVE" | "SUSPENDED" | "CLOSED",
      });

      if (!result.success) {
        setMessage(`Error: ${result.message}`);
        return;
      }

      setOpen(false);
      router.refresh();
    } catch {
      setMessage("Unable to save organization changes.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={async () => {
          setMessage("");
          setLoadingProvinces(true);
          setOpen(true);
          const result = await getOrganizationProvinceIds(organization.id);
          setProvinceIds(result.success ? result.provinceIds : []);
          if (!result.success) setMessage(`Error: ${result.message}`);
          const communeResult = await getOrganizationCommuneIds(organization.id);
          setCommuneIds(communeResult.success ? communeResult.communeIds : []);
          if (!communeResult.success) setMessage(`Error: ${communeResult.message}`);
          setLoadingProvinces(false);
        }}
        aria-label={`Edit ${organization.name}`}
        title="Edit"
        className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-teal-50 hover:text-teal-700"
      >
        <Pencil size={17} />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) setOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby={`edit-organization-title-${organization.id}`}
            className="my-auto w-full max-w-2xl rounded-2xl bg-white shadow-2xl"
          >
            <header className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
              <div>
                <h2
                  id={`edit-organization-title-${organization.id}`}
                  className="text-xl font-bold text-slate-900"
                >
                  Edit organization
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Update organization details, map coordinates, and status.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={saving}
                aria-label="Close dialog"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </header>

            <form onSubmit={handleSubmit} className="space-y-5 p-6">
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                  Organization name
                  <input
                    required
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                  />
                </label>
                <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                  Organization slug
                  <input
                    required
                    pattern="[a-z0-9]+(-[a-z0-9]+)*"
                    value={slug}
                    onChange={(event) => setSlug(event.target.value.toLowerCase())}
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Country
                  <select
                    required
                    value={countryCode}
                    onChange={(event) => {
                      setCountryCode(event.target.value);
                      setProvinceIds([]);
                      setCommuneIds([]);
                    }}
                    className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 font-normal outline-none focus:border-teal-600"
                  >
                    {countries.map((country) => (
                      <option key={country.code} value={country.code.trim()}>
                        {country.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="sm:col-span-2">
                  {loadingProvinces ? (
                    <p role="status" className="text-sm text-slate-500">Loading assigned provinces…</p>
                  ) : (
                    <ProvinceMultiSelect
                      countryCode={countryCode}
                      value={provinceIds}
                      onChange={(ids) => {
                        setProvinceIds(ids);
                        setCommuneIds([]);
                      }}
                    />
                  )}
                </div>
                <label className="text-sm font-medium text-slate-700">
                  Latitude
                  <input
                    required
                    type="number"
                    min="-90"
                    max="90"
                    step="any"
                    value={latitude}
                    onChange={(event) => setLatitude(event.target.value)}
                    placeholder="e.g. -4.325"
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 font-normal outline-none focus:border-teal-600"
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Longitude
                  <input
                    required
                    type="number"
                    min="-180"
                    max="180"
                    step="any"
                    value={longitude}
                    onChange={(event) => setLongitude(event.target.value)}
                    placeholder="e.g. 15.307"
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 font-normal outline-none focus:border-teal-600"
                  />
                </label>
                <p className="text-xs text-slate-500 sm:col-span-2">
                  Enter decimal coordinates for the institution&apos;s location. Latitude ranges from -90 to 90; longitude ranges from -180 to 180.
                </p>
                <div className="sm:col-span-2">
                  {loadingProvinces ? (
                    <p role="status" className="text-sm text-slate-500">Loading assigned subdivisions…</p>
                  ) : (
                    <CommuneMultiSelect
                      countryCode={countryCode}
                      provinceIds={provinceIds}
                      value={communeIds}
                      onChange={setCommuneIds}
                    />
                  )}
                </div>
                <label className="text-sm font-medium text-slate-700">
                  Currency
                  <input
                    required
                    minLength={3}
                    maxLength={3}
                    value={selectedCountry?.currency ?? ""}
                    readOnly
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 font-normal outline-none focus:border-teal-600"
                  />
                </label>
                <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                  Timezone
                  <input
                    required
                    value={selectedCountry?.timezone ?? ""}
                    readOnly
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 font-normal outline-none focus:border-teal-600"
                  />
                </label>
                <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                  Status
                  <select
                    value={status}
                    onChange={(event) => setStatus(event.target.value)}
                    className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 outline-none focus:border-teal-600"
                  >
                    {organization.status.toUpperCase() === "CLOSED" ? (
                      <option value="CLOSED">Closed (cannot be reopened)</option>
                    ) : (
                      <>
                        <option value="PENDING">Pending</option>
                        <option value="ACTIVE">Active</option>
                        <option value="SUSPENDED">Suspended</option>
                        <option value="CLOSED">Closed</option>
                      </>
                    )}
                  </select>
                </label>
              </div>

              {message && (
                <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                  {message}
                </p>
              )}

              <div className="flex justify-end gap-3 border-t border-slate-100 pt-5">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  disabled={saving}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || loadingProvinces || (provinceIds.length === 0 && status !== "CLOSED")}
                  className="rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save changes"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
