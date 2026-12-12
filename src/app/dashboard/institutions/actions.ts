
"use server";

import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";

type OrganizationInput = {
  name: string;
  slug: string;
  countryCode: string;
  provinceIds: number[];
  communeIds?: number[];
  latitude: number | null;
  longitude: number | null;
};

type UpdateOrganizationInput = OrganizationInput & {
  status: "PENDING" | "ACTIVE" | "SUSPENDED" | "CLOSED";
};

export async function updateOrganization(
  id: string,
  input: UpdateOrganizationInput
) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { success: false, message: "Authentication required." };
  }

  const { data: isSuperuser, error: roleError } = await supabase.rpc(
    "is_active_superuser"
  );
  if (roleError || isSuperuser !== true) {
    return {
      success: false,
      message: "You are not authorized to edit organizations.",
    };
  }

  const name = input.name?.trim();
  const slug = input.slug?.trim().toLowerCase();
  const countryCode = input.countryCode?.trim().toUpperCase();
  const provinceIds = normalizeProvinceIds(input.provinceIds);
  const communeIds = normalizeCommuneIds(input.communeIds);
  const coordinates = normalizeCoordinates(input.latitude, input.longitude);

  if (
    !id ||
    !name ||
    !slug ||
    (provinceIds.length === 0 && input.status !== "CLOSED") ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ||
    !/^[A-Z]{2}$/.test(countryCode) ||
    !coordinates.valid ||
    !["PENDING", "ACTIVE", "SUSPENDED", "CLOSED"].includes(input.status)
  ) {
    return { success: false, message: "Invalid organization information." };
  }

  const { data: currentOrganization, error: currentOrganizationError } = await supabase
    .from("organizations")
    .select("name, slug, country_code, timezone, currency, status, latitude, longitude")
    .eq("id", id)
    .maybeSingle();
  if (currentOrganizationError || !currentOrganization) {
    return { success: false, message: "Organization not found." };
  }
  const isChangingCountry =
    currentOrganization.country_code.trim() !== countryCode;

  const { data: country, error: countryError } = await supabase
    .from("countries")
    .select("code, currency, timezone, iso3, subdivision_count")
    .eq("code", countryCode)
    .maybeSingle();
  if (
    countryError ||
    !country ||
    (input.status !== "CLOSED" && isChangingCountry && (!country.iso3 || country.subdivision_count < 1))
  ) {
    return {
      success: false,
      message: "Import this country's administrative subdivisions in Country Management before assigning it to an institution.",
    };
  }

  if (input.status === "CLOSED") {
    const { error: closeError } = await supabase.rpc("close_organization", {
      p_organization_id: id,
    });
    if (closeError) {
      return {
        success: false,
        message: `Could not safely close this institution: ${closeError.message}. Apply the organization closure migration in Supabase.`,
      };
    }

    const { error: updateClosedDetailsError } = await supabase
      .from("organizations")
      .update({
        name,
        slug,
        country_code: countryCode,
        timezone: country.timezone,
        currency: country.currency,
        status: "CLOSED",
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
      })
      .eq("id", id);
    if (updateClosedDetailsError) {
      revalidatePath(`/dashboard/institutions/${id}`);
      return {
        success: false,
        message: `The institution has been closed and access revoked, but some details could not be updated: ${updateClosedDetailsError.message}`,
      };
    }

    revalidatePath("/dashboard/institutions");
    revalidatePath(`/dashboard/institutions/${id}`);
    return { success: true, message: "Institution closed; members disabled and geographic assignments removed." };
  }

  const admin = createAdminClient();
  const { data: matchingProvinces, error: provinceError } = await admin
    .from("provinces")
    .select("id")
    .eq("country_code", countryCode)
    .in("id", provinceIds);
  if (provinceError || matchingProvinces?.length !== provinceIds.length) {
    return { success: false, message: "Choose one or more provinces from the selected country." };
  }

  const { data: matchingCommunes, error: communeError } = communeIds.length
    ? await admin
        .from("communes")
        .select("id")
        .eq("country_code", countryCode)
        .in("province_id", provinceIds)
        .in("id", communeIds)
    : { data: [], error: null };
  if (communeError || matchingCommunes?.length !== communeIds.length) {
    return { success: false, message: "Choose only communes from the selected provinces and country." };
  }

  const { data: previousAssignments, error: previousProvinceError } = await admin
    .from("organization_provinces")
    .select("province_id")
    .eq("organization_id", id);
  const { data: previousCommuneAssignments, error: previousCommuneError } = await admin
    .from("organization_communes")
    .select("commune_id")
    .eq("organization_id", id);
  if (previousProvinceError || previousCommuneError) {
    return { success: false, message: "Could not load existing geographic assignments." };
  }

  const { data, error } = await supabase
    .from("organizations")
    .update({
      name,
      slug,
      country_code: countryCode,
      timezone: country.timezone,
      currency: country.currency,
      status: input.status,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
    })
    .eq("id", id)
    .select("id, name, slug, country_code, timezone, currency, status")
    .maybeSingle();

  if (error) {
    return {
      success: false,
      message:
        error.code === "23505"
          ? "This organization URL is already in use."
          : error.message,
    };
  }

  if (!data) {
    return {
      success: false,
      message:
        "No organization was updated. Check the organization ID and its Supabase UPDATE policy.",
    };
  }

  const { error: removeCommunesError } = await admin
    .from("organization_communes")
    .delete()
    .eq("organization_id", id);
  const { error: removeAssignmentsError } = removeCommunesError
    ? { error: removeCommunesError }
    : await admin
    .from("organization_provinces")
    .delete()
    .eq("organization_id", id);
  const { error: addAssignmentsError } = removeAssignmentsError
    ? { error: removeAssignmentsError }
    : await admin.from("organization_provinces").insert(
        provinceIds.map((provinceId) => ({ organization_id: id, province_id: provinceId }))
      );
  const { error: addCommunesError } = addAssignmentsError || communeIds.length === 0
    ? { error: addAssignmentsError }
    : await admin.from("organization_communes").insert(
        communeIds.map((communeId) => ({ organization_id: id, commune_id: communeId }))
      );

  if (addAssignmentsError || addCommunesError) {
    await supabase.from("organizations").update({
      name: currentOrganization.name,
      slug: currentOrganization.slug,
      country_code: currentOrganization.country_code,
      timezone: currentOrganization.timezone,
      currency: currentOrganization.currency,
      status: currentOrganization.status,
      latitude: currentOrganization.latitude,
      longitude: currentOrganization.longitude,
    }).eq("id", id);
    await admin.from("organization_communes").delete().eq("organization_id", id);
    await admin.from("organization_provinces").delete().eq("organization_id", id);
    if (previousAssignments?.length) {
      await admin.from("organization_provinces").insert(
        previousAssignments.map((assignment) => ({
          organization_id: id,
          province_id: assignment.province_id,
        }))
      );
    }
    if (previousCommuneAssignments?.length) {
      await admin.from("organization_communes").insert(
        previousCommuneAssignments.map((assignment) => ({
          organization_id: id,
          commune_id: assignment.commune_id,
        }))
      );
    }
    return { success: false, message: "Organization details and geographic assignments could not be saved. Please retry." };
  }

  revalidatePath("/dashboard/institutions");
  revalidatePath(`/dashboard/institutions/${id}`);
  return { success: true, message: "Organization updated successfully." };
}

