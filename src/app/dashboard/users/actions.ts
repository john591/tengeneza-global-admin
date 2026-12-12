"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type UserActionResult = { success: boolean; message: string };

async function authorizeSuperuser() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return { userId: null, error: "Your session has expired. Please sign in again." };

  const { data: isSuperuser, error: roleError } = await supabase.rpc("is_active_superuser");
  if (roleError || isSuperuser !== true) {
    return { userId: null, error: "Access denied. Superuser permission is required." };
  }
  return { userId: user.id, error: null };
}

function validUserId(id: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export async function updatePlatformUser(input: {
  id: string;
  fullName: string;
  email: string;
}): Promise<UserActionResult> {
  const authorization = await authorizeSuperuser();
  if (authorization.error) return { success: false, message: authorization.error };

  const id = input.id?.trim();
  const fullName = input.fullName?.trim();
  const email = input.email?.trim().toLowerCase();
  if (!id || !validUserId(id) || !fullName || fullName.length > 150 ||
      !email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, message: "Enter a valid name and email address." };
  }

  const admin = createAdminClient();
  const { data: existing, error: lookupError } = await admin.auth.admin.getUserById(id);
  if (lookupError || !existing.user) {
    return { success: false, message: "The user could not be found." };
  }

  const { error } = await admin.auth.admin.updateUserById(id, {
    email,
    email_confirm: email === existing.user.email?.toLowerCase()
      ? Boolean(existing.user.email_confirmed_at)
      : false,
    user_metadata: {
      ...(existing.user.user_metadata ?? {}),
      full_name: fullName,
    },
  });
  if (error) return { success: false, message: error.message };

  revalidatePath("/dashboard/users");
  return { success: true, message: "User details updated." };
}

export async function deletePlatformUser(id: string, confirmation: string): Promise<UserActionResult> {
  const authorization = await authorizeSuperuser();
  if (authorization.error) return { success: false, message: authorization.error };
  const userId = id?.trim();
  if (!userId || !validUserId(userId)) {
    return { success: false, message: "Select a valid user." };
  }
  if (confirmation !== "DELETE") {
    return { success: false, message: "Type DELETE to confirm account removal." };
  }
  if (userId === authorization.userId) {
    return { success: false, message: "You cannot delete the account you are currently using." };
  }

  const { error } = await createAdminClient().auth.admin.deleteUser(userId);
  if (error) return { success: false, message: error.message };

  revalidatePath("/dashboard/users");
  return { success: true, message: "User account deleted." };
}

export async function createPlatformUser(input: {
  fullName: string;
  email: string;
  password: string;
}): Promise<UserActionResult> {
  const authorization = await authorizeSuperuser();
  if (authorization.error || !authorization.userId) {
    return { success: false, message: authorization.error ?? "Access denied." };
  }
  const fullName = input.fullName?.trim();
  const email = input.email?.trim().toLowerCase();
  const password = input.password ?? "";
  if (!fullName || fullName.length > 150 || !email || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 72) {
    return { success: false, message: "Enter a name, valid email, and password of at least 8 characters." };
  }

  const { error } = await createAdminClient().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error) return { success: false, message: error.message };
  revalidatePath("/dashboard/users");
  return { success: true, message: "User account created." };
}

export async function setGlobalAdminStatus(
  targetUserId: string,
  status: "ACTIVE" | "SUSPENDED" | "REMOVED"
): Promise<UserActionResult> {
  const authorization = await authorizeSuperuser();
  if (authorization.error || !authorization.userId) {
    return { success: false, message: authorization.error ?? "Access denied." };
  }
  if (!validUserId(targetUserId)) return { success: false, message: "Select a valid user." };
  if (targetUserId === authorization.userId && status !== "ACTIVE") {
    return { success: false, message: "You cannot suspend or remove your own Global Admin access." };
  }

  const admin = createAdminClient();
  if (status === "REMOVED") {
    const { error } = await admin.from("global_admins").delete().eq("user_id", targetUserId);
    if (error) return { success: false, message: error.message };
  } else {
    const { error } = await admin.from("global_admins").upsert({
      user_id: targetUserId,
      status,
      created_by: authorization.userId,
    }, { onConflict: "user_id" });
    if (error) return { success: false, message: error.message };
  }
  revalidatePath("/dashboard/users");
  return { success: true, message: status === "REMOVED" ? "Global Admin access removed." : `Global Admin access set to ${status}.` };
}

