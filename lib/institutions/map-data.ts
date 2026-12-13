import "server-only";

import {
  buildBoundaryIndex,
  loadCountryMapBoundaries,
  resolveAreaGeometry,
  type BoundaryIndex,
} from "@/lib/geo/boundaries";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { CoverageArea, LocationSource } from "@/lib/institutions/map-types";

type Point = { latitude: number | null; longitude: number | null };

/**
 * Centre of a set of points on the sphere (mean of unit vectors). Unlike an
 * arithmetic mean of lat/lng it is correct across the antimeridian and for
 * widely spread points.
 */
export function sphericalCenter(points: Point[]) {
  const valid = points.filter(
    (point): point is { latitude: number; longitude: number } =>
      point.latitude !== null && point.longitude !== null &&
      Number.isFinite(point.latitude) && Number.isFinite(point.longitude)
  );
  if (valid.length === 0) return null;
  let x = 0, y = 0, z = 0;
  for (const { latitude, longitude } of valid) {
    const lat = (latitude * Math.PI) / 180;
    const lng = (longitude * Math.PI) / 180;
    x += Math.cos(lat) * Math.cos(lng);
    y += Math.cos(lat) * Math.sin(lng);
    z += Math.sin(lat);
  }
  const n = valid.length;
  x /= n; y /= n; z /= n;
  if (Math.hypot(x, y, z) < 1e-9) return valid[0];
  return {
    latitude: (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI,
    longitude: (Math.atan2(y, x) * 180) / Math.PI,
  };
}

function chunk<T>(values: T[], size = 200): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) chunks.push(values.slice(index, index + size));
  return chunks;
}

export type MapOrganization = {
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
  locationSource: LocationSource | null;
  storedLatitude: number | null;
  storedLongitude: number | null;
};

export type MapCountry = {
  code: string;
  name: string;
  currency: string;
  timezone: string;
  subdivision_count: number;
};

/**
 * Lightweight data for the institution map: no polygons, only marker
 * positions. Coverage geometry is loaded separately and on demand.
 */
export async function getInstitutionMapData(): Promise<
  { ok: true; organizations: MapOrganization[]; countries: MapCountry[] } | { ok: false; message: string }
> {
  const supabase = await createClient();
  const [organizationResult, countryResult] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name, slug, country_code, timezone, currency, status, latitude, longitude")
      .order("name"),
    supabase
      .from("countries")
      .select("code, name, currency, timezone, subdivision_count, latitude, longitude")
      .order("name"),
  ]);
  if (organizationResult.error || countryResult.error) {
    return { ok: false, message: "Could not load institution locations." };
  }
  const organizations = organizationResult.data ?? [];
  const countries = countryResult.data ?? [];
  const ids = organizations.map((organization) => organization.id);

  const provinceAssignments: { organization_id: string; province_id: number }[] = [];
  const communeAssignments: { organization_id: string; commune_id: number }[] = [];
  for (const part of chunk(ids)) {
    const [provinces, communes] = await Promise.all([
      supabase.from("organization_provinces").select("organization_id, province_id").in("organization_id", part),
      supabase.from("organization_communes").select("organization_id, commune_id").in("organization_id", part),
    ]);
    if (provinces.error || communes.error) return { ok: false, message: "Could not load institution assignments." };
    provinceAssignments.push(...(provinces.data ?? []));
    communeAssignments.push(...(communes.data ?? []));
  }

  const provincePoints = new Map<number, Point>();
  for (const part of chunk([...new Set(provinceAssignments.map((row) => row.province_id))])) {
    const { data, error } = await supabase.from("provinces").select("id, latitude, longitude").in("id", part);
    if (error) return { ok: false, message: "Could not load province locations." };
    for (const row of data ?? []) provincePoints.set(row.id, row);
  }
  const communePoints = new Map<number, Point>();
  for (const part of chunk([...new Set(communeAssignments.map((row) => row.commune_id))])) {
    const { data, error } = await supabase.from("communes").select("id, latitude, longitude").in("id", part);
    if (error) return { ok: false, message: "Could not load commune locations." };
    for (const row of data ?? []) communePoints.set(row.id, row);
  }

  const group = <T extends { organization_id: string }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const row of rows) map.set(row.organization_id, [...(map.get(row.organization_id) ?? []), row]);
    return map;
  };
  const provincesByOrganization = group(provinceAssignments);
  const communesByOrganization = group(communeAssignments);
  const countryByCode = new Map(countries.map((country) => [country.code.trim(), country]));

  return {
    ok: true,
    countries: countries.map(({ code, name, currency, timezone, subdivision_count }) => ({
      code, name, currency, timezone, subdivision_count,
    })),
    organizations: organizations.map((organization) => {
      let latitude = organization.latitude;
      let longitude = organization.longitude;
      let locationSource: LocationSource | null = latitude !== null && longitude !== null ? "exact" : null;

      if (locationSource === null) {
        const center = sphericalCenter(
          (communesByOrganization.get(organization.id) ?? []).map((row) => communePoints.get(row.commune_id) ?? { latitude: null, longitude: null })
        );
        if (center) {
          ({ latitude, longitude } = center);
          locationSource = "commune";
        }
      }
      if (locationSource === null) {
        const center = sphericalCenter(
          (provincesByOrganization.get(organization.id) ?? []).map((row) => provincePoints.get(row.province_id) ?? { latitude: null, longitude: null })
        );
        if (center) {
          ({ latitude, longitude } = center);
          locationSource = "province";
        }
      }
      const country = countryByCode.get(organization.country_code.trim());
      if (locationSource === null && country?.latitude != null && country.longitude != null) {
        latitude = country.latitude;
        longitude = country.longitude;
        locationSource = "country";
      }

      return {
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        country_code: organization.country_code,
        timezone: organization.timezone,
        currency: organization.currency,
        status: organization.status,
        countryName: country?.name ?? organization.country_code.trim(),
        latitude,
        longitude,
        locationSource,
        storedLatitude: organization.latitude,
        storedLongitude: organization.longitude,
      };
    }),
  };
}

