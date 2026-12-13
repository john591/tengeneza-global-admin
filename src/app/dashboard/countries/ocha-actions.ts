"use server";

import { revalidatePath } from "next/cache";
import { requireSuperuser } from "@/lib/auth";
import { parseCountryInput, type CountryInput } from "@/lib/countries/validation";
import { normalizeAreaName } from "@/lib/geo/boundaries";
import { loadOchaBoundaries, type OchaArea } from "@/lib/geo/ocha";
import { createAdminClient } from "@/lib/supabase/admin";

type AssignmentPreview = {
  organization: string;
  kind: "province" | "commune";
  area: string;
  /** Name of the OCHA area that replaces it, or null when the assignment will be dropped. */
  replacement: string | null;
};

export type OchaPreview = {
  countryName: string;
  current: { provinces: number; communes: number; withoutProvince: number };
  next: { provinces: number; communes: number; level: number; source: string; license: string; year: number | null; datasetUrl: string };
  assignments: AssignmentPreview[];
};

const NOT_AUTHORIZED = { success: false as const, message: "Superuser access is required." };

/** Name used to pair an old area with its OCHA replacement. */
function matchKey(name: string) {
  return normalizeAreaName(name.replace(/\b(district|commune de|commune|arrondissement)\b/gi, ""));
}

function editDistance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
}

/**
 * Tolerates small spelling differences between sources ("Pointe-Noire" vs
 * OCHA's "Point-Noire"): the single closest name within 2 edits, never for
 * short names where that would be a guess.
 */
function closestByName(name: string, areas: OchaArea[]) {
  const target = matchKey(name);
  if (target.length < 6) return null;
  let best: OchaArea | null = null;
  let bestDistance = 3;
  let tie = false;
  for (const area of areas) {
    const distance = editDistance(target, matchKey(area.name));
    if (distance < bestDistance) {
      best = area;
      bestDistance = distance;
      tie = false;
    } else if (distance === bestDistance) {
      tie = true;
    }
  }
  return best && !tie ? best : null;
}

function uniqueIndex(areas: OchaArea[], key: (area: OchaArea) => string) {
  const index = new Map<string, OchaArea | null>();
  for (const area of areas) {
    const value = key(area);
    if (value) index.set(value, index.has(value) ? null : area);
  }
  return index;
}

