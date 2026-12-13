"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditEvent } from "@/lib/audit";
import { requireSuperuser } from "@/lib/auth";
import { isEmailConfigured } from "@/lib/email/resend";
import { invitationRedirectUrl, sendInvitationEmail } from "@/lib/email/invitation";
import {
  authErrorMessage,
  isUuid,
  normalizeEmail,
  normalizeFullName,
  parseRoleNames,
  passwordProblem,
  userErrorMessage,
} from "@/lib/users/validation";

type UserActionResult = { success: boolean; message: string };
type MembershipStatus = "ACTIVE" | "SUSPENDED" | "REMOVED";

const USERS_PATH = "/dashboard/users";
/** Supabase has no permanent ban; 100 years is effectively indefinite. */
const DISABLED_BAN_DURATION = "876000h";

async function authorize() {
  const auth = await requireSuperuser();
  if (auth.ok) return { ok: true as const, userId: auth.user.id, supabase: auth.supabase };
  return {
    ok: false as const,
    result: {
      success: false,
      message: auth.reason === "unauthenticated"
        ? "Your session has expired. Please sign in again."
        : "Access denied. Superuser permission is required.",
    },
  };
}

function fail(message: string): UserActionResult {
  return { success: false, message };
}

function fullNameOf(metadata: Record<string, unknown> | undefined) {
  return typeof metadata?.full_name === "string" ? metadata.full_name : null;
}

// Accounts ---------------------------------------------------------------

export async function updatePlatformUser(input: {
  id: string;
  fullName: string;
  email: string;
}): Promise<UserActionResult> {
  const auth = await authorize();
  if (!auth.ok) return auth.result;

  const id = input.id?.trim();
  const fullName = normalizeFullName(input.fullName);
  const email = normalizeEmail(input.email);
  if (!isUuid(id) || !fullName || !email) return fail("Enter a valid name and email address.");

  const admin = createAdminClient(auth.userId);
  const { data: existing, error: lookupError } = await admin.auth.admin.getUserById(id);
  if (lookupError || !existing.user) return fail("The user could not be found.");

  const emailChanged = email !== existing.user.email?.toLowerCase();
  const { error } = await admin.auth.admin.updateUserById(id, {
    email,
    // A new address must be confirmed again by its owner.
    email_confirm: emailChanged ? false : Boolean(existing.user.email_confirmed_at),
    user_metadata: { ...(existing.user.user_metadata ?? {}), full_name: fullName },
  });
  if (error) return fail(authErrorMessage(error, "The user could not be updated."));

  await recordAuditEvent({
    actorUserId: auth.userId,
    action: "UPDATE",
    tableSchema: "auth",
    tableName: "users",
    recordKey: { id },
    oldData: { email: existing.user.email ?? null, full_name: fullNameOf(existing.user.user_metadata) },
    newData: { email, full_name: fullName },
  });
  revalidatePath(USERS_PATH);
  return { success: true, message: emailChanged ? "User updated. The new email address must be confirmed." : "User details updated." };
}

export async function createPlatformUser(input: {
  fullName: string;
  email: string;
  password: string;
}): Promise<UserActionResult> {
  const auth = await authorize();
  if (!auth.ok) return auth.result;

  const fullName = normalizeFullName(input.fullName);
  const email = normalizeEmail(input.email);
  if (!fullName || !email) return fail("Enter a name and a valid email address.");
  const password = typeof input.password === "string" ? input.password : "";
  const problem = passwordProblem(password, { email, fullName });
  if (problem) return fail(problem);

  const { data: created, error } = await createAdminClient(auth.userId).auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error || !created.user) return fail(authErrorMessage(error, "The account could not be created."));

  await recordAuditEvent({
    actorUserId: auth.userId,
    action: "INSERT",
    tableSchema: "auth",
    tableName: "users",
    recordKey: { id: created.user.id },
    newData: { email, full_name: fullName },
  });
  revalidatePath(USERS_PATH);
  return { success: true, message: `Account created for ${email}. Share the temporary password through a secure channel.` };
}

