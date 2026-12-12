"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";

type CountryInput = {
  code: string;
  iso3: string;
  name: string;
  currency: string;
  timezone: string;
};

type GeoBoundaryMetadata = {
  boundaryCanonical?: string;
  boundaryISO?: string;
  boundaryLicense?: string;
  boundaryName?: string;
  boundarySource?: string;
  boundarySourceURL?: string;
  licenseSource?: string;
  boundaryYearRepresented?: string;
  boundaryType?: string;
  gjDownloadURL?: string;
  simplifiedGeometryGeoJSON?: string;
  imagePreview?: string;
};

type GeoBoundaryFeature = {
  properties?: Record<string, unknown>;
  geometry?: {
    type?: string;
    coordinates?: unknown;
  };
};

type GeoBoundaryFile = {
  features?: GeoBoundaryFeature[];
};

type BoundaryLevel = {
  level: number;
  metadata: GeoBoundaryMetadata;
  features: GeoBoundaryFeature[];
};

type Coordinate = { latitude: number; longitude: number };
type RingCentroid = Coordinate & { area: number };

function isPosition(value: unknown): value is number[] {
  return Array.isArray(value) && value.length >= 2 &&
    typeof value[0] === "number" && Number.isFinite(value[0]) &&
    typeof value[1] === "number" && Number.isFinite(value[1]);
}

function centroidOfRing(value: unknown): RingCentroid | null {
  if (!Array.isArray(value)) return null;
  const positions = value.filter(isPosition);
  if (positions.length < 3) return null;

  const unwrapped: [number, number][] = [];
  for (const position of positions) {
    let longitude = position[0];
    const reference = unwrapped.at(-1)?.[0] ?? longitude;
    while (longitude - reference > 180) longitude -= 360;
    while (longitude - reference < -180) longitude += 360;
    unwrapped.push([longitude, position[1]]);
  }

  let twiceArea = 0;
  let longitudeSum = 0;
  let latitudeSum = 0;
  for (let index = 0; index < unwrapped.length; index += 1) {
    const [longitude, latitude] = unwrapped[index];
    const [nextLongitude, nextLatitude] = unwrapped[(index + 1) % unwrapped.length];
    const cross = longitude * nextLatitude - nextLongitude * latitude;
    twiceArea += cross;
    longitudeSum += (longitude + nextLongitude) * cross;
    latitudeSum += (latitude + nextLatitude) * cross;
  }

  const area = Math.abs(twiceArea) / 2;
  if (area > 0.0000001) {
    const longitude = longitudeSum / (3 * twiceArea);
    const latitude = latitudeSum / (3 * twiceArea);
    return {
      latitude,
      longitude: ((longitude + 540) % 360) - 180,
      area,
    };
  }

  return {
    latitude: positions.reduce((sum, position) => sum + position[1], 0) / positions.length,
    longitude: positions.reduce((sum, position) => sum + position[0], 0) / positions.length,
    area: 0,
  };
}

function outerRings(feature: GeoBoundaryFeature): unknown[] {
  const geometry = feature.geometry;
  if (!geometry || !Array.isArray(geometry.coordinates)) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates[0]];
  if (geometry.type === "MultiPolygon") {
    return (geometry.coordinates as unknown[]).flatMap((polygon) =>
      Array.isArray(polygon) ? [polygon[0]] : []
    );
  }
  return [];
}

function centroidOfFeature(feature: GeoBoundaryFeature): RingCentroid | null {
  const parts = outerRings(feature)
    .map(centroidOfRing)
    .filter((part): part is RingCentroid => part !== null);
  if (parts.length === 0) return null;

  const totalArea = parts.reduce((sum, part) => sum + part.area, 0);
  if (totalArea === 0) {
    return {
      latitude: parts.reduce((sum, part) => sum + part.latitude, 0) / parts.length,
      longitude: parts.reduce((sum, part) => sum + part.longitude, 0) / parts.length,
      area: 0,
    };
  }
  return {
    latitude: parts.reduce((sum, part) => sum + part.latitude * part.area, 0) / totalArea,
    longitude: parts.reduce((sum, part) => sum + part.longitude * part.area, 0) / totalArea,
    area: totalArea,
  };
}

