import { inflateRawSync } from "node:zlib";
import { cacheLife } from "next/cache";

/**
 * OCHA Common Operational Datasets – Administrative Boundaries (COD-AB),
 * published on HDX (data.humdata.org) as `cod-ab-<iso3>`.
 * Each subdivision carries its parent's P-code (adm1_pcode), so no geometric
 * guessing is needed to link subdivisions to provinces.
 */

type Geometry = { type: "Polygon" | "MultiPolygon"; coordinates: unknown };

export type OchaArea = {
  code: string;
  name: string;
  parentCode: string | null;
  geometry: Geometry;
};

export type OchaBoundaries =
  | {
      ok: true;
      provinces: OchaArea[];
      subdivisions: OchaArea[];
      subdivisionLevel: number;
      metadata: {
        title: string;
        source: string;
        license: string;
        datasetUrl: string;
        year: number | null;
      };
    }
  | { ok: false; reason: "NOT_FOUND" | "NO_GEOJSON" | "INVALID" | "TOO_LARGE" | "UNAVAILABLE"; message: string };

const HDX = "https://data.humdata.org";
/** Archives above this size (very detailed geometry) are too heavy to import from the dashboard. */
const MAX_ARCHIVE_BYTES = 40 * 1024 * 1024;

/** Minimal ZIP reader (stored + deflate entries), enough for HDX archives. */
function unzip(buffer: Buffer, wanted: (name: string) => boolean): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let eocd = -1;
  for (let index = buffer.length - 22; index >= Math.max(0, buffer.length - 65_557); index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new Error("Invalid ZIP archive.");
  const entries = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  for (let entry = 0; entry < entries; entry += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("Invalid ZIP central directory.");
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;
    if (!wanted(name)) continue;

    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const data = buffer.subarray(start, start + compressedSize);
    if (method === 0) files.set(name, Buffer.from(data));
    else if (method === 8) files.set(name, inflateRawSync(data));
    else throw new Error(`Unsupported ZIP compression method ${method}.`);
  }
  return files;
}

function isPolygonal(geometry: unknown): geometry is Geometry {
  if (!geometry || typeof geometry !== "object") return false;
  const { type, coordinates } = geometry as { type?: unknown; coordinates?: unknown };
  return (type === "Polygon" || type === "MultiPolygon") && Array.isArray(coordinates);
}

function readLevel(file: Buffer | undefined, level: number): OchaArea[] {
  if (!file) return [];
  const collection = JSON.parse(file.toString("utf8")) as { features?: { properties?: Record<string, unknown>; geometry?: unknown }[] };
  return (collection.features ?? []).flatMap((feature) => {
    const properties = feature.properties ?? {};
    const code = properties[`adm${level}_pcode`];
    const name = properties[`adm${level}_name`];
    const parent = level > 1 ? properties[`adm${level - 1}_pcode`] : null;
    if (typeof code !== "string" || !code.trim() || typeof name !== "string" || !name.trim()) return [];
    if (!isPolygonal(feature.geometry)) return [];
    return [{
      code: code.trim(),
      name: name.trim(),
      parentCode: typeof parent === "string" && parent.trim() ? parent.trim() : null,
      geometry: { type: feature.geometry.type, coordinates: feature.geometry.coordinates },
    }];
  });
}

/**
 * Downloads a country's OCHA boundaries (ADM1 + ADM2). Cached for a day:
 * the archives are a few megabytes and change rarely.
 */
export async function loadOchaBoundaries(iso3: string): Promise<OchaBoundaries> {
  "use cache";

  const id = `cod-ab-${iso3.trim().toLowerCase()}`;
  try {
    const packageResponse = await fetch(`${HDX}/api/3/action/package_show?id=${encodeURIComponent(id)}`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (packageResponse.status === 404) {
      cacheLife("hours");
      return { ok: false, reason: "NOT_FOUND", message: `OCHA has no boundary dataset for ${iso3}.` };
    }
    if (!packageResponse.ok) throw new Error(`HDX returned ${packageResponse.status}.`);
    const dataset = (await packageResponse.json()).result as {
      title?: string;
      dataset_source?: string;
      license_title?: string;
      last_modified?: string;
      resources?: { name?: string; format?: string; url?: string; size?: number }[];
    };

    const resource = (dataset.resources ?? []).find((item) =>
      /geojson/i.test(item.format ?? "") && /\.geojson\.zip$/i.test(item.name ?? item.url ?? "")
    );
    if (!resource?.url) {
      cacheLife("hours");
      return { ok: false, reason: "NO_GEOJSON", message: "The OCHA dataset has no GeoJSON archive." };
    }
    if (typeof resource.size === "number" && resource.size > MAX_ARCHIVE_BYTES) {
      cacheLife("hours");
      return {
        ok: false,
        reason: "TOO_LARGE",
        message: `The OCHA archive for ${iso3} is ${Math.round(resource.size / 1024 / 1024)} MB, too large to import from the dashboard. Keep geoBoundaries for this country.`,
      };
    }
    const downloadUrl = new URL(resource.url);
    if (downloadUrl.protocol !== "https:" || downloadUrl.hostname !== "data.humdata.org") {
      cacheLife("hours");
      return { ok: false, reason: "INVALID", message: "The OCHA dataset points to an unexpected download host." };
    }

    const archiveResponse = await fetch(downloadUrl, { signal: AbortSignal.timeout(60_000) });
    if (!archiveResponse.ok) throw new Error(`OCHA archive download failed (${archiveResponse.status}).`);
    const archive = Buffer.from(await archiveResponse.arrayBuffer());
    const files = unzip(archive, (name) => /_admin[12]\.geojson$/i.test(name));
    const pick = (level: number) => [...files.entries()].find(([name]) => new RegExp(`_admin${level}\\.geojson$`, "i").test(name))?.[1];

    const level1 = readLevel(pick(1), 1);
    const level2 = readLevel(pick(2), 2);
    if (level1.length === 0) {
      cacheLife("hours");
      return { ok: false, reason: "INVALID", message: "The OCHA archive has no usable ADM1 boundaries." };
    }

    const year = Number.parseInt((dataset.last_modified ?? "").slice(0, 4), 10);
    cacheLife("days");
    return {
      ok: true,
      provinces: level2.length ? level1 : [],
      subdivisions: level2.length ? level2 : level1,
      subdivisionLevel: level2.length ? 2 : 1,
      metadata: {
        title: dataset.title ?? id,
        source: `OCHA COD-AB${dataset.dataset_source ? ` (${dataset.dataset_source})` : ""}`,
        license: dataset.license_title ?? "See dataset page",
        datasetUrl: `${HDX}/dataset/${id}`,
        year: Number.isFinite(year) ? year : null,
      },
    };
  } catch (error) {
    cacheLife("seconds");
    return {
      ok: false,
      reason: "UNAVAILABLE",
      message: error instanceof Error ? error.message : "OCHA boundaries could not be downloaded.",
    };
  }
}