async function prepare(countryCode: string) {
  const code = countryCode?.trim().toUpperCase() ?? "";
  if (!/^[A-Z]{2}$/.test(code)) return { ok: false as const, message: "Select a valid country." };

  const admin = createAdminClient();
  const { data: country } = await admin
    .from("countries")
    .select("code, iso3, name, currency, timezone")
    .eq("code", code)
    .maybeSingle();
  if (!country?.iso3) return { ok: false as const, message: "Country not found or its ISO3 code is missing." };

  const ocha = await loadOchaBoundaries(country.iso3.trim());
  if (!ocha.ok) return { ok: false as const, message: ocha.message };

  const [{ data: provinces }, { data: communes }] = await Promise.all([
    admin.from("provinces").select("id, nom").eq("country_code", code),
    admin.from("communes").select("id, nom, province_id").eq("country_code", code),
  ]);
  const provinceRows = provinces ?? [];
  const communeRows = communes ?? [];
  const provinceIds = provinceRows.map((row) => row.id);
  const communeIds = communeRows.map((row) => row.id);

  const [{ data: provinceAssignments }, { data: communeAssignments }] = await Promise.all([
    provinceIds.length
      ? admin.from("organization_provinces").select("organization_id, province_id").in("province_id", provinceIds)
      : Promise.resolve({ data: [] as { organization_id: string; province_id: number }[] }),
    communeIds.length
      ? admin.from("organization_communes").select("organization_id, commune_id").in("commune_id", communeIds)
      : Promise.resolve({ data: [] as { organization_id: string; commune_id: number }[] }),
  ]);
  const organizationIds = [...new Set([
    ...(provinceAssignments ?? []).map((row) => row.organization_id),
    ...(communeAssignments ?? []).map((row) => row.organization_id),
  ])];
  const { data: organizations } = organizationIds.length
    ? await admin.from("organizations").select("id, name").in("id", organizationIds)
    : { data: [] as { id: string; name: string }[] };
  const organizationName = new Map((organizations ?? []).map((row) => [row.id, row.name]));

  // Pair old areas with OCHA areas by name (communes: name within the same province first).
  const ochaProvinceByName = uniqueIndex(ocha.provinces, (area) => matchKey(area.name));
  const ochaProvinceByCode = new Map(ocha.provinces.map((area) => [area.code, area]));
  const ochaCommuneByName = uniqueIndex(ocha.subdivisions, (area) => matchKey(area.name));
  const ochaCommuneByParentAndName = uniqueIndex(ocha.subdivisions, (area) =>
    `${matchKey(ochaProvinceByCode.get(area.parentCode ?? "")?.name ?? "")}|${matchKey(area.name)}`
  );
  const provinceName = new Map(provinceRows.map((row) => [row.id, row.nom]));
  const provinceMatch = new Map(provinceRows.map((row) => [
    row.id,
    ochaProvinceByName.get(matchKey(row.nom)) ?? closestByName(row.nom, ocha.provinces),
  ]));
  const communeMatch = new Map(communeRows.map((row) => {
    const parent = row.province_id ? provinceName.get(row.province_id) ?? "" : "";
    return [
      row.id,
      ochaCommuneByParentAndName.get(`${matchKey(parent)}|${matchKey(row.nom)}`) ??
        ochaCommuneByName.get(matchKey(row.nom)) ??
        closestByName(row.nom, ocha.subdivisions),
    ];
  }));
  const communeName = new Map(communeRows.map((row) => [row.id, row.nom]));

  const preview: OchaPreview = {
    countryName: country.name,
    current: {
      provinces: provinceRows.length,
      communes: communeRows.length,
      withoutProvince: communeRows.filter((row) => row.province_id === null).length,
    },
    next: {
      provinces: ocha.provinces.length,
      communes: ocha.subdivisions.length,
      level: ocha.subdivisionLevel,
      source: ocha.metadata.source,
      license: ocha.metadata.license,
      year: ocha.metadata.year,
      datasetUrl: ocha.metadata.datasetUrl,
    },
    assignments: [
      ...(provinceAssignments ?? []).map((row) => ({
        organization: organizationName.get(row.organization_id) ?? row.organization_id,
        kind: "province" as const,
        area: provinceName.get(row.province_id) ?? String(row.province_id),
        replacement: provinceMatch.get(row.province_id)?.name ?? null,
      })),
      ...(communeAssignments ?? []).map((row) => ({
        organization: organizationName.get(row.organization_id) ?? row.organization_id,
        kind: "commune" as const,
        area: communeName.get(row.commune_id) ?? String(row.commune_id),
        replacement: communeMatch.get(row.commune_id)?.name ?? null,
      })),
    ],
  };

  return {
    ok: true as const,
    country,
    ocha,
    preview,
    provinceMap: [...provinceMatch].flatMap(([oldId, area]) => (area ? [{ old_id: oldId, new_code: area.code }] : [])),
    communeMap: [...communeMatch].flatMap(([oldId, area]) => (area ? [{ old_id: oldId, new_code: area.code }] : [])),
  };
}

/** Shows what an OCHA re-import would change, without writing anything. */
export async function previewOchaImport(countryCode: string) {
  const auth = await requireSuperuser();
  if (!auth.ok) return NOT_AUTHORIZED;
  const prepared = await prepare(countryCode);
  if (!prepared.ok) return { success: false as const, message: prepared.message };
  return { success: true as const, preview: prepared.preview };
}