function centroidOfFeatures(features: GeoBoundaryFeature[]): Coordinate | null {
  const parts = features
    .map(centroidOfFeature)
    .filter((part): part is RingCentroid => part !== null);
  if (parts.length === 0) return null;
  const totalArea = parts.reduce((sum, part) => sum + part.area, 0);
  if (totalArea === 0) {
    return {
      latitude: parts.reduce((sum, part) => sum + part.latitude, 0) / parts.length,
      longitude: parts.reduce((sum, part) => sum + part.longitude, 0) / parts.length,
    };
  }
  return {
    latitude: parts.reduce((sum, part) => sum + part.latitude * part.area, 0) / totalArea,
    longitude: parts.reduce((sum, part) => sum + part.longitude * part.area, 0) / totalArea,
  };
}

function roundCoordinate(value: number) {
  return Number(value.toFixed(6));
}

function getFeatureName(feature: GeoBoundaryFeature) {
  const properties = feature.properties ?? {};
  const name = properties.shapeName;
  if (typeof name === "string" && name.trim() && name !== "None") {
    return name.trim();
  }

  const fallback = Object.entries(properties).find(
    ([key, value]) => /name$/i.test(key) && typeof value === "string" && value.trim()
  )?.[1];
  return typeof fallback === "string" ? fallback.trim() : "";
}

function getFeatureCode(
  feature: GeoBoundaryFeature,
  iso3: string,
  level: number,
  index: number
) {
  const properties = feature.properties ?? {};
  const id = properties.shapeID;
  if (typeof id === "string" && id.trim()) return id.trim();

  const iso = properties.shapeISO;
  if (typeof iso === "string" && iso.trim()) return `${iso3}-ADM${level}-${iso.trim()}`;
  return `${iso3}-ADM${level}-${index + 1}`;
}

function simplifyGeometryForMap(geometry: GeoBoundaryFeature["geometry"]) {
  if (!geometry || !Array.isArray(geometry.coordinates)) return geometry;
  const simplifyRing = (value: unknown): unknown => {
    if (!Array.isArray(value) || value.length <= 350) return value;
    const stride = Math.ceil((value.length - 1) / 349);
    const points = value.filter((_, index) => index % stride === 0);
    if (points.at(-1) !== value.at(-1)) points.push(value.at(-1));
    return points;
  };
  const simplifyPolygon = (value: unknown): unknown =>
    Array.isArray(value) ? value.map(simplifyRing) : value;

  return {
    type: geometry.type,
    coordinates: geometry.type === "Polygon"
      ? simplifyPolygon(geometry.coordinates)
      : geometry.type === "MultiPolygon"
        ? (geometry.coordinates as unknown[]).map(simplifyPolygon)
        : geometry.coordinates,
  };
}