export async function createOrganization(input: OrganizationInput) {
  const supabase = await createClient();

  // 1. Verify authenticated user
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      success: false,
      message: "Authentication required.",
    };
  }

  // 2. Verify Superuser authorization
  const { data: isSuperuser, error: roleError } =
    await supabase.rpc("is_active_superuser");

  if (roleError || isSuperuser !== true) {
    return {
      success: false,
      message: "You are not authorized to create an organization.",
    };
  }

  // 3. Validate input
  const name = input.name?.trim();
  const slug = input.slug?.trim().toLowerCase();
  const countryCode = input.countryCode?.trim().toUpperCase();
  const provinceIds = normalizeProvinceIds(input.provinceIds);
  const communeIds = normalizeCommuneIds(input.communeIds);
  const coordinates = normalizeCoordinates(input.latitude, input.longitude);

  if (
    !name ||
    !slug ||
    provinceIds.length === 0 ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ||
    !/^[A-Z]{2}$/.test(countryCode) ||
    !coordinates.valid ||
    coordinates.latitude === null ||
    coordinates.longitude === null
  ) {
    return {
      success: false,
      message: "Invalid organization information.",
    };
  }

  const { data: country, error: countryError } = await supabase
    .from("countries")
    .select("code, currency, timezone, iso3, subdivision_count")
    .eq("code", countryCode)
    .maybeSingle();
  if (countryError || !country || !country.iso3 || country.subdivision_count < 1) {
    return {
      success: false,
      message: "Import this country's administrative subdivisions in Country Management before assigning it to an institution.",
    };
  }

  const admin = createAdminClient();
  const { data: matchingProvinces, error: provinceError } = await admin
    .from("provinces")
    .select("id")
    .eq("country_code", countryCode)
    .in("id", provinceIds);
  if (provinceError || matchingProvinces?.length !== provinceIds.length) {
    return {
      success: false,
      message: "Choose one or more provinces from the selected country.",
    };
  }

  const { data: matchingCommunes, error: communeError } = communeIds.length
    ? await admin
        .from("communes")
        .select("id")
        .eq("country_code", countryCode)
        .in("province_id", provinceIds)
        .in("id", communeIds)
    : { data: [], error: null };
  if (communeError || matchingCommunes?.length !== communeIds.length) {
    return { success: false, message: "Choose only communes from the selected provinces and country." };
  }

  // 4. Insert organization
  const { data, error } = await supabase
    .from("organizations")
    .insert({
      name,
      slug,
      country_code: countryCode,
      timezone: country.timezone,
      currency: country.currency,
      status: "ACTIVE",
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      created_by: user.id,
    })
    .select("id, name, slug, status")
    .single();

  if (error) {
    if (error.code === "23505") {
      return {
        success: false,
        message: "This organization URL is already in use.",
      };
    }

    return {
      success: false,
      message: error.message,
    };
  }

  const { error: assignmentError } = await admin
    .from("organization_provinces")
    .insert(provinceIds.map((provinceId) => ({ organization_id: data.id, province_id: provinceId })));
  if (assignmentError) {
    await admin.from("organizations").delete().eq("id", data.id);
    return {
      success: false,
      message: "The organization could not be linked to its provinces. No organization was created.",
    };
  }

  if (communeIds.length > 0) {
    const { error: communeAssignmentError } = await admin
      .from("organization_communes")
      .insert(communeIds.map((communeId) => ({ organization_id: data.id, commune_id: communeId })));
    if (communeAssignmentError) {
      await admin.from("organizations").delete().eq("id", data.id);
      return {
        success: false,
        message: "The organization could not be linked to its communes. No organization was created.",
      };
    }
  }

  revalidatePath("/dashboard/institutions");

  return {
    success: true,
    message: "Organization created successfully.",
    organization: data,
  };
}

