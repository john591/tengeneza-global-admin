
"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath } from "next/cache";

type InviteAdminInput = {
  organizationId: string;
  fullName: string;
  email: string;
};

type ActionResult = {
  success: boolean;
  message: string;
  invitationId?: string;
};

export async function inviteOrganizationAdmin(
  input: InviteAdminInput
): Promise<ActionResult> {
  // 1. Verify the session
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      success: false,
      message: "Your session has expired. Please sign in again.",
    };
  }

  // 2. Verify Superuser permissions
  const { data: isSuperuser, error: roleError } =
    await supabase.rpc("is_active_superuser");

  if (roleError || isSuperuser !== true) {
    return {
      success: false,
      message: "Access denied. Superuser permission is required.",
    };
  }

  // 3. Validate the information
  const organizationId = input.organizationId?.trim();
  const fullName = input.fullName?.trim();
  const email = input.email?.trim().toLowerCase();

  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (
    !organizationId ||
    !uuidRegex.test(organizationId) ||
    !fullName ||
    fullName.length > 150 ||
    !email ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return {
      success: false,
      message: "Please provide valid information.",
    };
  }

  const admin = createAdminClient();

  // 4. Verify the organization
  const { data: organization, error: organizationError } =
    await admin
      .from("organizations")
      .select("id, name, status")
      .eq("id", organizationId)
      .maybeSingle();

  if (organizationError || !organization) {
    return {
      success: false,
      message: "Organization not found.",
    };
  }

  if (organization.status !== "ACTIVE") {
    return {
      success: false,
      message: "The organization must be ACTIVE.",
    };
  }

  // 5. Check for an existing active primary administrator
  const { data: existingAdmin, error: existingAdminError } =
    await admin
      .from("organization_members")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("is_primary_admin", true)
      .eq("status", "ACTIVE")
      .limit(1)
      .maybeSingle();

  if (existingAdminError) {
    return {
      success: false,
      message: "Could not verify the current administrator.",
    };
  }

  if (existingAdmin) {
    return {
      success: false,
      message: "This organization already has an active primary administrator.",
    };
  }

  const corePlatformUrl =
    process.env.CORE_PLATFORM_URL?.trim() ||
    "https://core-platform.tengeneza.app";
  const resendApiKey = process.env.RESEND_API_KEY;
  const resendFromEmail = process.env.RESEND_FROM_EMAIL;
  if (!resendApiKey || !resendFromEmail) {
    return { success: false, message: "Resend email is not configured on the server." };
  }

  // 6. Create the invitation record
  const { data: invitation, error: invitationError } =
    await admin
      .from("organization_invitations")
      .insert({
        organization_id: organizationId,
        email,
        role: "ORG_ADMIN",
        invited_by: user.id,
        status: "PENDING",
      })
      .select("id")
      .single();

  if (invitationError || !invitation) {
    if (invitationError?.code === "23505") {
      return {
        success: false,
        message: "An invitation is already pending for this email at this organization.",
      };
    }

    return {
      success: false,
      message: invitationError?.message ?? "Could not create the invitation.",
    };
  }

  // 7. Prepare the confirmation URL
  let redirectUrl: URL;
  try {
    redirectUrl = new URL("/accept-invitation", corePlatformUrl);
    const isLocalHttp =
      redirectUrl.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(redirectUrl.hostname);
    if (redirectUrl.protocol !== "https:" && !isLocalHttp) {
      throw new Error("Core Platform URL must use HTTPS.");
    }
  } catch {
    await admin
      .from("organization_invitations")
      .update({ status: "FAILED", updated_at: new Date().toISOString() })
      .eq("id", invitation.id);

    return {
      success: false,
      message: "The Core Platform URL is invalid.",
    };
  }
  redirectUrl.searchParams.set("invitation", invitation.id);
  redirectUrl.searchParams.set("organizationId", organizationId);

  // 8. Generate the Supabase Auth link without sending its default email
  const { data: inviteData, error: inviteError } =
    await admin.auth.admin.generateLink({
      type: "invite",
      email,
      options: {
        data: {
          full_name: fullName,
          organization_id: organizationId,
          organization_name: organization.name,
        },
        redirectTo: redirectUrl.toString(),
      },
    });

  if (inviteError || !inviteData.user || !inviteData.properties.action_link) {
    await admin
      .from("organization_invitations")
      .update({
        status: "FAILED",
        updated_at: new Date().toISOString(),
      })
      .eq("id", invitation.id);

    return {
      success: false,
      message: inviteError?.message ?? "Could not generate the invitation link.",
    };
  }

  // 9. Associate the Auth user with the invitation
  const { error: updateError } = await admin
    .from("organization_invitations")
    .update({
      auth_user_id: inviteData.user.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", invitation.id);

  if (updateError) {
    await admin.auth.admin.deleteUser(inviteData.user.id);
    await admin
      .from("organization_invitations")
      .update({ status: "FAILED", updated_at: new Date().toISOString() })
      .eq("id", invitation.id);

    return {
      success: false,
      message: "Could not associate the invited account with the invitation.",
    };
  }

  // 10. Send the invitation email through Resend
  const escapeHtml = (value: string) =>
    value.replace(/[&<>"']/g, (character) => {
      const entities: Record<string, string> = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      };
      return entities[character];
    });

  let emailSent = false;
  try {
    const resendResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: resendFromEmail,
        to: [email],
        subject: `Invitation to join ${organization.name}`,
        html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#1e293b"><h1>You're invited</h1><p>Hello ${escapeHtml(fullName)},</p><p>You have been invited to join <strong>${escapeHtml(organization.name)}</strong> as its primary administrator.</p><p><a href="${escapeHtml(inviteData.properties.action_link)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#123B50;color:#fff;text-decoration:none;font-weight:600">Accept invitation</a></p><p>If you were not expecting this invitation, you can ignore this email.</p></div>`,
      }),
    });
    emailSent = resendResponse.ok;
  } catch {
    emailSent = false;
  }

  if (!emailSent) {
    await admin.auth.admin.deleteUser(inviteData.user.id);
    await admin
      .from("organization_invitations")
      .update({ status: "FAILED", updated_at: new Date().toISOString() })
      .eq("id", invitation.id);

    return {
      success: false,
      message: "Resend could not send the invitation email.",
    };
  }

  revalidatePath(
    `/dashboard/institutions/${organizationId}/users`
  );

  return {
    success: true,
    message: `Invitation sent to ${email}.`,
    invitationId: invitation.id,
  };
}