/**
 * Explains why an account cannot be deleted or disabled, or returns null.
 * Global Admins and primary administrators of open organizations must be
 * handed over first so no organization or the platform is left unmanaged.
 */
async function accountDependencyProblem(admin: ReturnType<typeof createAdminClient>, userId: string, action: "delete" | "disable") {
  const [{ data: globalAdmin, error: adminError }, { data: primary, error: primaryError }] = await Promise.all([
    admin.from("global_admins").select("status").eq("user_id", userId).maybeSingle(),
    admin.from("organization_members")
      .select("organization_id, organizations!inner(name, status)")
      .eq("user_id", userId)
      .eq("is_primary_admin", true)
      .eq("status", "ACTIVE")
      .neq("organizations.status", "CLOSED")
      .limit(1),
  ]);
  if (adminError || primaryError) return "Could not check this account's responsibilities. Try again.";
  if (globalAdmin?.status === "ACTIVE") {
    return `Remove or suspend this user's Global Admin access before you ${action} the account.`;
  }
  const organization = primary?.[0]?.organizations as { name?: string } | { name?: string }[] | undefined;
  const organizationName = Array.isArray(organization) ? organization[0]?.name : organization?.name;
  if (primary?.length) {
    return `This user is the primary administrator of ${organizationName ?? "an organization"}. Assign another primary administrator before you ${action} the account.`;
  }
  return null;
}

export async function deletePlatformUser(id: string, confirmation: string): Promise<UserActionResult> {
  const auth = await authorize();
  if (!auth.ok) return auth.result;

  const userId = id?.trim();
  if (!isUuid(userId)) return fail("Select a valid user.");
  if (confirmation !== "DELETE") return fail("Type DELETE to confirm account removal.");
  if (userId === auth.userId) return fail("You cannot delete the account you are currently using.");

  const admin = createAdminClient(auth.userId);
  const { data: target, error: lookupError } = await admin.auth.admin.getUserById(userId);
  if (lookupError || !target.user) return fail("The user could not be found.");

  const problem = await accountDependencyProblem(admin, userId, "delete");
  if (problem) return fail(problem);

  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) return fail(authErrorMessage(error, "The account could not be deleted."));

  await recordAuditEvent({
    actorUserId: auth.userId,
    action: "DELETE",
    tableSchema: "auth",
    tableName: "users",
    recordKey: { id: userId },
    oldData: { email: target.user.email ?? null, full_name: fullNameOf(target.user.user_metadata) },
  });
  revalidatePath(USERS_PATH);
  return { success: true, message: "User account deleted." };
}

/** Disables (bans) or re-enables sign-in for an account, keeping its data. */
export async function setPlatformUserAccess(id: string, access: "DISABLED" | "ENABLED"): Promise<UserActionResult> {
  const auth = await authorize();
  if (!auth.ok) return auth.result;

  const userId = id?.trim();
  if (!isUuid(userId) || (access !== "DISABLED" && access !== "ENABLED")) return fail("Select a valid user.");
  if (userId === auth.userId && access === "DISABLED") return fail("You cannot disable the account you are currently using.");

  const admin = createAdminClient(auth.userId);
  const { data: target, error: lookupError } = await admin.auth.admin.getUserById(userId);
  if (lookupError || !target.user) return fail("The user could not be found.");

  if (access === "DISABLED") {
    const problem = await accountDependencyProblem(admin, userId, "disable");
    if (problem) return fail(problem);
  }

  const { error } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: access === "DISABLED" ? DISABLED_BAN_DURATION : "none",
  });
  if (error) return fail(authErrorMessage(error, "The account access could not be changed."));

  await recordAuditEvent({
    actorUserId: auth.userId,
    action: "UPDATE",
    tableSchema: "auth",
    tableName: "users",
    recordKey: { id: userId },
    oldData: { banned_until: target.user.banned_until ?? null },
    newData: { access },
  });
  revalidatePath(USERS_PATH);
  return {
    success: true,
    message: access === "DISABLED"
      ? "Account disabled. The user can no longer sign in; existing sessions end when their token expires."
      : "Account re-enabled.",
  };
}