function normalizeProvinceIds(value: number[] | undefined) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id) => Number.isInteger(id) && id > 0))];
}

function normalizeCommuneIds(value: number[] | undefined) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id) => Number.isInteger(id) && id > 0))];
}

function normalizeCoordinates(latitude: number | null, longitude: number | null) {
  const lat = latitude === null || latitude === undefined ? null : Number(latitude);
  const lng = longitude === null || longitude === undefined ? null : Number(longitude);
  const bothEmpty = lat === null && lng === null;
  const bothValid = lat !== null && lng !== null &&
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  return {
    valid: bothValid,
    latitude: bothEmpty ? null : bothValid ? lat : null,
    longitude: bothEmpty ? null : bothValid ? lng : null,
  };
}

export async function getCountryProvinces(countryCode: string) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { success: false as const, message: "Authentication required." };
  const { data: isSuperuser, error: roleError } = await supabase.rpc("is_active_superuser");
  if (roleError || isSuperuser !== true) return { success: false as const, message: "Superuser access is required." };

  const code = countryCode?.trim().toUpperCase() ?? "";
  if (!/^[A-Z]{2}$/.test(code)) return { success: false as const, message: "Select a valid country." };
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("provinces")
    .select("id, code, nom")
    .eq("country_code", code)
    .order("nom");
  if (error) return { success: false as const, message: "Could not load this country's provinces." };
  return {
    success: true as const,
    provinces: (data ?? []).map(({ id, code: provinceCode, nom }) => ({ id, code: provinceCode, name: nom })),
  };
}

