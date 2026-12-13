import { cacheLife } from "next/cache";

export type GeoBoundaryMetadata = {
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

export type GeoBoundaryFeature = {
  properties?: Record<string, unknown>;
  geometry?: {
    type?: string;
    coordinates?: unknown;
  };
};

export type GeoBoundaryFile = {
  features?: GeoBoundaryFeature[];
};

export type BoundaryLevel = {
  level: number;
  metadata: GeoBoundaryMetadata;
  features: GeoBoundaryFeature[];
};

export function getFeatureName(feature: GeoBoundaryFeature) {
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

export function getFeatureCode(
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

export function simplifyGeometryForMap(geometry: GeoBoundaryFeature["geometry"]) {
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

export async function fetchBoundaryLevel(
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

export function getBoundaryPreview(metadata: GeoBoundaryMetadata, iso3: string) {
  if (metadata.boundaryISO !== iso3 || !metadata.imagePreview) return null;
  const preview = new URL(metadata.imagePreview);
  return preview.protocol === "https:" && preview.hostname === "www.geoboundaries.org"
    ? preview.toString()
    : null;
}


export type MapBoundaryFeature = {
  code: string;
  /** ISO 3166-2 code from geoBoundaries (shapeISO), e.g. "CD-KN"; empty when absent. */
  iso: string;
  name: string;
  geometry: GeoBoundaryFeature["geometry"];
};

function featureIso(feature: GeoBoundaryFeature) {
  const iso = feature.properties?.shapeISO;
  return typeof iso === "string" ? iso.trim() : "";
}

export function normalizeAreaName(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Lookup tables to find a boundary feature by geoBoundaries id, ISO code or (unique) name. */
export function buildBoundaryIndex(features: MapBoundaryFeature[]) {
  const byCode = new Map<string, MapBoundaryFeature["geometry"]>();
  const byIso = new Map<string, MapBoundaryFeature["geometry"]>();
  const byName = new Map<string, MapBoundaryFeature["geometry"] | null>();
  for (const feature of features) {
    byCode.set(feature.code.trim(), feature.geometry);
    if (feature.iso) byIso.set(feature.iso.toUpperCase(), feature.geometry);
    const name = normalizeAreaName(feature.name);
    // A name shared by several features is ambiguous: never match on it.
    if (name) byName.set(name, byName.has(name) ? null : feature.geometry);
  }
  return { byCode, byIso, byName };
}
export type BoundaryIndex = ReturnType<typeof buildBoundaryIndex>;

/**
 * Geometry for an imported province/commune. The database geometry (PostGIS
 * `geom`, served as GeoJSON) is authoritative; geoBoundaries is a fallback,
 * matched by its id, then ISO code, then unique name. Imported codes such as
 * "CD-KN" are ISO codes, not geoBoundaries ids, so id-only matching failed.
 * `parentName` prevents a commune that shares its province's name (the
 * "Kinshasa" commune) from being drawn with the whole province polygon.
 */
export function resolveAreaGeometry(
  area: { geom?: unknown; code: string; name: string; parentName?: string | null },
  index: BoundaryIndex | null | undefined
): GeoBoundaryFeature["geometry"] | null {
  if (area.geom && typeof area.geom === "object") {
    const { type, coordinates } = area.geom as { type?: string; coordinates?: unknown };
    if ((type === "Polygon" || type === "MultiPolygon") && Array.isArray(coordinates)) {
      return simplifyGeometryForMap({ type, coordinates });
    }
  }
  if (!index) return null;
  const code = area.code.trim();
  const fromCode = index.byCode.get(code) ?? index.byIso.get(code.toUpperCase());
  if (fromCode) return fromCode;
  const name = normalizeAreaName(area.name);
  if (!name || (area.parentName && normalizeAreaName(area.parentName) === name)) return null;
  return index.byName.get(name) ?? null;
}

export type CountryMapBoundaries =
  | {
      ok: true;
      mapFeatures: MapBoundaryFeature[];
      subdivisionMapFeatures: MapBoundaryFeature[];
      mapLevel: number;
      mapPreviewUrl: string | null;
      mapUnavailable: boolean;
    }
  | { ok: false };

/**
 * Downloads and simplifies a country's boundaries from geoBoundaries.
 * The result is cached for days: boundaries rarely change and the files are
 * large, so repeating the download on every page view was the main cost of
 * the institutions page. A transient failure is cached only for seconds.
 */
export async function loadCountryMapBoundaries(
  iso3: string,
  subdivisionLevel: number
): Promise<CountryMapBoundaries> {
  "use cache";

  let mapFeatures: MapBoundaryFeature[] = [];
  let subdivisionMapFeatures: MapBoundaryFeature[] = [];
  let mapLevel = 1;
  let mapPreviewUrl: string | null = null;
  let mapUnavailable = false;

  try {
    let boundaries = await fetchBoundaryLevel(iso3, 1, (metadata) => {
      mapPreviewUrl = getBoundaryPreview(metadata, iso3);
    });
    if (!boundaries && subdivisionLevel > 1) {
      mapLevel = subdivisionLevel;
      boundaries = await fetchBoundaryLevel(iso3, mapLevel, (metadata) => {
        mapPreviewUrl = getBoundaryPreview(metadata, iso3);
      });
    }
    if (boundaries) {
      const resolved = boundaries;
      mapLevel = resolved.level;
      mapFeatures = resolved.features
        .map((feature, index) => ({
          code: getFeatureCode(feature, iso3, resolved.level, index),
          iso: featureIso(feature),
          name: getFeatureName(feature),
          geometry: simplifyGeometryForMap(feature.geometry),
        }))
        .filter((feature) => feature.name && feature.geometry?.coordinates);
    } else {
      mapUnavailable = true;
    }

    // Provinces are drawn from ADM1; commune/subdivision borders come from the
    // country's imported administrative level.
    if (subdivisionLevel > 1) {
      const subdivisionBoundaries = await fetchBoundaryLevel(iso3, subdivisionLevel);
      if (subdivisionBoundaries) {
        subdivisionMapFeatures = subdivisionBoundaries.features
          .map((feature, index) => ({
            code: getFeatureCode(feature, iso3, subdivisionBoundaries.level, index),
            iso: featureIso(feature),
            name: getFeatureName(feature),
            geometry: simplifyGeometryForMap(feature.geometry),
          }))
          .filter((feature) => feature.name && feature.geometry?.coordinates);
      }
    }
  } catch {
    cacheLife("seconds");
    return { ok: false };
  }

  cacheLife("days");
  return { ok: true, mapFeatures, subdivisionMapFeatures, mapLevel, mapPreviewUrl, mapUnavailable };
}