/** Replaces a country's provinces and subdivisions with OCHA boundaries (one transaction). */
export async function importCountryFromOcha(countryCode: string) {
  const auth = await requireSuperuser();
  if (!auth.ok) return NOT_AUTHORIZED;
  const prepared = await prepare(countryCode);
  if (!prepared.ok) return { success: false as const, message: prepared.message };
  const { country, ocha } = prepared;

  const { data, error } = await auth.supabase.rpc("import_country_boundaries", {
    p_country: {
      code: country.code.trim(),
      iso3: country.iso3!.trim(),
      name: country.name,
      currency: country.currency.trim(),
      timezone: country.timezone,
      subdivision_name: ocha.subdivisionLevel === 2 ? "district / commune" : "department / province",
      subdivision_level: ocha.subdivisionLevel,
      boundary_source: ocha.metadata.source,
      boundary_source_url: ocha.metadata.datasetUrl,
      boundary_license: ocha.metadata.license,
      boundary_year: ocha.metadata.year,
    },
    p_provinces: ocha.provinces.map(({ code, name, geometry }) => ({ code, name, geometry })),
    p_communes: ocha.subdivisions.map(({ code, name, parentCode, geometry }) => ({
      code, name, parent_code: parentCode, geometry,
    })),
    p_province_map: prepared.provinceMap,
    p_commune_map: prepared.communeMap,
    p_replace: true,
  });
  if (error) {
    console.error("OCHA import failed:", error.code, error.message);
    return {
      success: false as const,
      message: error.message.includes("COUNTRY_INVALID")
        ? "Invalid country."
        : error.code === "23503"
          ? "These areas are referenced by other platform data, so they cannot be replaced. Nothing was changed."
          : "The OCHA import failed. Nothing was changed.",
    };
  }

  const result = data as { provinces: number; communes: number; linked: number; assignmentsBefore: number; assignmentsRestored: number };
  revalidatePath("/dashboard/countries");
  revalidatePath("/dashboard/institutions");
  const dropped = result.assignmentsBefore - result.assignmentsRestored;
  return {
    success: true as const,
    message: `${country.name}: ${result.provinces} provinces and ${result.communes} subdivisions imported from OCHA ` +
      `(${result.linked} linked to their province). ${result.assignmentsRestored} institution assignment(s) kept` +
      (dropped > 0 ? `, ${dropped} dropped.` : "."),
  };
}

/** Creates a new country from OCHA boundaries (provinces and subdivisions with geometry). */
export async function createCountryFromOcha(input: CountryInput) {
  const auth = await requireSuperuser();
  if (!auth.ok) return NOT_AUTHORIZED;
  const parsed = parseCountryInput(input);
  if (!parsed.ok) return { success: false as const, message: parsed.message };
  const country = parsed.value;

  const ocha = await loadOchaBoundaries(country.iso3);
  if (!ocha.ok) {
    return {
      success: false as const,
      message: ocha.reason === "NOT_FOUND"
        ? `${ocha.message} Choose geoBoundaries as the source instead.`
        : ocha.message,
    };
  }

  const { data, error } = await auth.supabase.rpc("import_country_boundaries", {
    p_country: {
      ...country,
      subdivision_name: ocha.subdivisionLevel === 2 ? "district / commune" : "department / province",
      subdivision_level: ocha.subdivisionLevel,
      boundary_source: ocha.metadata.source,
      boundary_source_url: ocha.metadata.datasetUrl,
      boundary_license: ocha.metadata.license,
      boundary_year: ocha.metadata.year,
    },
    p_provinces: ocha.provinces.map(({ code, name, geometry }) => ({ code, name, geometry })),
    p_communes: ocha.subdivisions.map(({ code, name, parentCode, geometry }) => ({
      code, name, parent_code: parentCode, geometry,
    })),
    p_province_map: [],
    p_commune_map: [],
    p_replace: false,
  });
  if (error) {
    console.error("OCHA country creation failed:", error.code, error.message);
    return {
      success: false as const,
      message: error.message.includes("COUNTRY_ALREADY_IMPORTED")
        ? "This country already has subdivisions. Use \"Re-import from OCHA\" in the table instead."
        : "The country could not be imported. Nothing was saved.",
    };
  }
  const result = data as { provinces: number; communes: number; linked: number };
  revalidatePath("/dashboard/countries");
  revalidatePath("/dashboard/institutions/new");
  return {
    success: true as const,
    message: `${country.name}: ${result.provinces} provinces and ${result.communes} subdivisions imported from OCHA (${result.linked} linked to their province).`,
  };
}