export async function completeOrganizationInvitation(
  invitationId: string,
  organizationId?: string
) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { success: false, message: "Your invitation session is invalid or expired." };
  }

  const normalizedInvitationId = invitationId.trim();
  const normalizedOrganizationId = organizationId?.trim() ?? "";
  if (!normalizedInvitationId && !normalizedOrganizationId) {
    return { success: false, message: "The invitation link is missing its ID." };
  }

  const admin = createAdminClient();
  let invitationQuery = admin
    .from("organization_invitations")
    .select("id, organization_id, email, role, invited_by, auth_user_id, status")
    .eq("auth_user_id", user.id)
    .eq("email", user.email ?? "");
  invitationQuery = normalizedInvitationId
    ? invitationQuery.eq("id", normalizedInvitationId)
    : invitationQuery.eq("organization_id", normalizedOrganizationId);

  const { data: invitation, error: invitationError } = await invitationQuery.maybeSingle();

  if (invitationError || !invitation) {
    return { success: false, message: "Invitation not found or no longer valid." };
  }
  if (
    invitation.auth_user_id !== user.id ||
    invitation.email.toLowerCase() !== (user.email ?? "").toLowerCase()
  ) {
    return { success: false, message: "This invitation belongs to a different account." };
  }
  if (invitation.status === "ACCEPTED") {
    return { success: true, message: "This invitation has already been accepted." };
  }
  if (invitation.status !== "PENDING") {
    return { success: false, message: "This invitation is no longer pending." };
  }

  const { data: organization, error: organizationError } = await admin
    .from("organizations")
    .select("id, status")
    .eq("id", invitation.organization_id)
    .maybeSingle();
  if (organizationError || !organization || organization.status !== "ACTIVE") {
    return { success: false, message: "This organization is not active." };
  }

  const { data: existingMembership, error: membershipLookupError } = await admin
    .from("organization_members")
    .select("id")
    .eq("organization_id", invitation.organization_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membershipLookupError) {
    return { success: false, message: "Could not verify organization membership." };
  }

  let newMembershipId: string | null = null;
  if (!existingMembership) {
    const { data: membership, error: membershipError } = await admin
      .from("organization_members")
      .insert({
        organization_id: invitation.organization_id,
        user_id: user.id,
        status: "ACTIVE",
        is_primary_admin: invitation.role === "ORG_ADMIN",
        invited_by: invitation.invited_by,
        joined_at: new Date().toISOString(),
      })
      .select("id")
      .single();

    if (membershipError || !membership) {
      return {
        success: false,
        message: membershipError?.message ?? "Could not activate organization membership.",
      };
    }
    newMembershipId = membership.id;
  }

  const { data: existingRole, error: roleLookupError } = await admin
    .from("user_roles")
    .select("id")
    .eq("user_id", user.id)
    .eq("organization_id", invitation.organization_id)
    .eq("role", invitation.role)
    .is("revoked_at", null)
    .maybeSingle();

  if (roleLookupError) {
    if (newMembershipId) {
      await admin.from("organization_members").delete().eq("id", newMembershipId);
    }
    return { success: false, message: "Could not verify the organization role." };
  }

  if (!existingRole) {
    const { error: roleError } = await admin.from("user_roles").insert({
      user_id: user.id,
      scope: "ORGANIZATION",
      role: invitation.role,
      organization_id: invitation.organization_id,
      assigned_by: invitation.invited_by,
    });

    if (roleError) {
      if (newMembershipId) {
        await admin.from("organization_members").delete().eq("id", newMembershipId);
      }
      return { success: false, message: roleError.message };
    }
  }

  const { error: invitationUpdateError } = await admin
    .from("organization_invitations")
    .update({ status: "ACCEPTED", updated_at: new Date().toISOString() })
    .eq("id", invitation.id)
    .eq("status", "PENDING");

  if (invitationUpdateError) {
    return {
      success: false,
      message: "Your access was created, but the invitation status could not be updated.",
    };
  }

  revalidatePath(`/dashboard/institutions/${invitation.organization_id}/users`);
  return { success: true, message: "Invitation accepted. Your organization access is active." };
}