/**
 * Province/commune polygons for the given institutions. Boundaries come from
 * the cached per-country loader, and only assigned areas are returned.
 */
export async function getInstitutionCoverage(
  organizationIds: string[]
): Promise<Record<string, CoverageArea[]>> {
  const admin = createAdminClient();
  const result: Record<string, CoverageArea[]> = Object.fromEntries(organizationIds.map((id) => [id, []]));
  if (organizationIds.length === 0) return result;

  const [orgs, provinceAssignments, communeAssignments] = await Promise.all([
    admin.from("organizations").select("id, country_code").in("id", organizationIds),
    admin.from("organization_provinces").select("organization_id, province_id").in("organization_id", organizationIds),
    admin.from("organization_communes").select("organization_id, commune_id").in("organization_id", organizationIds),
  ]);
  if (orgs.error || provinceAssignments.error || communeAssignments.error) return result;

  const provinceIds = [...new Set((provinceAssignments.data ?? []).map((row) => row.province_id))];
  const communeIds = [...new Set((communeAssignments.data ?? []).map((row) => row.commune_id))];
  type AreaRow = { id: number; code: string; nom: string; country_code: string; geom: unknown; province_id?: number | null };
  const provinceRows = new Map<number, AreaRow>();
  for (const part of chunk(provinceIds)) {
    const { data } = await admin.from("provinces").select("id, code, nom, country_code, geom").in("id", part);
    for (const row of data ?? []) provinceRows.set(row.id, row);
  }
  const communeRows = new Map<number, AreaRow>();
  for (const part of chunk(communeIds)) {
    const { data } = await admin.from("communes").select("id, code, nom, country_code, geom, province_id").in("id", part);
    for (const row of data ?? []) communeRows.set(row.id, row);
  }
  // Commune "parent" names guard against matching a commune to its province polygon.
  const parentIds = [...new Set([...communeRows.values()].map((row) => row.province_id).filter((id): id is number => typeof id === "number"))];
  const parentNames = new Map<number, string>();
  for (const part of chunk(parentIds)) {
    const { data } = await admin.from("provinces").select("id, nom").in("id", part);
    for (const row of data ?? []) parentNames.set(row.id, row.nom);
  }

  const countryCodes = [...new Set((orgs.data ?? []).map((org) => org.country_code.trim()))];
  const { data: countryRows } = await admin
    .from("countries")
    .select("code, name, iso3, subdivision_level")
    .in("code", countryCodes);
  const countryName = new Map((countryRows ?? []).map((country) => [country.code.trim(), country.name]));

  // geoBoundaries is only a fallback: download it only for countries that
  // have an assigned area without a database geometry.
  const needsFallback = new Set(
    [...provinceRows.values(), ...communeRows.values()]
      .filter((row) => !row.geom)
      .map((row) => row.country_code.trim())
  );
  const indexes = new Map<string, { provinces: BoundaryIndex | null; subdivisions: BoundaryIndex | null }>();
  await Promise.all((countryRows ?? []).map(async (country) => {
    const code = country.code.trim();
    if (!country.iso3 || !needsFallback.has(code)) return;
    const boundaries = await loadCountryMapBoundaries(country.iso3.trim(), country.subdivision_level);
    if (!boundaries.ok) return;
    const subdivisionFeatures = boundaries.subdivisionMapFeatures.length
      ? boundaries.subdivisionMapFeatures
      : country.subdivision_level === 1 ? boundaries.mapFeatures : [];
    indexes.set(code, {
      provinces: boundaries.mapFeatures.length ? buildBoundaryIndex(boundaries.mapFeatures) : null,
      subdivisions: subdivisionFeatures.length ? buildBoundaryIndex(subdivisionFeatures) : null,
    });
  }));

  for (const row of provinceAssignments.data ?? []) {
    const province = provinceRows.get(row.province_id);
    if (!province) continue;
    const country = province.country_code.trim();
    const geometry = resolveAreaGeometry(
      { geom: province.geom, code: province.code, name: province.nom },
      indexes.get(country)?.provinces
    );
    if (!geometry) continue;
    result[row.organization_id]?.push({
      id: `province-${row.province_id}`,
      name: province.nom,
      countryName: countryName.get(country) ?? country,
      kind: "province",
      geometry,
    });
  }
  for (const row of communeAssignments.data ?? []) {
    const commune = communeRows.get(row.commune_id);
    if (!commune) continue;
    const country = commune.country_code.trim();
    const geometry = resolveAreaGeometry(
      {
        geom: commune.geom,
        code: commune.code,
        name: commune.nom,
        parentName: commune.province_id ? parentNames.get(commune.province_id) : null,
      },
      indexes.get(country)?.subdivisions
    );
    if (!geometry) continue;
    result[row.organization_id]?.push({
      id: `commune-${row.commune_id}`,
      name: commune.nom,
      countryName: countryName.get(country) ?? country,
      kind: "commune",
      geometry,
    });
  }
  return result;
}
