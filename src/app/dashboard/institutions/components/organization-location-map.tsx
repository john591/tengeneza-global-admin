import EditOrganizationButton from "./edit-organization-button";
import MapboxInstitutionMap from "./mapbox-institution-map";

type OrganizationLocation = {
  id: string;
  name: string;
  slug: string;
  country_code: string;
  timezone: string;
  currency: string;
  status: string;
  countryName: string;
  latitude: number | null;
  longitude: number | null;
  locationSource: "exact" | "commune" | "province" | "country" | null;
  storedLatitude: number | null;
  storedLongitude: number | null;
  coverage: CoverageArea[];
};

type CoverageArea = {
  id: string;
  name: string;
  countryName: string;
  kind: "province" | "commune";
  geometry: unknown;
};

type CountryOption = {
  code: string;
  name: string;
  currency: string;
  timezone: string;
  subdivision_count: number;
};

export default function OrganizationLocationMap({
  organizations,
  countries,
}: {
  organizations: OrganizationLocation[];
  countries: CountryOption[];
}) {
  const located = organizations.filter(
    (organization) =>
      organization.latitude !== null && organization.longitude !== null
  );
  const exact = located.filter((organization) => organization.locationSource === "exact");
  const approximate = located.length - exact.length;
  const missing = organizations.length - located.length;
  const accessToken = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ?? "";

  return (
    <section className="mt-8 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-6 py-5 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-700">
            Institution locations
          </p>
          <h2 className="mt-1 text-xl font-bold text-slate-900">
            Institution map
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Exact institution coordinates are shown when saved. Otherwise, the map uses the center of an assigned commune, province, or country as an approximate location.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="rounded-full bg-teal-50 px-3 py-1.5 font-medium text-teal-800">
            {exact.length} exact
          </span>
          {approximate > 0 && (
            <span className="rounded-full bg-sky-50 px-3 py-1.5 font-medium text-sky-800">
              {approximate} approximate
            </span>
          )}
          {missing > 0 && (
            <span className="rounded-full bg-amber-50 px-3 py-1.5 font-medium text-amber-800">
              {missing} without coordinates
            </span>
          )}
        </div>
      </div>

      {organizations.length === 0 ? (
        <p className="p-8 text-center text-sm text-slate-500">
          Create an institution to see it on the map.
        </p>
      ) : (
        <>
          <div className="p-4 sm:p-6">
            <div className="relative">
              <MapboxInstitutionMap
                accessToken={accessToken}
                institutions={located.map((organization) => ({
                  id: organization.id,
                  name: organization.name,
                  countryName: organization.countryName,
                  latitude: organization.latitude as number,
                  longitude: organization.longitude as number,
                  locationSource: organization.locationSource ?? "country",
                }))}
                coverage={organizations.flatMap((organization) => organization.coverage)}
              />
              {located.length === 0 && accessToken && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm font-medium text-slate-700">
                  No institution or administrative coordinates are available. Generate country and subdivision coordinates in Country Management, or set an exact location below.
                </div>
              )}
            </div>
          </div>

          <div className="overflow-x-auto border-t border-slate-100">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-6 py-3 font-semibold">Institution</th>
                  <th className="px-6 py-3 font-semibold">Country</th>
                  <th className="px-6 py-3 font-semibold">Latitude</th>
                  <th className="px-6 py-3 font-semibold">Longitude</th>
                  <th className="px-6 py-3 font-semibold">Map status</th>
                  <th className="px-6 py-3 text-center font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {organizations.map((organization) => {
                  const hasCoordinates =
                    organization.latitude !== null &&
                    organization.longitude !== null;
                  const isExact = organization.locationSource === "exact";
                  const sourceLabel = {
                    exact: "Exact coordinates",
                    commune: "Approximate · commune center",
                    province: "Approximate · province center",
                    country: "Approximate · country center",
                  } as const;
                  const statusClass = isExact
                    ? "bg-emerald-50 text-emerald-800"
                    : hasCoordinates
                      ? "bg-sky-50 text-sky-800"
                      : "bg-amber-50 text-amber-800";
                  return (
                    <tr key={organization.id}>
                      <td className="px-6 py-3 font-medium text-slate-900">
                        {organization.name}
                      </td>
                      <td className="px-6 py-3 text-slate-600">
                        {organization.countryName}
                      </td>
                      <td className="px-6 py-3 tabular-nums text-slate-600">
                        {organization.latitude ?? "—"}
                      </td>
                      <td className="px-6 py-3 tabular-nums text-slate-600">
                        {organization.longitude ?? "—"}
                      </td>
                      <td className="px-6 py-3">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass}`}
                        >
                          {isExact
                            ? sourceLabel.exact
                            : organization.locationSource
                              ? sourceLabel[organization.locationSource]
                              : "Coordinates needed"}
                        </span>
                      </td>
                      <td className="px-6 py-2 text-center">
                        <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 text-xs font-medium text-slate-700">
                          {isExact ? "Update location" : "Set exact location"}
                          <EditOrganizationButton
                            organization={{
                              ...organization,
                              latitude: organization.storedLatitude,
                              longitude: organization.storedLongitude,
                            }}
                            countries={countries.filter(
                              (country) =>
                                country.subdivision_count > 0 ||
                                country.code.trim() === organization.country_code.trim()
                            )}
                          />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