// Global Admin -----------------------------------------------------------

export async function setGlobalAdminStatus(targetUserId: string, status: MembershipStatus): Promise<UserActionResult> {
  const auth = await authorize();
  if (!auth.ok) return auth.result;
  if (!isUuid(targetUserId)) return fail("Select a valid user.");
  if (targetUserId === auth.userId && status !== "ACTIVE") {
    return fail("You cannot suspend or remove your own Global Admin access.");
  }

  // Runs in one transaction with a table lock, so the platform can never be
  // left without an active Global Admin.
  const { error } = await auth.supabase.rpc("set_global_admin_status", { p_user_id: targetUserId, p_status: status });
  if (error) return fail(userErrorMessage(error, "Global Admin access could not be changed."));

  revalidatePath(USERS_PATH);
  return {
    success: true,
    message: status === "REMOVED" ? "Global Admin access removed." : `Global Admin access set to ${status.toLowerCase()}.`,
  };
}

// Organization roles and memberships ---------------------------------------

export async function assignOrganizationRoles(input: {
  userId: string;
  organizationId: string;
  roles: string[];
}): Promise<UserActionResult> {
  const auth = await authorize();
  if (!auth.ok) return auth.result;

  const userId = input.userId?.trim();
  const organizationId = input.organizationId?.trim();
  if (!isUuid(userId) || !isUuid(organizationId)) return fail("Select a valid user and organization.");
  const roles = parseRoleNames(input.roles);
  if (!roles) return fail("Enter 1–20 role names using capital letters, numbers, and underscores.");

  const { data, error } = await auth.supabase.rpc("assign_organization_roles", {
    p_user_id: userId,
    p_organization_id: organizationId,
    p_roles: roles,
  });
  if (error) return fail(userErrorMessage(error, "The roles could not be assigned."));

  const added = typeof data?.added === "number" ? data.added : 0;
  revalidatePath(USERS_PATH);
  revalidatePath(`/dashboard/institutions/${organizationId}/users`);
  return { success: true, message: added ? `${added} role${added === 1 ? "" : "s"} assigned.` : "The user already has those roles." };
}

export async function revokeOrganizationRole(roleId: string): Promise<UserActionResult> {
  const auth = await authorize();
  if (!auth.ok) return auth.result;
  if (!isUuid(roleId)) return fail("Select a valid role assignment.");

  const { error } = await auth.supabase.rpc("revoke_organization_role", { p_role_id: roleId });
  if (error) return fail(userErrorMessage(error, "The role could not be revoked."));

  revalidatePath(USERS_PATH);
  return { success: true, message: "Role assignment revoked." };
}

export async function updateOrganizationMemberStatus(membershipId: string, status: MembershipStatus): Promise<UserActionResult> {
  const auth = await authorize();
  if (!auth.ok) return auth.result;
  if (!isUuid(membershipId)) return fail("Select a valid organization membership.");

  // Status change and role revocation happen in the same transaction.
  const { error } = await auth.supabase.rpc("set_organization_member_status", {
    p_membership_id: membershipId,
    p_status: status,
  });
  if (error) return fail(userErrorMessage(error, "The membership could not be updated."));

  revalidatePath(USERS_PATH);
  return { success: true, message: `Organization membership set to ${status.toLowerCase()}.` };
}

// Invitations ------------------------------------------------------------

export async function updateInvitationStatus(invitationId: string, status: "PENDING" | "FAILED"): Promise<UserActionResult> {
  const auth = await authorize();
  if (!auth.ok) return auth.result;
  if (!isUuid(invitationId) || (status !== "PENDING" && status !== "FAILED")) return fail("Select a valid invitation.");

  const { data, error } = await createAdminClient(auth.userId)
    .from("organization_invitations")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", invitationId)
    .neq("status", "ACCEPTED")
    .select("id")
    .maybeSingle();
  if (error) return fail("The invitation could not be updated.");
  if (!data) return fail("Invitation not found, or it has already been accepted.");

  revalidatePath(USERS_PATH);
  return { success: true, message: `Invitation status set to ${status.toLowerCase()}.` };
}