export async function getOrganizationProvinceIds(organizationId: string) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { success: false as const, message: "Authentication required." };
  const { data: isSuperuser, error: roleError } = await supabase.rpc("is_active_superuser");
  if (roleError || isSuperuser !== true) return { success: false as const, message: "Superuser access is required." };
  if (!organizationId) return { success: false as const, message: "Organization not found." };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("organization_provinces")
    .select("province_id")
    .eq("organization_id", organizationId);
  if (error) return { success: false as const, message: "Could not load organization provinces." };
  return { success: true as const, provinceIds: (data ?? []).map((row) => row.province_id) };
}

export async function getCountryCommunes(countryCode: string, provinceIds: number[]) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { success: false as const, message: "Authentication required." };
  const { data: isSuperuser, error: roleError } = await supabase.rpc("is_active_superuser");
  if (roleError || isSuperuser !== true) return { success: false as const, message: "Superuser access is required." };

  const code = countryCode?.trim().toUpperCase() ?? "";
  const ids = normalizeProvinceIds(provinceIds);
  if (!/^[A-Z]{2}$/.test(code)) return { success: false as const, message: "Select a valid country." };
  if (ids.length === 0) return { success: true as const, communes: [] };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("communes")
    .select("id, code, nom, province_id, administrative_level")
    .eq("country_code", code)
    .in("province_id", ids)
    .order("nom");
  if (error) return { success: false as const, message: "Could not load subdivisions for the selected provinces." };
  return {
    success: true as const,
    communes: (data ?? []).map(({ id, code: communeCode, nom, province_id, administrative_level }) => ({
      id,
      code: communeCode,
      name: nom,
      provinceId: province_id,
      level: administrative_level,
    })),
  };
}

export async function getOrganizationCommuneIds(organizationId: string) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { success: false as const, message: "Authentication required." };
  const { data: isSuperuser, error: roleError } = await supabase.rpc("is_active_superuser");
  if (roleError || isSuperuser !== true) return { success: false as const, message: "Superuser access is required." };
  if (!organizationId) return { success: false as const, message: "Organization not found." };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("organization_communes")
    .select("commune_id")
    .eq("organization_id", organizationId);
  if (error) return { success: false as const, message: "Could not load organization commune assignments." };
  return { success: true as const, communeIds: (data ?? []).map((row) => row.commune_id) };
}

async function verifyInstitutionEditor() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { supabase, authorized: false as const };
  const { data: isSuperuser, error: roleError } = await supabase.rpc("is_active_superuser");
  return { supabase, authorized: !roleError && isSuperuser === true };
}

