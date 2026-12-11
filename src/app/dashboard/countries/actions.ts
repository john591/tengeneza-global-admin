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
};

type GeoBoundaryFeature = {
  properties?: Record<string, unknown>;
};

type GeoBoundaryFile = {
  features?: GeoBoundaryFeature[];
};

type BoundaryLevel = {
  level: number;
  metadata: GeoBoundaryMetadata;
  features: GeoBoundaryFeature[];
};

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

async function fetchBoundaryLevel(
  iso3: string,
  level: number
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

  const createdCountry = !existing;
  const { error: countryError } = await admin.from("countries").upsert(
    {
      code,
      iso3,
      name,
      currency,
      timezone,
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
      const provinceRows = provinces.features.map((feature, index) => ({
        code: getFeatureCode(feature, iso3, 1, index),
        nom: getFeatureName(feature),
        country_code: code,
      }));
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
      return {
        province_id:
          typeof parentCode === "string"
            ? provinceIdByCode.get(parentCode) ?? null
            : null,
        country_code: code,
        administrative_level: subdivisions.level,
        code: getFeatureCode(feature, iso3, subdivisions.level, index),
        nom: getFeatureName(feature),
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
    message: `${name}: ${subdivisions.features.length} subdivisions imported successfully at ADM${subdivisions.level} (${subdivisions.metadata.boundaryCanonical ?? "administrative level"}).`,
  };
}
