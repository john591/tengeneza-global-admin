"use server";

import { revalidatePath } from "next/cache";
import { requireSuperuser } from "@/lib/auth";
import {
  ORGANIZATION_STATUSES,
  isUuid,
  organizationErrorMessage,
  parseOrganizationInput,
  type OrganizationInput,
  type OrganizationStatus,
} from "@/lib/institutions/validation";

type UpdateOrganizationInput = OrganizationInput & {
  status: OrganizationStatus;
};

export async function updateOrganization(id: string, input: UpdateOrganizationInput) {
  const auth = await requireSuperuser();
  if (!auth.ok) {
    return {
      success: false,
      message: auth.reason === "unauthenticated"
        ? "Authentication required."
        : "You are not authorized to edit organizations.",
    };
  }

  const isClosing = input.status === "CLOSED";
  const parsed = parseOrganizationInput(input, { requireCoordinates: true, requireProvinces: !isClosing });
  if (!parsed.ok || !isUuid(id) || !ORGANIZATION_STATUSES.includes(input.status)) {
    return { success: false, message: "Invalid organization information." };
  }
  const value = parsed.value;

  // One transaction: details, status, closure and geography succeed or fail together.
  const { error } = await auth.supabase.rpc("update_organization_with_geography", {
    p_organization_id: id,
    p_name: value.name,
    p_slug: value.slug,
    p_country_code: value.countryCode,
    p_status: input.status,
    p_latitude: value.latitude,
    p_longitude: value.longitude,
    p_province_ids: value.provinceIds,
    p_commune_ids: value.communeIds,
  });
  if (error) {
    return {
      success: false,
      message: organizationErrorMessage(error, "The organization could not be saved. Please retry."),
    };
  }

  revalidatePath("/dashboard/institutions");
  revalidatePath(`/dashboard/institutions/${id}`);
  return {
    success: true,
    message: isClosing
      ? "Institution closed; members disabled and geographic assignments removed."
      : "Organization updated successfully.",
  };
}

export async function createOrganization(input: OrganizationInput) {
  const auth = await requireSuperuser();
  if (!auth.ok) {
    return {
      success: false,
      message: auth.reason === "unauthenticated"
        ? "Authentication required."
        : "You are not authorized to create an organization.",
    };
  }

  const parsed = parseOrganizationInput(input, { requireCoordinates: true, requireProvinces: true });
  if (!parsed.ok) return { success: false, message: parsed.message };
  const value = parsed.value;

  const { data, error } = await auth.supabase.rpc("create_organization_with_geography", {
    p_name: value.name,
    p_slug: value.slug,
    p_country_code: value.countryCode,
    p_latitude: value.latitude,
    p_longitude: value.longitude,
    p_province_ids: value.provinceIds,
    p_commune_ids: value.communeIds,
  });
  if (error) {
    return {
      success: false,
      message: organizationErrorMessage(error, "The organization could not be created. Please retry."),
    };
  }

  revalidatePath("/dashboard/institutions");
  return {
    success: true,
    message: "Organization created successfully.",
    organization: data as { id: string; name: string; slug: string; status: string },
  };
}