export async function updateOrganizationProvinceAssignments(
  organizationId: string,
  provinceIdsInput: number[]
) {
  const { supabase, authorized } = await verifyInstitutionEditor();
  if (!authorized) return { success: false as const, message: "Superuser access is required." };

  const provinceIds = normalizeProvinceIds(provinceIdsInput);
  if (!organizationId || provinceIds.length === 0) {
    return { success: false as const, message: "Attach at least one province." };
  }

  const { data: organization, error: organizationError } = await supabase
    .from("organizations")
    .select("country_code")
    .eq("id", organizationId)
    .maybeSingle();
  if (organizationError || !organization) {
    return { success: false as const, message: "Organization not found." };
  }

  const admin = createAdminClient();
  const { data: validProvinces, error: provinceError } = await admin
    .from("provinces")
    .select("id")
    .eq("country_code", organization.country_code.trim())
    .in("id", provinceIds);
  if (provinceError || validProvinces?.length !== provinceIds.length) {
    return { success: false as const, message: "Select provinces from the institution's country." };
  }

  const { data: previousProvinces, error: previousProvinceError } = await admin
    .from("organization_provinces")
    .select("province_id")
    .eq("organization_id", organizationId);
  const { data: previousCommunes, error: previousCommuneError } = await admin
    .from("organization_communes")
    .select("commune_id")
    .eq("organization_id", organizationId);
  if (previousProvinceError || previousCommuneError) {
    return { success: false as const, message: "Could not load current geographic assignments." };
  }

  const previousCommuneIds = (previousCommunes ?? []).map((row) => row.commune_id);
  const { data: retainedCommunes, error: retainedError } = previousCommuneIds.length
    ? await admin
        .from("communes")
        .select("id")
        .eq("country_code", organization.country_code.trim())
        .in("province_id", provinceIds)
        .in("id", previousCommuneIds)
    : { data: [], error: null };
  if (retainedError) {
    return { success: false as const, message: "Could not preserve current commune assignments." };
  }
  const retainedIds = (retainedCommunes ?? []).map((row) => row.id);

  const { error: deleteCommunesError } = await admin
    .from("organization_communes")
    .delete()
    .eq("organization_id", organizationId);
  const { error: deleteProvincesError } = deleteCommunesError
    ? { error: deleteCommunesError }
    : await admin
        .from("organization_provinces")
        .delete()
        .eq("organization_id", organizationId);
  const { error: insertProvincesError } = deleteProvincesError
    ? { error: deleteProvincesError }
    : await admin.from("organization_provinces").insert(
        provinceIds.map((provinceId) => ({ organization_id: organizationId, province_id: provinceId }))
      );
  const { error: insertCommunesError } = insertProvincesError || retainedIds.length === 0
    ? { error: insertProvincesError }
    : await admin.from("organization_communes").insert(
        retainedIds.map((communeId) => ({ organization_id: organizationId, commune_id: communeId }))
      );

  if (insertProvincesError || insertCommunesError) {
    await admin.from("organization_communes").delete().eq("organization_id", organizationId);
    await admin.from("organization_provinces").delete().eq("organization_id", organizationId);
    if (previousProvinces?.length) {
      await admin.from("organization_provinces").insert(previousProvinces.map((row) => ({
        organization_id: organizationId,
        province_id: row.province_id,
      })));
    }
    if (previousCommunes?.length) {
      await admin.from("organization_communes").insert(previousCommunes.map((row) => ({
        organization_id: organizationId,
        commune_id: row.commune_id,
      })));
    }
    return { success: false as const, message: "Could not update province assignments. Please retry." };
  }

  revalidatePath(`/dashboard/institutions/${organizationId}`);
  revalidatePath("/dashboard/institutions");
  return { success: true as const, message: "Province assignments updated." };
}