async function fetchBoundaryLevel(
  iso3: string,
  level: number,
  onMetadata?: (metadata: GeoBoundaryMetadata) => void
): Promise<BoundaryLevel | null> {
  const metadataResponse = await fetch(
    `https://www.geoboundaries.org/api/current/gbOpen/${iso3}/ADM${level}/`,
    { cache: "no-store", signal: AbortSignal.timeout(30000) }
  );
  if (metadataResponse.status === 404) return null;
  if (!metadataResponse.ok) {
    throw new Error(`geoBoundaries metadata request failed for ADM${level}.`);
  }

  const metadata = (await metadataResponse.json()) as GeoBoundaryMetadata;
  if (metadata.boundaryISO !== iso3) {
    throw new Error("geoBoundaries returned data for a different country.");
  }
  onMetadata?.(metadata);
  const downloadUrl =
    metadata.simplifiedGeometryGeoJSON ?? metadata.gjDownloadURL;
  if (!downloadUrl) {
    throw new Error(`geoBoundaries has no download URL for ADM${level}.`);
  }

  const parsedUrl = new URL(downloadUrl);
  if (parsedUrl.protocol !== "https:" || parsedUrl.hostname !== "www.geoboundaries.org") {
    throw new Error("geoBoundaries returned an unsupported download URL.");
  }

  const fileResponse = await fetch(parsedUrl, {
    cache: "no-store",
    signal: AbortSignal.timeout(60000),
  });
  if (!fileResponse.ok) {
    throw new Error(`geoBoundaries data download failed for ADM${level}.`);
  }

  const file = (await fileResponse.json()) as GeoBoundaryFile;
  const features = file.features ?? [];
  if (features.length === 0) {
    throw new Error(`geoBoundaries returned no ADM${level} subdivisions.`);
  }

  return { level, metadata, features };
}

function getBoundaryPreview(metadata: GeoBoundaryMetadata, iso3: string) {
  if (metadata.boundaryISO !== iso3 || !metadata.imagePreview) return null;
  const preview = new URL(metadata.imagePreview);
  return preview.protocol === "https:" && preview.hostname === "www.geoboundaries.org"
    ? preview.toString()
    : null;
}

