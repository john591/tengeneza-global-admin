"use server";

import { requireSuperuser } from "@/lib/auth";
import { parseCountryInput, type CountryInput } from "@/lib/countries/validation";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";
import {
  fetchBoundaryLevel,
  getFeatureCode,
  getFeatureName,
  buildBoundaryIndex,
  loadCountryMapBoundaries,
  resolveAreaGeometry,
  type BoundaryLevel,
  type GeoBoundaryFeature,
  type BoundaryIndex,
  type MapBoundaryFeature,
} from "@/lib/geo/boundaries";
import {
  centroidOfFeature,
  centroidOfFeatures,
  findParentArea,
  roundCoordinate,
  type Coordinate,
} from "@/lib/geo/geometry";


/** Returns the acting Global Admin's user id, or null when not authorized. */
async function verifySuperuser() {
  const auth = await requireSuperuser();
  return auth.ok ? auth.user.id : null;
}

export async function getCountryAdministrativeDivisions(countryCode: string) {
  if (!(await verifySuperuser())) {
    return { success: false as const, message: "Superuser access is required." };
  }

  const code = countryCode?.trim().toUpperCase() ?? "";
  if (!/^[A-Z]{2}$/.test(code)) {
    return { success: false as const, message: "Select a valid country." };
  }

  const admin = createAdminClient();
  const { data: country } = await admin
    .from("countries")
    .select("iso3, subdivision_level, latitude, longitude")
    .eq("code", code)
    .maybeSingle();
  const pageSize = 1000;
  const provinces: { id: number; code: string; nom: string; country_code: string; geom: unknown; latitude: number | null; longitude: number | null }[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin
      .from("provinces")
      .select("id, code, nom, country_code, geom, latitude, longitude")
      .eq("country_code", code)
      .order("nom")
      .range(offset, offset + pageSize - 1);
    if (error) {
      return { success: false as const, message: "Could not load provinces." };
    }
    provinces.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  const subdivisions: {
    id: number;
    code: string;
    nom: string;
    country_code: string;
    province_id: number | null;
    administrative_level: number;
    geom: unknown;
    latitude: number | null;
    longitude: number | null;
  }[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin
      .from("communes")
      .select("id, code, nom, country_code, province_id, administrative_level, geom, latitude, longitude")
      .eq("country_code", code)
      .order("nom")
      .range(offset, offset + pageSize - 1);
    if (error) {
      return { success: false as const, message: "Could not load subdivisions." };
    }
    subdivisions.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  const { data: countryOrganizations, error: organizationsError } = await admin
    .from("organizations")
    .select("id")
    .eq("country_code", code);
  if (organizationsError) {
    return { success: false as const, message: "Could not load this country's institution assignments." };
  }
  const organizationIds = (countryOrganizations ?? []).map((organization) => organization.id);
  let assignedProvinceIds: number[] = [];
  let assignedCommuneIds: number[] = [];
  if (organizationIds.length) {
    const [provinceAssignmentsResult, communeAssignmentsResult] = await Promise.all([
      admin
        .from("organization_provinces")
        .select("province_id")
        .in("organization_id", organizationIds),
      admin
        .from("organization_communes")
        .select("commune_id")
        .in("organization_id", organizationIds),
    ]);
    if (provinceAssignmentsResult.error || communeAssignmentsResult.error) {
      return {
        success: false as const,
        message: "Could not load institution province and subdivision assignments.",
      };
    }
    assignedProvinceIds = (provinceAssignmentsResult.data ?? []).map((assignment) => assignment.province_id);
    assignedCommuneIds = (communeAssignmentsResult.data ?? []).map((assignment) => assignment.commune_id);
  }
  const subdivisionsById = new Map(subdivisions.map((subdivision) => [subdivision.id, subdivision]));
  const assignedCommuneIdSet = new Set(assignedCommuneIds);
  const institutionProvinceIds = new Set<number>(assignedProvinceIds);
  for (const communeId of assignedCommuneIds) {
    const provinceId = subdivisionsById.get(communeId)?.province_id;
    if (provinceId !== null && provinceId !== undefined) institutionProvinceIds.add(provinceId);
  }

  const provinceNames = new Map(
    provinces.map((province) => [province.id, province.nom])
  );

  // Geometry comes from the database first; geoBoundaries is only downloaded
  // (and cached) when some imported area has no stored geometry.
  const needsFallback = [...provinces, ...subdivisions].some((area) => !area.geom);
  let mapUnavailable = false;
  let mapPreviewUrl: string | null = null;
  let mapLevel = country?.subdivision_level ?? 1;
  let provinceIndex: BoundaryIndex | null = null;
  let subdivisionIndex: BoundaryIndex | null = null;
  if (needsFallback && country?.iso3) {
    const boundaries = await loadCountryMapBoundaries(country.iso3.trim(), country.subdivision_level);
    if (boundaries.ok) {
      mapPreviewUrl = boundaries.mapPreviewUrl;
      mapLevel = boundaries.mapLevel;
      provinceIndex = boundaries.mapFeatures.length ? buildBoundaryIndex(boundaries.mapFeatures) : null;
      const fallbackSubdivisions = boundaries.subdivisionMapFeatures.length
        ? boundaries.subdivisionMapFeatures
        : country.subdivision_level === 1 ? boundaries.mapFeatures : [];
      subdivisionIndex = fallbackSubdivisions.length ? buildBoundaryIndex(fallbackSubdivisions) : null;
    } else {
      mapUnavailable = true;
    }
  }

  const provinceAreas = provinces.map((province) => ({
    province,
    geometry: resolveAreaGeometry({ geom: province.geom, code: province.code, name: province.nom }, provinceIndex),
  }));
  const subdivisionAreas = subdivisions.map((subdivision) => ({
    subdivision,
    geometry: resolveAreaGeometry(
      {
        geom: subdivision.geom,
        code: subdivision.code,
        name: subdivision.nom,
        parentName: subdivision.province_id ? provinceNames.get(subdivision.province_id) : null,
      },
      subdivisionIndex
    ),
  }));
  const toMapArea = (code: string, name: string, geometry: MapBoundaryFeature["geometry"] | null) =>
    geometry ? [{ code: code.trim(), name, geometry }] : [];
  const provinceMapAreas = provinceAreas.flatMap(({ province, geometry }) => toMapArea(province.code, province.nom, geometry));
  const subdivisionMapAreas = subdivisionAreas.flatMap(({ subdivision, geometry }) => toMapArea(subdivision.code, subdivision.nom, geometry));
  // Countries imported at ADM1 only have no provinces: their subdivisions are the first level.
  const mapFeatures = provinceMapAreas.length ? provinceMapAreas : subdivisionMapAreas;
  const subdivisionMapFeatures = provinceMapAreas.length ? subdivisionMapAreas : [];
  if (mapFeatures.length === 0) mapUnavailable = true;

  return {
    success: true as const,
    provinces: provinceAreas.map(({ province, geometry }) => ({
      id: province.id,
      code: province.code,
      name: province.nom,
      countryCode: province.country_code.trim(),
      hasGeometry: Boolean(geometry),
      latitude: province.latitude,
      longitude: province.longitude,
    })),
    // Codes match the map feature codes above (both are the database codes).
    institutionProvinceCodes: provinces
      .filter((province) => institutionProvinceIds.has(province.id))
      .map((province) => province.code.trim()),
    institutionProvinceNames: provinces
      .filter((province) => institutionProvinceIds.has(province.id))
      .map((province) => province.nom),
    institutionSubdivisionCodes: subdivisions
      .filter((subdivision) => assignedCommuneIdSet.has(subdivision.id))
      .map((subdivision) => subdivision.code.trim()),
    subdivisions: subdivisionAreas.map(({ subdivision, geometry }) => ({
      id: subdivision.id,
      code: subdivision.code,
      name: subdivision.nom,
      countryCode: subdivision.country_code.trim(),
      provinceId: subdivision.province_id,
      level: subdivision.administrative_level,
      hasGeometry: Boolean(geometry),
      latitude: subdivision.latitude,
      longitude: subdivision.longitude,
      provinceName: subdivision.province_id
        ? provinceNames.get(subdivision.province_id) ?? "—"
        : "—",
    })),
    mapFeatures,
    subdivisionMapFeatures,
    mapLevel,
    mapUnavailable,
    mapPreviewUrl,
  };
}

export async function getCountryInstitutions(countryCode: string) {
  if (!(await verifySuperuser())) {
    return { success: false as const, message: "Superuser access is required." };
  }

  const code = countryCode?.trim().toUpperCase() ?? "";
  if (!/^[A-Z]{2}$/.test(code)) {
    return { success: false as const, message: "Select a valid country." };
  }

  const admin = createAdminClient();
  const institutions: {
    id: string;
    name: string;
    slug: string;
    status: string;
    country_code: string;
    timezone: string;
    currency: string;
  }[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin
      .from("organizations")
      .select("id, name, slug, status, country_code, timezone, currency")
      .eq("country_code", code)
      .order("name")
      .range(offset, offset + pageSize - 1);

    if (error) {
      return { success: false as const, message: "Could not load this country's institutions." };
    }
    institutions.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  return {
    success: true as const,
    institutions: institutions.map((institution) => ({
      ...institution,
      country_code: institution.country_code.trim(),
      currency: institution.currency.trim(),
    })),
  };
}

const COUNTRY_ERROR_MESSAGES: Record<string, string> = {
  COUNTRY_INVALID: "Enter valid country details.",
  COUNTRY_ALREADY_IMPORTED: "This country already has administrative subdivisions.",
  COUNTRY_NOT_FOUND: "Country not found.",
};

function countryErrorMessage(error: { code?: string; message: string }, fallback: string) {
  if (error.code === "42501") return "Superuser access is required.";
  for (const [code, message] of Object.entries(COUNTRY_ERROR_MESSAGES)) {
    if (error.message.includes(code)) return message;
  }
  console.error("Country operation failed:", error.code, error.message);
  return fallback;
}

type AreaWithShape<T> = T & {
  geometry: GeoBoundaryFeature["geometry"] | null;
  center: Coordinate | null;
};

export async function createCountry(input: CountryInput) {
  const auth = await requireSuperuser();
  if (!auth.ok) return { success: false, message: "Superuser access is required." };

  const parsed = parseCountryInput(input);
  if (!parsed.ok) return { success: false, message: parsed.message };
  const { code, iso3, name, currency, timezone } = parsed.value;

  let subdivisions: BoundaryLevel;
  let provinces: BoundaryLevel | null;
  try {
    const [level2, level1] = await Promise.all([
      fetchBoundaryLevel(iso3, 2),
      fetchBoundaryLevel(iso3, 1),
    ]);
    if (level2) {
      subdivisions = level2;
      provinces = level1;
    } else {
      if (!level1) {
        return { success: false, message: "No administrative subdivisions are available for this country." };
      }
      subdivisions = level1;
      provinces = null;
    }
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Could not retrieve this country's administrative subdivisions.",
    };
  }

  const countryCoordinates = centroidOfFeatures(
    provinces?.features.length ? provinces.features : subdivisions.features
  );
  if (!countryCoordinates) {
    return { success: false, message: "The boundary data has no valid geometry for calculating the country coordinates." };
  }

  let provinceRows: { code: string; nom: string; latitude: number; longitude: number }[];
  let subdivisionRows: {
    code: string;
    nom: string;
    administrative_level: number;
    latitude: number;
    longitude: number;
    province_code: string | null;
  }[];
  try {
    const provinceAreas: AreaWithShape<{ code: string; nom: string }>[] = (provinces?.features ?? []).map((feature, index) => {
      const centroid = centroidOfFeature(feature);
      if (!centroid) throw new Error(`Could not calculate coordinates for province ${getFeatureName(feature) || index + 1}.`);
      return {
        code: getFeatureCode(feature, iso3, 1, index),
        nom: getFeatureName(feature),
        geometry: feature.geometry ?? null,
        center: centroid,
      };
    });
    if (provinceAreas.some((province) => !province.nom)) {
      throw new Error("Some province names were missing in the source data.");
    }
    const provinceCodes = new Set(provinceAreas.map((province) => province.code));
    provinceRows = provinceAreas.map(({ code: provinceCode, nom, center }) => ({
      code: provinceCode,
      nom,
      latitude: roundCoordinate(center!.latitude),
      longitude: roundCoordinate(center!.longitude),
    }));

    subdivisionRows = subdivisions.features.map((feature, index) => {
      const centroid = centroidOfFeature(feature);
      if (!centroid) {
        throw new Error(`Could not calculate coordinates for subdivision ${getFeatureName(feature) || index + 1}.`);
      }
      // geoBoundaries rarely carries a parent id: fall back to the province
      // whose polygon contains the subdivision centre.
      const parentCode = feature.properties?.ADM1_ID;
      const provinceCode = typeof parentCode === "string" && provinceCodes.has(parentCode)
        ? parentCode
        : provinceAreas.length ? findParentArea(centroid, provinceAreas)?.code ?? null : null;
      return {
        code: getFeatureCode(feature, iso3, subdivisions.level, index),
        nom: getFeatureName(feature),
        administrative_level: subdivisions.level,
        latitude: roundCoordinate(centroid.latitude),
        longitude: roundCoordinate(centroid.longitude),
        province_code: provinceCode,
      };
    });
    if (subdivisionRows.some((subdivision) => !subdivision.nom)) {
      throw new Error("Some subdivision names were missing in the source data.");
    }
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Country subdivisions could not be prepared.",
    };
  }

  // One transaction: country, provinces and subdivisions are saved together or not at all.
  const { data, error } = await auth.supabase.rpc("import_country_subdivisions", {
    p_country: {
      code,
      iso3,
      name,
      currency,
      timezone,
      latitude: roundCoordinate(countryCoordinates.latitude),
      longitude: roundCoordinate(countryCoordinates.longitude),
      subdivision_name: subdivisions.metadata.boundaryCanonical ?? "administrative division",
      subdivision_level: subdivisions.level,
      boundary_source: "geoBoundaries",
      boundary_source_url:
        subdivisions.metadata.boundarySourceURL ??
        subdivisions.metadata.licenseSource ??
        "https://www.geoboundaries.org/",
      boundary_license: subdivisions.metadata.boundaryLicense ?? null,
      boundary_year: Number.parseInt(subdivisions.metadata.boundaryYearRepresented ?? "", 10) || null,
    },
    p_provinces: provinceRows,
    p_communes: subdivisionRows,
  });
  if (error) {
    return { success: false, message: countryErrorMessage(error, "The country could not be imported. Nothing was saved.") };
  }

  const imported = data as { provinces?: number; communes?: number; linked?: number } | null;
  revalidatePath("/dashboard/countries");
  revalidatePath("/dashboard/institutions/new");
  return {
    success: true,
    message: `${name}: ${imported?.communes ?? subdivisionRows.length} subdivisions and ${imported?.provinces ?? provinceRows.length} provinces imported` +
      (provinceRows.length ? `, ${imported?.linked ?? 0} subdivisions linked to their province.` : "."),
  };
}

async function loadCountryAreas<T>(
  table: "provinces" | "communes",
  columns: string,
  countryCode: string
): Promise<T[] | null> {
  const admin = createAdminClient();
  const rows: T[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin
      .from(table)
      .select(columns)
      .eq("country_code", countryCode)
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error) return null;
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

/**
 * Recalculates country, province and subdivision centres and links
 * subdivisions that have no province yet. Works for countries imported from
 * geoBoundaries (matched by id) and for countries whose areas carry their own
 * geometry and ISO codes (e.g. "CD-KN"), which previously never matched.
 */
export async function generateCountryCoordinates(countryCode: string) {
  const auth = await requireSuperuser();
  if (!auth.ok) return { success: false, message: "Superuser access is required." };

  const code = countryCode?.trim().toUpperCase() ?? "";
  if (!/^[A-Z]{2}$/.test(code)) return { success: false, message: "Select a valid country." };

  const admin = createAdminClient(auth.user.id);
  const { data: country, error: countryError } = await admin
    .from("countries")
    .select("iso3, name, subdivision_level")
    .eq("code", code)
    .maybeSingle();
  if (countryError || !country) return { success: false, message: "Country not found." };

  type ProvinceRow = { id: number; code: string; nom: string; geom: unknown };
  type CommuneRow = ProvinceRow & { province_id: number | null };
  const [provinces, communes] = await Promise.all([
    loadCountryAreas<ProvinceRow>("provinces", "id, code, nom, geom", code),
    loadCountryAreas<CommuneRow>("communes", "id, code, nom, geom, province_id", code),
  ]);
  if (!provinces || !communes) return { success: false, message: "Could not load this country's administrative areas." };

  let provinceIndex: BoundaryIndex | null = null;
  let subdivisionIndex: BoundaryIndex | null = null;
  if ([...provinces, ...communes].some((area) => !area.geom)) {
    if (!country.iso3) return { success: false, message: "This country has no ISO3 code to download its boundaries." };
    const boundaries = await loadCountryMapBoundaries(country.iso3.trim(), country.subdivision_level);
    if (!boundaries.ok) return { success: false, message: "Could not retrieve this country's boundaries. Please retry." };
    provinceIndex = boundaries.mapFeatures.length ? buildBoundaryIndex(boundaries.mapFeatures) : null;
    const fallbackSubdivisions = boundaries.subdivisionMapFeatures.length
      ? boundaries.subdivisionMapFeatures
      : country.subdivision_level === 1 ? boundaries.mapFeatures : [];
    subdivisionIndex = fallbackSubdivisions.length ? buildBoundaryIndex(fallbackSubdivisions) : null;
  }

  const withShape = <T extends { geometry: GeoBoundaryFeature["geometry"] | null }>(area: T) => ({
    ...area,
    center: area.geometry ? centroidOfFeature({ geometry: area.geometry }) : null,
  });
  const provinceAreas = provinces.map((province) => withShape({
    id: province.id,
    geometry: resolveAreaGeometry({ geom: province.geom, code: province.code, name: province.nom }, provinceIndex),
  }));
  const provinceNameById = new Map(provinces.map((province) => [province.id, province.nom]));
  const communeAreas = communes.map((commune) => withShape({
    id: commune.id,
    provinceId: commune.province_id,
    geometry: resolveAreaGeometry(
      {
        geom: commune.geom,
        code: commune.code,
        name: commune.nom,
        parentName: commune.province_id ? provinceNameById.get(commune.province_id) : null,
      },
      subdivisionIndex
    ),
  }));

  const shaped = (areas: { geometry: GeoBoundaryFeature["geometry"] | null }[]) =>
    areas.filter((area) => area.geometry).map((area) => ({ geometry: area.geometry! }));
  const countryCenter = centroidOfFeatures(shaped(provinceAreas)) ?? centroidOfFeatures(shaped(communeAreas));
  if (!countryCenter) {
    return { success: false, message: "No geometry is available to calculate this country's coordinates." };
  }

  const parentCandidates = provinceAreas.filter((province) => province.geometry || province.center);
  const { data, error } = await auth.supabase.rpc("refresh_country_administrative_data", {
    p_country_code: code,
    p_country_latitude: roundCoordinate(countryCenter.latitude),
    p_country_longitude: roundCoordinate(countryCenter.longitude),
    p_provinces: provinceAreas.flatMap((province) => province.center
      ? [{ id: province.id, latitude: roundCoordinate(province.center.latitude), longitude: roundCoordinate(province.center.longitude) }]
      : []),
    p_communes: communeAreas.flatMap((commune) => commune.center
      ? [{
          id: commune.id,
          latitude: roundCoordinate(commune.center.latitude),
          longitude: roundCoordinate(commune.center.longitude),
          province_id: commune.provinceId ?? (parentCandidates.length ? findParentArea(commune.center, parentCandidates)?.id ?? null : null),
        }]
      : []),
  });
  if (error) {
    return { success: false, message: countryErrorMessage(error, "Could not save the coordinates. Nothing was changed.") };
  }

  const updated = data as { provinces?: number; communes?: number; linked?: number } | null;
  const missing = provinceAreas.filter((area) => !area.center).length + communeAreas.filter((area) => !area.center).length;
  revalidatePath("/dashboard/countries");
  revalidatePath("/dashboard/institutions");
  return {
    success: true,
    message: `${country.name}: updated ${updated?.provinces ?? 0} provinces and ${updated?.communes ?? 0} subdivisions` +
      (updated?.linked ? `, linked ${updated.linked} subdivisions to their province` : "") +
      (missing ? `; ${missing} area(s) have no geometry and were left unchanged.` : "."),
  };
}