export async function deleteOrganizationInvitation(invitationId: string): Promise<UserActionResult> {
  const auth = await authorize();
  if (!auth.ok) return auth.result;
  if (!isUuid(invitationId)) return fail("Select a valid invitation.");

  const { data: deleted, error } = await createAdminClient(auth.userId)
    .from("organization_invitations")
    .delete()
    .eq("id", invitationId)
    .neq("status", "ACCEPTED")
    .select("id, organization_id")
    .maybeSingle();
  if (error) return fail("The invitation could not be deleted.");
  if (!deleted) return fail("This invitation has already been accepted or deleted.");

  revalidatePath(USERS_PATH);
  revalidatePath(`/dashboard/institutions/${deleted.organization_id}/users`);
  return { success: true, message: "Invitation deleted." };
}

export async function resendOrganizationInvitation(invitationId: string): Promise<UserActionResult> {
  const auth = await authorize();
  if (!auth.ok) return auth.result;
  if (!isUuid(invitationId)) return fail("Select a valid invitation.");
  if (!isEmailConfigured()) return fail("Email sending is not configured on the server.");

  const admin = createAdminClient(auth.userId);
  const { data: invitation, error: invitationError } = await admin
    .from("organization_invitations")
    .select("id, organization_id, email, role, status, auth_user_id, organizations(id, name, status)")
    .eq("id", invitationId)
    .maybeSingle();
  if (invitationError || !invitation) return fail("Invitation not found.");
  if (invitation.status !== "PENDING" && invitation.status !== "FAILED") {
    return fail("Only pending or failed invitations can be resent.");
  }
  const organization = (Array.isArray(invitation.organizations) ? invitation.organizations[0] : invitation.organizations) as
    { id: string; name: string; status: string } | null;
  if (!organization) return fail("The invitation's institution could not be found.");
  if (organization.status !== "ACTIVE") return fail("Activate the institution before resending its invitation.");

  const redirectUrl = invitationRedirectUrl(invitation.id, organization.id);
  if (!redirectUrl) return fail("The Core Platform URL is invalid.");

  const { data: existingAccount } = invitation.auth_user_id
    ? await admin.auth.admin.getUserById(invitation.auth_user_id)
    : { data: { user: null } };
  const fullName = fullNameOf(existingAccount?.user?.user_metadata) ?? invitation.email;

  // Prefer a fresh invite link. If the email is already registered Supabase
  // refuses that, so fall back to a magic link to the same acceptance route.
  let generated = await admin.auth.admin.generateLink({
    type: "invite",
    email: invitation.email,
    options: {
      data: { full_name: fullName, organization_id: organization.id, organization_name: organization.name },
      redirectTo: redirectUrl.toString(),
    },
  });
  if (generated.error) {
    generated = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: invitation.email,
      options: { redirectTo: redirectUrl.toString() },
    });
  }
  if (generated.error || !generated.data.user || !generated.data.properties.action_link) {
    return fail("Could not generate a fresh invitation link.");
  }

  const sent = await sendInvitationEmail({
    to: invitation.email,
    fullName,
    organizationName: organization.name,
    role: invitation.role,
    actionLink: generated.data.properties.action_link,
    heading: "Your invitation is ready",
  });
  if (!sent) return fail("The invitation email could not be sent.");

  const { data: updated, error: updateError } = await admin.from("organization_invitations")
    .update({ status: "PENDING", auth_user_id: generated.data.user.id, updated_at: new Date().toISOString() })
    .eq("id", invitation.id)
    .neq("status", "ACCEPTED")
    .select("id")
    .maybeSingle();
  if (updateError) return fail("The invitation email was sent, but its record could not be updated.");
  if (!updated) return fail("The email was sent, but this invitation is no longer available to update.");

  revalidatePath(USERS_PATH);
  revalidatePath(`/dashboard/institutions/${organization.id}/users`);
  return { success: true, message: `Invitation resent to ${invitation.email}.` };
}