export async function assignOrganizationRoles(input: {
  userId: string;
  organizationId: string;
  roles: string[];
}): Promise<UserActionResult> {
  const authorization = await authorizeSuperuser();
  if (authorization.error || !authorization.userId) {
    return { success: false, message: authorization.error ?? "Access denied." };
  }
  const userId = input.userId?.trim();
  const organizationId = input.organizationId?.trim();
  const roles = [...new Set((input.roles ?? []).map((role) => role.trim().toUpperCase()).filter(Boolean))];
  if (!userId || !validUserId(userId) || !organizationId || !validUserId(organizationId)) {
    return { success: false, message: "Select a valid user and organization." };
  }
  if (!roles.length || roles.some((role) => !/^[A-Z][A-Z0-9_]{1,49}$/.test(role))) {
    return { success: false, message: "Enter one or more role names using letters, numbers, and underscores." };
  }

  const admin = createAdminClient();
  const [{ data: organization, error: organizationError }, { data: target, error: userError }] = await Promise.all([
    admin.from("organizations").select("id, status").eq("id", organizationId).maybeSingle(),
    admin.auth.admin.getUserById(userId),
  ]);
  if (organizationError || !organization) return { success: false, message: "Organization not found." };
  if (organization.status !== "ACTIVE") return { success: false, message: "Roles can only be assigned in an active organization." };
  if (userError || !target.user) return { success: false, message: "User not found." };

  const isPrimaryAdminRole = roles.includes("ORG_ADMIN");
  if (isPrimaryAdminRole) {
    const { data: otherPrimaryAdmin, error: primaryAdminError } = await admin
      .from("organization_members")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("is_primary_admin", true)
      .eq("status", "ACTIVE")
      .neq("user_id", userId)
      .limit(1)
      .maybeSingle();
    if (primaryAdminError) return { success: false, message: "Could not check the organization's primary administrator." };
    if (otherPrimaryAdmin) return { success: false, message: "This organization already has an active primary administrator." };
  }

  const { data: membership, error: membershipError } = await admin
    .from("organization_members")
    .select("id, status")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (membershipError) return { success: false, message: "Could not check organization membership." };
  if (membership && membership.status !== "ACTIVE") {
    return { success: false, message: "This user's organization membership is not active." };
  }
  if (!membership) {
    const { error } = await admin.from("organization_members").insert({
      organization_id: organizationId,
      user_id: userId,
      status: "ACTIVE",
      is_primary_admin: isPrimaryAdminRole,
      invited_by: authorization.userId,
      joined_at: new Date().toISOString(),
    });
    if (error) return { success: false, message: error.message };
  } else if (isPrimaryAdminRole) {
    const { error } = await admin.from("organization_members")
      .update({ is_primary_admin: true })
      .eq("organization_id", organizationId)
      .eq("user_id", userId);
    if (error) return { success: false, message: error.message };
  }

  const { data: existingRoles, error: existingRolesError } = await admin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("organization_id", organizationId)
    .is("revoked_at", null);
  if (existingRolesError) return { success: false, message: "Could not load current roles." };
  const activeRoles = new Set((existingRoles ?? []).map((entry) => entry.role.toUpperCase()));
  const missingRoles = roles.filter((role) => !activeRoles.has(role));
  if (missingRoles.length) {
    const { error } = await admin.from("user_roles").insert(missingRoles.map((role) => ({
      user_id: userId,
      scope: "ORGANIZATION",
      role,
      organization_id: organizationId,
      assigned_by: authorization.userId,
    })));
    if (error) return { success: false, message: error.message };
  }
  revalidatePath("/dashboard/users");
  return { success: true, message: missingRoles.length ? "Roles assigned." : "The user already has those roles." };
}