export async function updateOrganizationProvinceCommunes(
  organizationId: string,
  provinceId: number,
  communeIdsInput: number[]
) {
  const { supabase, authorized } = await verifyInstitutionEditor();
  if (!authorized) return { success: false as const, message: "Superuser access is required." };

  const communeIds = normalizeCommuneIds(communeIdsInput);
  if (!organizationId || !Number.isInteger(provinceId) || provinceId <= 0) {
    return { success: false as const, message: "Select a valid province." };
  }

  const { data: organization, error: organizationError } = await supabase
    .from("organizations")
    .select("country_code")
    .eq("id", organizationId)
    .maybeSingle();
  if (organizationError || !organization) {
    return { success: false as const, message: "Organization not found." };
  }

  const admin = createAdminClient();
  const { data: attachedProvince, error: assignmentError } = await admin
    .from("organization_provinces")
    .select("province_id")
    .eq("organization_id", organizationId)
    .eq("province_id", provinceId)
    .maybeSingle();
  if (assignmentError || !attachedProvince) {
    return { success: false as const, message: "Attach this province to the institution first." };
  }

  const { data: validCommunes, error: communeError } = communeIds.length
    ? await admin
        .from("communes")
        .select("id")
        .eq("country_code", organization.country_code.trim())
        .eq("province_id", provinceId)
        .in("id", communeIds)
    : { data: [], error: null };
  if (communeError || validCommunes?.length !== communeIds.length) {
    return { success: false as const, message: "Choose subdivisions from this province and country." };
  }

  const { data: previousAssignments, error: previousError } = await admin
    .from("organization_communes")
    .select("commune_id")
    .eq("organization_id", organizationId);
  if (previousError) {
    return { success: false as const, message: "Could not load current commune assignments." };
  }
  const { data: provinceCommunes, error: provinceCommunesError } = await admin
    .from("communes")
    .select("id")
    .eq("province_id", provinceId);
  if (provinceCommunesError) {
    return { success: false as const, message: "Could not load this province's subdivisions." };
  }
  const provinceCommuneIds = (provinceCommunes ?? []).map((row) => row.id);
  const previousIds = (previousAssignments ?? []).map((row) => row.commune_id);
  const keepIds = previousIds.filter((id) => !provinceCommuneIds.includes(id));
  const newAssignments = [...keepIds, ...communeIds];

  const { error: deleteError } = await admin
    .from("organization_communes")
    .delete()
    .eq("organization_id", organizationId);
  const { error: insertError } = deleteError
    ? { error: deleteError }
    : newAssignments.length
      ? await admin.from("organization_communes").insert(
          newAssignments.map((communeId) => ({ organization_id: organizationId, commune_id: communeId }))
        )
      : { error: null };

  if (insertError) {
    await admin.from("organization_communes").delete().eq("organization_id", organizationId);
    if (previousIds.length) {
      await admin.from("organization_communes").insert(previousIds.map((communeId) => ({
        organization_id: organizationId,
        commune_id: communeId,
      })));
    }
    return { success: false as const, message: "Could not update commune assignments. Please retry." };
  }

  revalidatePath(`/dashboard/institutions/${organizationId}`);
  return { success: true as const, message: "Commune assignments updated." };
}

function hashDeletionCode(code: string, organizationId: string, userId: string) {
  const secret = process.env.ORGANIZATION_DELETE_CODE_SECRET;
  if (!secret) throw new Error("Deletion-code secret is not configured.");

  return createHmac("sha256", secret)
    .update(`${organizationId}:${userId}:${code}`)
    .digest("hex");
}

async function getActiveSuperuser() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { supabase, user: null, message: "Authentication required." };
  }

  const { data: isSuperuser, error: roleError } = await supabase.rpc(
    "is_active_superuser"
  );
  if (roleError || isSuperuser !== true) {
    return {
      supabase,
      user: null,
      message: "You are not authorized to delete organizations.",
    };
  }

  return { supabase, user, message: "" };
}

