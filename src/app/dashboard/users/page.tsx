import { redirect } from "next/navigation";
import { connection } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import UsersTable, { type InvitationRecord, type MembershipRecord, type OrganizationOption, type PlatformUser, type RoleAssignment, type GlobalAdminRecord } from "./components/users-table";

export default async function UsersPage() {
  await connection();
  const supabase = await createClient();
  const {
    data: { user: currentUser },
  } = await supabase.auth.getUser();

  if (!currentUser) {
    redirect("/login");
  }

  const { data: isSuperuser } = await supabase.rpc("is_active_superuser");
  if (isSuperuser !== true) {
    redirect("/dashboard");
  }

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.listUsers({
    page: 1,
    perPage: 100,
  });
  const authUsers = data?.users ?? [];
  const [roleResult, globalAdminResult, invitationResult, organizationResult, membershipResult] = await Promise.all([
    admin.from("user_roles").select("id, user_id, scope, role, organization_id, created_at, revoked_at").order("created_at", { ascending: false }),
    admin.from("global_admins").select("user_id, status, created_at"),
    admin.from("organization_invitations").select("id, organization_id, email, role, status, auth_user_id, created_at, updated_at").order("created_at", { ascending: false }),
    admin.from("organizations").select("id, name, status").order("name"),
    admin.from("organization_members").select("id, organization_id, user_id, status, is_primary_admin, joined_at, created_at").order("created_at", { ascending: false }),
  ]);
  const organizationNameById = new Map((organizationResult.data ?? []).map((organization) => [organization.id, organization.name]));
  const accountById = new Map(authUsers.map((account) => [account.id, account]));
  const roles: RoleAssignment[] = (roleResult.data ?? []).map((assignment) => {
    const account = accountById.get(assignment.user_id);
    const name = account?.user_metadata?.full_name;
    return {
      id: assignment.id,
      userId: assignment.user_id,
      userName: typeof name === "string" ? name : account?.email ?? assignment.user_id,
      userEmail: account?.email ?? "—",
      scope: assignment.scope,
      role: assignment.role,
      organizationId: assignment.organization_id,
      organizationName: assignment.organization_id ? organizationNameById.get(assignment.organization_id) ?? "Organization unavailable" : "—",
      createdAt: assignment.created_at,
      revokedAt: assignment.revoked_at,
    };
  });
  const globalAdmins: GlobalAdminRecord[] = (globalAdminResult.data ?? []).map((record) => {
    const account = accountById.get(record.user_id);
    const name = account?.user_metadata?.full_name;
    return {
      userId: record.user_id,
      userName: typeof name === "string" ? name : account?.email ?? record.user_id,
      email: account?.email ?? "—",
      status: record.status,
      createdAt: record.created_at,
    };
  });
  const invitations: InvitationRecord[] = (invitationResult.data ?? []).map((invitation) => ({
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    organizationId: invitation.organization_id,
    organizationName: organizationNameById.get(invitation.organization_id) ?? "Organization unavailable",
    createdAt: invitation.created_at,
    updatedAt: invitation.updated_at,
  }));
  const organizations: OrganizationOption[] = (organizationResult.data ?? []).map((organization) => ({
    id: organization.id,
    name: organization.name,
    status: organization.status,
  }));
  const memberships: MembershipRecord[] = (membershipResult.data ?? []).map((membership) => {
    const account = accountById.get(membership.user_id);
    const name = account?.user_metadata?.full_name;
    return {
      id: membership.id,
      userId: membership.user_id,
      userName: typeof name === "string" ? name : account?.email ?? membership.user_id,
      email: account?.email ?? "—",
      organizationId: membership.organization_id,
      organizationName: organizationNameById.get(membership.organization_id) ?? "Organization unavailable",
      status: membership.status,
      isPrimaryAdmin: membership.is_primary_admin,
      joinedAt: membership.joined_at,
      createdAt: membership.created_at,
    };
  });

  return (
    <UsersTable
      users={authUsers.map((platformUser): PlatformUser => {
        const fullName = platformUser.user_metadata?.full_name;
        const organizationName = platformUser.user_metadata?.organization_name;
        return {
          id: platformUser.id,
          fullName: typeof fullName === "string" ? fullName : "",
          email: platformUser.email ?? "",
          createdAt: platformUser.created_at,
          lastSignInAt: platformUser.last_sign_in_at ?? null,
          emailConfirmedAt: platformUser.email_confirmed_at ?? null,
          organizationName: typeof organizationName === "string" ? organizationName : null,
          roles: roles.filter((role) => role.userId === platformUser.id && !role.revokedAt),
          globalAdmin: globalAdmins.find((record) => record.userId === platformUser.id) ?? null,
        };
      })}
      currentUserId={currentUser.id}
      invitations={invitations}
      roles={roles}
      globalAdmins={globalAdmins}
      memberships={memberships}
      organizations={organizations}
      loadError={error?.message ?? roleResult.error?.message ?? globalAdminResult.error?.message ?? invitationResult.error?.message ?? organizationResult.error?.message ?? membershipResult.error?.message ?? ""}
      hasMoreUsers={authUsers.length === 100}
    />
  );
}
