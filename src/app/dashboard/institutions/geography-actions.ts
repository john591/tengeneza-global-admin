"use server";

import { revalidatePath } from "next/cache";
import { requireSuperuser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid, normalizeIds, organizationErrorMessage } from "@/lib/institutions/validation";

export async function getCountryProvinces(countryCode: string) {
  const auth = await requireSuperuser();
  if (!auth.ok) {
    return {
      success: false as const,
      message: auth.reason === "unauthenticated" ? "Authentication required." : "Superuser access is required.",
    };
  }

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
  const auth = await requireSuperuser();
  if (!auth.ok) {
    return {
      success: false as const,
      message: auth.reason === "unauthenticated" ? "Authentication required." : "Superuser access is required.",
    };
  }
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
  const auth = await requireSuperuser();
  if (!auth.ok) {
    return {
      success: false as const,
      message: auth.reason === "unauthenticated" ? "Authentication required." : "Superuser access is required.",
    };
  }

  const code = countryCode?.trim().toUpperCase() ?? "";
  const ids = normalizeIds(provinceIds);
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
  const auth = await requireSuperuser();
  if (!auth.ok) {
    return {
      success: false as const,
      message: auth.reason === "unauthenticated" ? "Authentication required." : "Superuser access is required.",
    };
  }
  if (!organizationId) return { success: false as const, message: "Organization not found." };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("organization_communes")
    .select("commune_id")
    .eq("organization_id", organizationId);
  if (error) return { success: false as const, message: "Could not load organization commune assignments." };
  return { success: true as const, communeIds: (data ?? []).map((row) => row.commune_id) };
}

export async function updateOrganizationProvinceAssignments(
  organizationId: string,
  provinceIdsInput: number[]
) {
  const auth = await requireSuperuser();
  if (!auth.ok) return { success: false as const, message: "Superuser access is required." };

  const provinceIds = normalizeIds(provinceIdsInput);
  if (!isUuid(organizationId) || provinceIds.length === 0) {
    return { success: false as const, message: "Attach at least one province." };
  }

  const { error } = await auth.supabase.rpc("set_organization_provinces", {
    p_organization_id: organizationId,
    p_province_ids: provinceIds,
  });
  if (error) {
    return {
      success: false as const,
      message: organizationErrorMessage(error, "Could not update province assignments. Please retry."),
    };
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
  const auth = await requireSuperuser();
  if (!auth.ok) return { success: false as const, message: "Superuser access is required." };

  if (!isUuid(organizationId) || !Number.isInteger(provinceId) || provinceId <= 0) {
    return { success: false as const, message: "Select a valid province." };
  }

  const { error } = await auth.supabase.rpc("set_organization_province_communes", {
    p_organization_id: organizationId,
    p_province_id: provinceId,
    p_commune_ids: normalizeIds(communeIdsInput),
  });
  if (error) {
    return {
      success: false as const,
      message: organizationErrorMessage(error, "Could not update commune assignments. Please retry."),
    };
  }

  revalidatePath(`/dashboard/institutions/${organizationId}`);
  return { success: true as const, message: "Commune assignments updated." };
}
