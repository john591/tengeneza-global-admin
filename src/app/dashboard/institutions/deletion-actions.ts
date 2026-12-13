"use server";

import { createHmac, randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireSuperuser } from "@/lib/auth";
import { isEmailConfigured, sendPlainTextEmail } from "@/lib/email/resend";
import { isUuid } from "@/lib/institutions/validation";

function hashDeletionCode(code: string, organizationId: string, userId: string) {
  const secret = process.env.ORGANIZATION_DELETE_CODE_SECRET;
  if (!secret) throw new Error("Deletion-code secret is not configured.");

  return createHmac("sha256", secret)
    .update(`${organizationId}:${userId}:${code}`)
    .digest("hex");
}

async function getActiveSuperuser() {
  const auth = await requireSuperuser();
  if (auth.ok) return { supabase: auth.supabase, user: auth.user, message: "" };
  return {
    supabase: auth.supabase,
    user: null,
    message: auth.reason === "unauthenticated"
      ? "Authentication required."
      : "You are not authorized to delete organizations.",
  };
}

export async function requestOrganizationDeletionCode(organizationId: string) {
  const { supabase, user, message } = await getActiveSuperuser();
  if (!user) return { success: false, message };
  if (!isUuid(organizationId)) return { success: false, message: "Organization not found." };

  if (!isEmailConfigured() || !process.env.ORGANIZATION_DELETE_CODE_SECRET) {
    return { success: false, message: "Deletion email is not configured on the server." };
  }
  if (!user.email) {
    return { success: false, message: "Your account does not have an email address." };
  }

  const { data: organization, error: organizationError } = await supabase
    .from("organizations")
    .select("name, status")
    .eq("id", organizationId)
    .maybeSingle();
  if (organizationError || !organization) {
    return { success: false, message: "Organization not found." };
  }
  if (organization.status !== "CLOSED") {
    return { success: false, message: "Close this institution before deleting it." };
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
      message: previousCodeError.code === "42P01"
        ? "The deletion-code table is missing. Apply the organization deletion confirmation migration in Supabase."
        : "Could not prepare the confirmation code. Please retry.",
    };
  }
  if (previousCode && Date.now() - new Date(previousCode.created_at).getTime() < 60_000) {
    return { success: false, message: "Please wait one minute before requesting another code." };
  }

  const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
  const { error: saveError } = await supabase
    .from("organization_deletion_codes")
    .upsert(
      {
        organization_id: organizationId,
        user_id: user.id,
        code_hash: hashDeletionCode(code, organizationId, user.id),
        expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        attempts: 0,
        created_at: new Date().toISOString(),
      },
      { onConflict: "organization_id,user_id" }
    );
  if (saveError) {
    console.error("Deletion-code save failed:", saveError);
    return {
      success: false,
      message: saveError.code === "42P01"
        ? "The deletion-code table is missing. Apply the organization deletion confirmation migration in Supabase."
        : "Could not save the confirmation code. Please retry.",
    };
  }

  const sent = await sendPlainTextEmail({
    to: user.email,
    subject: "Confirm organization deletion",
    text: `Your confirmation code to delete ${organization.name} is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.`,
  });
  if (!sent) {
    await supabase
      .from("organization_deletion_codes")
      .delete()
      .eq("organization_id", organizationId)
      .eq("user_id", user.id);
    return { success: false, message: "The confirmation email could not be sent." };
  }

  return { success: true, message: `A confirmation code was sent to ${user.email}.` };
}

const CONFIRMATION_MESSAGES: Record<string, string> = {
  NOT_FOUND: "Organization not found.",
  NOT_CLOSED: "Close this institution before deleting it.",
  NO_CODE: "Request a new confirmation code.",
  LOCKED: "Too many incorrect attempts. Request a new confirmation code.",
  EXPIRED: "The code has expired. Request a new one.",
  INCORRECT: "The confirmation code is incorrect.",
};

export async function confirmOrganizationDeletion(organizationId: string, submittedCode: string) {
  const { supabase, user, message } = await getActiveSuperuser();
  if (!user) return { success: false, message };
  if (!isUuid(organizationId)) return { success: false, message: "Organization not found." };
  if (!/^\d{6}$/.test(submittedCode)) {
    return { success: false, message: "Enter the 6-digit confirmation code." };
  }

  // Atomic: verifies the code, counts failed attempts and deletes in one transaction.
  const { data: outcome, error } = await supabase.rpc("confirm_organization_deletion", {
    p_organization_id: organizationId,
    p_code_hash: hashDeletionCode(submittedCode, organizationId, user.id),
  });
  if (error) {
    console.error("Organization deletion failed:", error.code, error.message);
    return { success: false, message: "The organization could not be deleted. Please retry." };
  }
  if (outcome !== "DELETED") {
    return { success: false, message: CONFIRMATION_MESSAGES[String(outcome)] ?? "The organization could not be deleted." };
  }

  revalidatePath("/dashboard/institutions");
  return { success: true, message: "Organization deleted successfully." };
}
