
"use server";

import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

type OrganizationInput = {
  name: string;
  slug: string;
  countryCode: string;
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

  if (
    !id ||
    !name ||
    !slug ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ||
    !/^[A-Z]{2}$/.test(countryCode) ||
    !["PENDING", "ACTIVE", "SUSPENDED", "CLOSED"].includes(input.status)
  ) {
    return { success: false, message: "Invalid organization information." };
  }

  const { data: currentOrganization, error: currentOrganizationError } = await supabase
    .from("organizations")
    .select("country_code")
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
    (isChangingCountry && (!country.iso3 || country.subdivision_count < 1))
  ) {
    return {
      success: false,
      message: "Import this country's administrative subdivisions in Country Management before assigning it to an institution.",
    };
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

  revalidatePath("/dashboard/institutions");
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

  if (
    !name ||
    !slug ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ||
    !/^[A-Z]{2}$/.test(countryCode)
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

  revalidatePath("/dashboard/institutions");

  return {
    success: true,
    message: "Organization created successfully.",
    organization: data,
  };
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