export async function requestOrganizationDeletionCode(organizationId: string) {
  const { supabase, user, message } = await getActiveSuperuser();
  if (!user) return { success: false, message };

  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !fromEmail || !process.env.ORGANIZATION_DELETE_CODE_SECRET) {
    return {
      success: false,
      message: "Deletion email is not configured on the server.",
    };
  }
  if (!user.email) {
    return { success: false, message: "Your account does not have an email address." };
  }

  const { data: organization, error: organizationError } = await supabase
    .from("organizations")
    .select("name")
    .eq("id", organizationId)
    .maybeSingle();
  if (organizationError || !organization) {
    return { success: false, message: "Organization not found." };
  }

  const { data: previousCode, error: previousCodeError } = await supabase
    .from("organization_deletion_codes")
    .select("created_at")
    .eq("organization_id", organizationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (previousCodeError) {
    console.error("Deletion-code lookup failed:", previousCodeError);
    return {
      success: false,
      message:
        previousCodeError.code === "42P01"
          ? "The deletion-code table is missing. Apply the organization deletion confirmation migration in Supabase."
          : `Could not read the deletion-code table: ${previousCodeError.message}`,
    };
  }
  if (
    previousCode &&
    Date.now() - new Date(previousCode.created_at).getTime() < 60_000
  ) {
    return {
      success: false,
      message: "Please wait one minute before requesting another code.",
    };
  }

  const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
  const codeHash = hashDeletionCode(code, organizationId, user.id);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  const { error: saveError } = await supabase
    .from("organization_deletion_codes")
    .upsert(
      {
        organization_id: organizationId,
        user_id: user.id,
        code_hash: codeHash,
        expires_at: expiresAt,
        attempts: 0,
      },
      { onConflict: "organization_id,user_id" }
    );
  if (saveError) {
    console.error("Deletion-code save failed:", saveError);
    return {
      success: false,
      message:
        saveError.code === "42P01"
          ? "The deletion-code table is missing. Apply the organization deletion confirmation migration in Supabase."
          : `Could not save the confirmation code: ${saveError.message}`,
    };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [user.email],
        subject: "Confirm organization deletion",
        text: `Your confirmation code to delete ${organization.name} is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.`,
      }),
    });

    if (!response.ok) {
      await supabase
        .from("organization_deletion_codes")
        .delete()
        .eq("organization_id", organizationId)
        .eq("user_id", user.id);
      return { success: false, message: "The confirmation email could not be sent." };
    }
  } catch {
    await supabase
      .from("organization_deletion_codes")
      .delete()
      .eq("organization_id", organizationId)
      .eq("user_id", user.id);
    return { success: false, message: "The confirmation email could not be sent." };
  }

  return { success: true, message: `A confirmation code was sent to ${user.email}.` };
}

export async function confirmOrganizationDeletion(
  organizationId: string,
  submittedCode: string
) {
  const { supabase, user, message } = await getActiveSuperuser();
  if (!user) return { success: false, message };
  if (!/^\d{6}$/.test(submittedCode)) {
    return { success: false, message: "Enter the 6-digit confirmation code." };
  }

  const { data: confirmation, error: confirmationError } = await supabase
    .from("organization_deletion_codes")
    .select("code_hash, expires_at, attempts")
    .eq("organization_id", organizationId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (confirmationError || !confirmation) {
    return { success: false, message: "Request a new confirmation code." };
  }
  if (confirmation.attempts >= 5) {
    return {
      success: false,
      message: "Too many incorrect attempts. Request a new confirmation code.",
    };
  }
  if (new Date(confirmation.expires_at).getTime() <= Date.now()) {
    return { success: false, message: "The code has expired. Request a new one." };
  }

  const expectedHash = Buffer.from(
    hashDeletionCode(submittedCode, organizationId, user.id),
    "hex"
  );
  const storedHash = Buffer.from(confirmation.code_hash, "hex");
  if (
    expectedHash.length !== storedHash.length ||
    !timingSafeEqual(expectedHash, storedHash)
  ) {
    await supabase
      .from("organization_deletion_codes")
      .update({ attempts: confirmation.attempts + 1 })
      .eq("organization_id", organizationId)
      .eq("user_id", user.id);
    return { success: false, message: "The confirmation code is incorrect." };
  }

  const { data: deletedOrganization, error: deleteError } = await supabase
    .from("organizations")
    .delete()
    .eq("id", organizationId)
    .select("id")
    .maybeSingle();

  if (deleteError || !deletedOrganization) {
    return {
      success: false,
      message:
        deleteError?.message ??
        "Organization was not deleted. Check its Supabase DELETE policy.",
    };
  }

  await supabase
    .from("organization_deletion_codes")
    .delete()
    .eq("organization_id", organizationId)
    .eq("user_id", user.id);

  revalidatePath("/dashboard/institutions");
  return { success: true, message: "Organization deleted successfully." };
}