async function verifySuperuser() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) return false;

  const { data: isSuperuser, error: roleError } = await supabase.rpc(
    "is_active_superuser"
  );
  return !roleError && isSuperuser === true;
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
  const institutionProvinceIds = new Set<number>(assignedProvinceIds);
  for (const communeId of assignedCommuneIds) {
    const provinceId = subdivisionsById.get(communeId)?.province_id;
    if (provinceId !== null && provinceId !== undefined) institutionProvinceIds.add(provinceId);
  }

  const provinceNames = new Map(
    provinces.map((province) => [province.id, province.nom])
  );

  let mapFeatures: { code: string; name: string; geometry: GeoBoundaryFeature["geometry"] }[] = [];
  let subdivisionMapFeatures: { code: string; name: string; geometry: GeoBoundaryFeature["geometry"] }[] = [];
  let mapLevel = 1;
  let mapUnavailable = false;
  let mapPreviewUrl: string | null = null;
  if (country?.iso3) {
    try {
      let boundaries = await fetchBoundaryLevel(country.iso3.trim(), 1, (metadata) => {
        mapPreviewUrl = getBoundaryPreview(metadata, country.iso3!.trim());
      });
      if (!boundaries && country.subdivision_level > 1) {
        mapLevel = country.subdivision_level;
        boundaries = await fetchBoundaryLevel(country.iso3.trim(), mapLevel, (metadata) => {
          mapPreviewUrl = getBoundaryPreview(metadata, country.iso3!.trim());
        });
      }
      if (boundaries) {
        mapLevel = boundaries.level;
        mapFeatures = boundaries.features
          .map((feature, index) => ({
            code: getFeatureCode(feature, country.iso3!.trim(), boundaries!.level, index),
            name: getFeatureName(feature),
            geometry: simplifyGeometryForMap(feature.geometry),
          }))
          .filter((feature) => feature.name && feature.geometry?.coordinates);
      } else {
        mapUnavailable = true;
      }

      // Provinces are drawn from ADM1; draw the commune/subdivision borders
      // from the country's imported administrative level on top of them.
      if (country.subdivision_level > 1) {
        const subdivisionBoundaries = await fetchBoundaryLevel(
          country.iso3.trim(),
          country.subdivision_level
        );
        if (subdivisionBoundaries) {
          subdivisionMapFeatures = subdivisionBoundaries.features
            .map((feature, index) => ({
              code: getFeatureCode(
                feature,
                country.iso3!.trim(),
                subdivisionBoundaries.level,
                index
              ),
              name: getFeatureName(feature),
              geometry: simplifyGeometryForMap(feature.geometry),
            }))
            .filter((feature) => feature.name && feature.geometry?.coordinates);
        }
      }
    } catch {
      mapUnavailable = true;
    }
  } else {
    mapUnavailable = true;
  }

  const provinceGeometryByCode = new Map(
    mapFeatures.map((feature) => [feature.code.trim(), feature.geometry])
  );
  const subdivisionFeaturesForGeometry = subdivisionMapFeatures.length
    ? subdivisionMapFeatures
    : country?.subdivision_level === 1
      ? mapFeatures
      : [];
  const subdivisionGeometryByCode = new Map(
    subdivisionFeaturesForGeometry.map((feature) => [feature.code.trim(), feature.geometry])
  );

  return {
    success: true as const,
    provinces: provinces.map(({ id, code: provinceCode, nom, country_code, geom, latitude, longitude }) => ({
      id,
      code: provinceCode,
      name: nom,
      countryCode: country_code.trim(),
      hasGeometry: Boolean(geom),
      latitude,
      longitude,
      geometry: provinceGeometryByCode.get(provinceCode.trim()) ?? null,
    })),
    institutionProvinceCodes: provinces
      .filter((province) => institutionProvinceIds.has(province.id))
      .map((province) => province.code.trim()),
    institutionProvinceNames: provinces
      .filter((province) => institutionProvinceIds.has(province.id))
      .map((province) => province.nom),
    subdivisions: subdivisions.map((subdivision) => ({
      id: subdivision.id,
      code: subdivision.code,
      name: subdivision.nom,
      countryCode: subdivision.country_code.trim(),
      provinceId: subdivision.province_id,
      level: subdivision.administrative_level,
      hasGeometry: Boolean(subdivision.geom),
      latitude: subdivision.latitude,
      longitude: subdivision.longitude,
      geometry: subdivisionGeometryByCode.get(subdivision.code.trim()) ?? null,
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

export async function createCountry(input: CountryInput) {
  if (!(await verifySuperuser())) {
    return { success: false, message: "Superuser access is required." };
  }

  const code = (input.code ?? "").trim().toUpperCase();
  const iso3 = (input.iso3 ?? "").trim().toUpperCase();
  const name = (input.name ?? "").trim();
  const currency = (input.currency ?? "").trim().toUpperCase();
  const timezone = (input.timezone ?? "").trim();

  if (
    !/^[A-Z]{2}$/.test(code) ||
    !/^[A-Z]{3}$/.test(iso3) ||
    !name || name.length > 120 ||
    !/^[A-Z]{3}$/.test(currency) ||
    !timezone || timezone.length > 80
  ) {
    return { success: false, message: "Enter valid country details." };
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
  } catch {
    return { success: false, message: "Enter a valid IANA timezone." };
  }

  const admin = createAdminClient();
  const { data: existing, error: lookupError } = await admin
    .from("countries")
    .select("code, iso3")
    .eq("code", code)
    .maybeSingle();

  if (lookupError) {
    return { success: false, message: "Could not check the country record." };
  }
  const { count: provinceCount, error: provinceCountError } = await admin
    .from("provinces")
    .select("id", { count: "exact", head: true })
    .eq("country_code", code);
  const { count: communeCount, error: communeCountError } = await admin
    .from("communes")
    .select("id", { count: "exact", head: true })
    .eq("country_code", code);

  if (provinceCountError || communeCountError) {
    return {
      success: false,
      message: "Could not check the country subdivisions. Apply the country migration first.",
    };
  }
  if ((provinceCount ?? 0) > 0 || (communeCount ?? 0) > 0) {
    return {
      success: false,
      message: existing?.iso3
        ? "This country is already registered with its subdivisions."
        : "This country already has administrative subdivisions.",
    };
  }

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
        return {
          success: false,
          message: "No administrative subdivisions are available for this country.",
        };
      }
      subdivisions = level1;
      provinces = null;
    }
  } catch (error) {
    return {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "Could not retrieve this country's administrative subdivisions.",
    };
  }

  const countryCoordinates = centroidOfFeatures(
    provinces?.features.length ? provinces.features : subdivisions.features
  );
  if (!countryCoordinates) {
    return {
      success: false,
      message: "The boundary data has no valid geometry for calculating the country coordinates.",
    };
  }

  const createdCountry = !existing;
  const { error: countryError } = await admin.from("countries").upsert(
    {
      code,
      iso3,
      name,
      currency,
      timezone,
      latitude: roundCoordinate(countryCoordinates.latitude),
      longitude: roundCoordinate(countryCoordinates.longitude),
      subdivision_name:
        subdivisions.metadata.boundaryCanonical ?? "administrative division",
      subdivision_level: subdivisions.level,
      boundary_source: "geoBoundaries",
      boundary_source_url:
        subdivisions.metadata.boundarySourceURL ??
        subdivisions.metadata.licenseSource ??
        "https://www.geoboundaries.org/",
      boundary_license: subdivisions.metadata.boundaryLicense ?? null,
      boundary_year: Number.parseInt(
        subdivisions.metadata.boundaryYearRepresented ?? "",
        10
      ) || null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "code" }
  );

  if (countryError) {
    return { success: false, message: countryError.message };
  }

  try {
    const provinceIdByCode = new Map<string, number>();
    if (provinces) {
      const provinceRows = provinces.features.map((feature, index) => {
        const centroid = centroidOfFeature(feature);
        if (!centroid) {
          throw new Error(`Could not calculate coordinates for province ${getFeatureName(feature) || index + 1}.`);
        }
        return {
          code: getFeatureCode(feature, iso3, 1, index),
          nom: getFeatureName(feature),
          country_code: code,
          latitude: roundCoordinate(centroid.latitude),
          longitude: roundCoordinate(centroid.longitude),
        };
      });
      if (provinceRows.some((province) => !province.nom)) {
        throw new Error("Some province names were missing in the source data.");
      }

      for (let offset = 0; offset < provinceRows.length; offset += 400) {
        const { data, error } = await admin
          .from("provinces")
          .insert(provinceRows.slice(offset, offset + 400))
          .select("id, code");
        if (error || !data) {
          throw new Error(error?.message ?? "Could not save provinces.");
        }
        for (const province of data) provinceIdByCode.set(province.code, province.id);
      }
    }

    const subdivisionRows = subdivisions.features.map((feature, index) => {
      const properties = feature.properties ?? {};
      const parentCode = properties.ADM1_ID;
      const centroid = centroidOfFeature(feature);
      if (!centroid) {
        throw new Error(`Could not calculate coordinates for subdivision ${getFeatureName(feature) || index + 1}.`);
      }
      return {
        province_id:
          typeof parentCode === "string"
            ? provinceIdByCode.get(parentCode) ?? null
            : null,
        country_code: code,
        administrative_level: subdivisions.level,
        code: getFeatureCode(feature, iso3, subdivisions.level, index),
        nom: getFeatureName(feature),
        latitude: roundCoordinate(centroid.latitude),
        longitude: roundCoordinate(centroid.longitude),
      };
    });
    if (subdivisionRows.some((subdivision) => !subdivision.nom)) {
      throw new Error("Some subdivision names were missing in the source data.");
    }

    for (let offset = 0; offset < subdivisionRows.length; offset += 400) {
      const { error } = await admin
        .from("communes")
        .insert(subdivisionRows.slice(offset, offset + 400));
      if (error) throw new Error(error.message);
    }

    const { error: countUpdateError } = await admin
      .from("countries")
      .update({ subdivision_count: subdivisionRows.length })
      .eq("code", code);
    if (countUpdateError) throw new Error(countUpdateError.message);
  } catch (error) {
    await admin.from("communes").delete().eq("country_code", code);
    await admin.from("provinces").delete().eq("country_code", code);
    if (createdCountry) await admin.from("countries").delete().eq("code", code);
    return {
      success: false,
      message:
        error instanceof Error
          ? `${createdCountry ? "Country creation" : "Country update"} could not be completed because subdivision import failed: ${error.message}`
          : "Country subdivisions could not be imported.",
    };
  }

  revalidatePath("/dashboard/countries");
  revalidatePath("/dashboard/institutions/new");

  return {
    success: true,
    message: `${name}: ${subdivisions.features.length} subdivisions imported and country, province, and subdivision centre coordinates saved automatically.`,
  };
}

export async function generateCountryCoordinates(countryCode: string) {
  if (!(await verifySuperuser())) {
    return { success: false, message: "Superuser access is required." };
  }

  const code = countryCode?.trim().toUpperCase() ?? "";
  if (!/^[A-Z]{2}$/.test(code)) {
    return { success: false, message: "Select a valid country." };
  }

  const admin = createAdminClient();
  const { data: country, error: countryError } = await admin
    .from("countries")
    .select("iso3, name")
    .eq("code", code)
    .maybeSingle();
  if (countryError || !country?.iso3) {
    return { success: false, message: "Country not found or its ISO3 code is missing." };
  }

  let level1: BoundaryLevel | null;
  let level2: BoundaryLevel | null;
  try {
    [level1, level2] = await Promise.all([
      fetchBoundaryLevel(country.iso3.trim(), 1),
      fetchBoundaryLevel(country.iso3.trim(), 2),
    ]);
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Could not retrieve country boundaries.",
    };
  }

  const subdivisions = level2 ?? level1;
  if (!subdivisions) {
    return { success: false, message: "No administrative boundaries are available for this country." };
  }
  const countryCenter = centroidOfFeatures(
    level1?.features.length ? level1.features : subdivisions.features
  );
  if (!countryCenter) {
    return { success: false, message: "Could not calculate the country coordinates from its boundaries." };
  }

  const mapCoordinates = (features: GeoBoundaryFeature[], level: number) => {
    return features.map((feature, index) => {
      const centroid = centroidOfFeature(feature);
      if (!centroid) {
        throw new Error(`Could not calculate coordinates for ${getFeatureName(feature) || `ADM${level} area ${index + 1}`}.`);
      }
      return {
        code: getFeatureCode(feature, country.iso3!.trim(), level, index),
        latitude: roundCoordinate(centroid.latitude),
        longitude: roundCoordinate(centroid.longitude),
      };
    });
  };

  let provinceCoordinates: ReturnType<typeof mapCoordinates> = [];
  let subdivisionCoordinates: ReturnType<typeof mapCoordinates>;
  try {
    if (level1 && level2) provinceCoordinates = mapCoordinates(level1.features, 1);
    subdivisionCoordinates = mapCoordinates(subdivisions.features, subdivisions.level);
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Could not calculate subdivision coordinates.",
    };
  }

  const { data, error } = await admin.rpc("apply_country_coordinate_centroids", {
    p_country_code: code,
    p_country_latitude: roundCoordinate(countryCenter.latitude),
    p_country_longitude: roundCoordinate(countryCenter.longitude),
    p_provinces: provinceCoordinates,
    p_communes: subdivisionCoordinates,
  });
  if (error) {
    return {
      success: false,
      message: `Could not save coordinates: ${error.message}. Apply the administrative-coordinates migration in Supabase.`,
    };
  }

  const updated = data as { countries?: number; provinces?: number; communes?: number } | null;
  revalidatePath("/dashboard/countries");
  return {
    success: true,
    message: `${country.name}: saved coordinates for ${updated?.countries ?? 0} country, ${updated?.provinces ?? 0} provinces, and ${updated?.communes ?? 0} subdivisions.`,
  };
}
