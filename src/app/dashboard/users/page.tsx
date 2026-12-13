import { redirect } from "next/navigation";
import { connection } from "next/server";

import { requireSuperuser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import UsersTable from "./components/users-table";
import {
  ACCOUNT_STATUSES,
  accountStatus,
  type AccountStatus,
  type GlobalAdminRecord,
  type InvitationRecord,
  type MembershipRecord,
  type OrganizationOption,
  type PlatformUser,
  type RoleAssignment,
  type UserDirectoryQuery,
} from "./types";

const PAGE_SIZE = 25;
/** The access dialogs show the most recent records; older ones stay in the database. */
const DIALOG_LIMIT = 200;

type DirectoryRow = {
  id: string;
  email: string | null;
  full_name: string | null;
  organization_name: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  email_confirmed_at: string | null;
  banned_until: string | null;
  total_count: number;
};

type Account = { name: string; email: string };

function firstParam(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const auth = await requireSuperuser();
  if (!auth.ok) redirect(auth.reason === "unauthenticated" ? "/login" : "/dashboard");

  const params = await searchParams;
  const search = firstParam(params.q).slice(0, 100);
  const statusParam = firstParam(params.status).toUpperCase();
  const status = ACCOUNT_STATUSES.includes(statusParam as AccountStatus) ? (statusParam as AccountStatus) : null;
  const page = Math.max(1, Math.min(10_000, Number.parseInt(firstParam(params.page), 10) || 1));

  const admin = createAdminClient();
  const loadErrors: string[] = [];

  // 1. One page of accounts. The RPC searches auth.users; without the
  //    migration, fall back to Supabase's unsearchable admin listing.
  let rows: DirectoryRow[] = [];
  let total = 0;
  let searchable = true;
  const directory = await auth.supabase.rpc("list_platform_users", {
    p_search: search || null,
    p_status: status,
    p_limit: PAGE_SIZE,
    p_offset: (page - 1) * PAGE_SIZE,
  });
  if (!directory.error) {
    rows = (directory.data ?? []) as DirectoryRow[];
    total = Number(rows[0]?.total_count ?? 0);
  } else if (directory.error.code === "PGRST202") {
    searchable = false;
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    if (error) loadErrors.push("accounts");
    rows = (data?.users ?? []).map((user) => ({
      id: user.id,
      email: user.email ?? null,
      full_name: typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : null,
      organization_name: typeof user.user_metadata?.organization_name === "string" ? user.user_metadata.organization_name : null,
      created_at: user.created_at,
      last_sign_in_at: user.last_sign_in_at ?? null,
      email_confirmed_at: user.email_confirmed_at ?? null,
      banned_until: user.banned_until ?? null,
      total_count: 0,
    }));
    total = data && "total" in data && typeof data.total === "number" ? data.total : (page - 1) * PAGE_SIZE + rows.length;
  } else {
    loadErrors.push("accounts");
  }

  const pageUserIds = rows.map((row) => row.id);

  // 2. Everything else the page and its dialogs need, bounded.
  const [pageRoleResult, globalAdminResult, invitationResult, organizationResult, membershipResult, recentRoleResult] = await Promise.all([
    pageUserIds.length
      ? admin.from("user_roles").select("id, user_id, scope, role, organization_id, created_at, revoked_at").in("user_id", pageUserIds).is("revoked_at", null)
      : Promise.resolve({ data: [], error: null }),
    admin.from("global_admins").select("user_id, status, created_at").order("created_at"),
    admin.from("organization_invitations").select("id, organization_id, email, role, status, created_at, updated_at").order("created_at", { ascending: false }).limit(DIALOG_LIMIT),
    admin.from("organizations").select("id, name, status").order("name"),
    admin.from("organization_members").select("id, organization_id, user_id, status, is_primary_admin, joined_at, created_at").order("created_at", { ascending: false }).limit(DIALOG_LIMIT),
    admin.from("user_roles").select("id, user_id, scope, role, organization_id, created_at, revoked_at").order("created_at", { ascending: false }).limit(DIALOG_LIMIT),
  ]);
  if (pageRoleResult.error) loadErrors.push("roles");
  if (globalAdminResult.error) loadErrors.push("Global Admins");
  if (invitationResult.error) loadErrors.push("invitations");
  if (organizationResult.error) loadErrors.push("organizations");
  if (membershipResult.error) loadErrors.push("memberships");
  if (recentRoleResult.error) loadErrors.push("role history");

  // 3. Name every account referenced by the dialogs, in one query.
  const accounts = new Map<string, Account>(rows.map((row) => [row.id, { name: row.full_name ?? row.email ?? row.id, email: row.email ?? "—" }]));
  const referencedIds = [...new Set([
    ...(globalAdminResult.data ?? []).map((record) => record.user_id),
    ...(membershipResult.data ?? []).map((record) => record.user_id),
    ...(recentRoleResult.data ?? []).map((record) => record.user_id),
  ])].filter((id) => !accounts.has(id));
  if (referencedIds.length && searchable) {
    const { data, error } = await auth.supabase.rpc("list_platform_users", { p_ids: referencedIds, p_limit: 500 });
    if (error) loadErrors.push("account names");
    for (const row of (data ?? []) as DirectoryRow[]) {
      accounts.set(row.id, { name: row.full_name ?? row.email ?? row.id, email: row.email ?? "—" });
    }
  }
  const accountOf = (id: string): Account => accounts.get(id) ?? { name: id, email: "—" };

  const organizationNameById = new Map((organizationResult.data ?? []).map((organization) => [organization.id, organization.name as string]));
  const organizationName = (id: string | null) => (id ? organizationNameById.get(id) ?? "Organization unavailable" : "—");

  const toRole = (assignment: NonNullable<typeof recentRoleResult.data>[number]): RoleAssignment => ({
    id: assignment.id,
    userId: assignment.user_id,
    userName: accountOf(assignment.user_id).name,
    userEmail: accountOf(assignment.user_id).email,
    scope: assignment.scope,
    role: assignment.role,
    organizationId: assignment.organization_id,
    organizationName: organizationName(assignment.organization_id),
    createdAt: assignment.created_at,
    revokedAt: assignment.revoked_at,
  });

  const globalAdmins: GlobalAdminRecord[] = (globalAdminResult.data ?? []).map((record) => ({
    userId: record.user_id,
    userName: accountOf(record.user_id).name,
    email: accountOf(record.user_id).email,
    status: record.status,
    createdAt: record.created_at,
  }));
  const globalAdminById = new Map(globalAdmins.map((record) => [record.userId, record]));

  const rolesByUser = new Map<string, RoleAssignment[]>();
  for (const assignment of pageRoleResult.data ?? []) {
    const list = rolesByUser.get(assignment.user_id) ?? [];
    list.push(toRole(assignment));
    rolesByUser.set(assignment.user_id, list);
  }

  const users: PlatformUser[] = rows.map((row) => ({
    id: row.id,
    fullName: row.full_name ?? "",
    email: row.email ?? "",
    createdAt: row.created_at,
    lastSignInAt: row.last_sign_in_at,
    emailConfirmedAt: row.email_confirmed_at,
    bannedUntil: row.banned_until,
    status: accountStatus({ bannedUntil: row.banned_until, emailConfirmedAt: row.email_confirmed_at }),
    organizationName: row.organization_name,
    roles: rolesByUser.get(row.id) ?? [],
    globalAdmin: globalAdminById.get(row.id) ?? null,
  }));

  const invitations: InvitationRecord[] = (invitationResult.data ?? []).map((invitation) => ({
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    organizationId: invitation.organization_id,
    organizationName: organizationName(invitation.organization_id),
    createdAt: invitation.created_at,
    updatedAt: invitation.updated_at,
  }));
  const organizations: OrganizationOption[] = (organizationResult.data ?? []).map((organization) => ({
    id: organization.id,
    name: organization.name,
    status: organization.status,
  }));
  const memberships: MembershipRecord[] = (membershipResult.data ?? []).map((membership) => ({
    id: membership.id,
    userId: membership.user_id,
    userName: accountOf(membership.user_id).name,
    email: accountOf(membership.user_id).email,
    organizationId: membership.organization_id,
    organizationName: organizationName(membership.organization_id),
    status: membership.status,
    isPrimaryAdmin: membership.is_primary_admin,
    joinedAt: membership.joined_at,
    createdAt: membership.created_at,
  }));

  const query: UserDirectoryQuery = { search: searchable ? search : "", status: searchable ? status : null, page, pageSize: PAGE_SIZE, total, searchable };

  return (
    <UsersTable
      users={users}
      query={query}
      currentUserId={auth.user.id}
      invitations={invitations}
      roles={(recentRoleResult.data ?? []).map(toRole)}
      globalAdmins={globalAdmins}
      memberships={memberships}
      organizations={organizations}
      dialogLimit={DIALOG_LIMIT}
      loadErrors={loadErrors}
    />
  );
}