export async function revokeOrganizationRole(roleId: string): Promise<UserActionResult> {
  const authorization = await authorizeSuperuser();
  if (authorization.error) return { success: false, message: authorization.error };
  if (!validUserId(roleId)) return { success: false, message: "Select a valid role assignment." };
  const admin = createAdminClient();
  const { data: role, error: lookupError } = await admin
    .from("user_roles")
    .select("user_id, organization_id, scope, role")
    .eq("id", roleId)
    .is("revoked_at", null)
    .maybeSingle();
  if (lookupError || !role) return { success: false, message: "Active role assignment not found." };
  if (role.scope !== "ORGANIZATION" || !role.organization_id) {
    return { success: false, message: "Only organization-scoped roles can be revoked here." };
  }
  const { error } = await admin
    .from("user_roles")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", roleId)
    .is("revoked_at", null);
  if (error) return { success: false, message: error.message };
  if (role.role === "ORG_ADMIN" && role.organization_id) {
    const { data: otherAdmin, error: otherAdminError } = await admin
      .from("user_roles")
      .select("id")
      .eq("user_id", role.user_id)
      .eq("organization_id", role.organization_id)
      .eq("role", "ORG_ADMIN")
      .is("revoked_at", null)
      .limit(1)
      .maybeSingle();
    if (!otherAdminError && !otherAdmin) {
      await admin.from("organization_members")
        .update({ is_primary_admin: false })
        .eq("organization_id", role.organization_id)
        .eq("user_id", role.user_id);
    }
  }
  revalidatePath("/dashboard/users");
  return { success: true, message: "Role assignment revoked." };
}

export async function updateInvitationStatus(
  invitationId: string,
  status: "PENDING" | "FAILED"
): Promise<UserActionResult> {
  const authorization = await authorizeSuperuser();
  if (authorization.error) return { success: false, message: authorization.error };
  if (!validUserId(invitationId)) return { success: false, message: "Select a valid invitation." };
  const { data: invitation, error: lookupError } = await createAdminClient()
    .from("organization_invitations")
    .select("id, status")
    .eq("id", invitationId)
    .maybeSingle();
  if (lookupError || !invitation) return { success: false, message: "Invitation not found." };
  if (invitation.status === "ACCEPTED") return { success: false, message: "Accepted invitations cannot be changed." };
  const { error } = await createAdminClient()
    .from("organization_invitations")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", invitationId);
  if (error) return { success: false, message: error.message };
  revalidatePath("/dashboard/users");
  return { success: true, message: `Invitation status set to ${status}.` };
}

export async function updateOrganizationMemberStatus(
  membershipId: string,
  status: "ACTIVE" | "SUSPENDED" | "REMOVED"
): Promise<UserActionResult> {
  const authorization = await authorizeSuperuser();
  if (authorization.error) return { success: false, message: authorization.error };
  if (!validUserId(membershipId)) return { success: false, message: "Select a valid organization membership." };

  const admin = createAdminClient();
  const { data: membership, error: lookupError } = await admin
    .from("organization_members")
    .select("id, user_id, organization_id, status")
    .eq("id", membershipId)
    .maybeSingle();
  if (lookupError || !membership) return { success: false, message: "Organization membership not found." };

  if (status === "ACTIVE") {
    const { data: organization, error: organizationError } = await admin
      .from("organizations")
      .select("status")
      .eq("id", membership.organization_id)
      .maybeSingle();
    if (organizationError || organization?.status !== "ACTIVE") {
      return { success: false, message: "Only members of an active organization can be activated." };
    }
  }

  if (status !== "ACTIVE") {
    const { error: revokeError } = await admin
      .from("user_roles")
      .update({ revoked_at: new Date().toISOString() })
      .eq("user_id", membership.user_id)
      .eq("organization_id", membership.organization_id)
      .is("revoked_at", null);
    if (revokeError) return { success: false, message: `Could not revoke this member's organization roles: ${revokeError.message}` };
  }

  const { error: updateError } = await admin
    .from("organization_members")
    .update({
      status,
      ...(status === "ACTIVE" ? {} : { is_primary_admin: false }),
    })
    .eq("id", membershipId);
  if (updateError) return { success: false, message: updateError.message };

  revalidatePath("/dashboard/users");
  return { success: true, message: `Organization member status set to ${status}.` };
}
