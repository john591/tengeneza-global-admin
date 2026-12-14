
import { redirect, notFound } from "next/navigation";
import Link from "next/link";

import { requireSuperuser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantUrl } from "@/lib/institutions/tenant-url";
import TenantLink from "@/components/tenant-link";

import InstitutionUsersManager, { type InstitutionInvitation, type InstitutionUser } from "./components/institution-users-manager";

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function InstitutionUsersPage({
  params,
}: PageProps) {
  const { id } = await params;

  const auth = await requireSuperuser();
  if (!auth.ok) redirect(auth.reason === "unauthenticated" ? "/login" : "/dashboard");
  const admin = createAdminClient();

  const { data: organization, error } = await admin
    .from("organizations")
    .select("id, name, slug, status, country_code")
    .eq("id", id)
    .maybeSingle();

  if (error || !organization) {
    notFound();
  }

  const [membershipResult, roleResult, invitationResult] = await Promise.all([
    admin
      .from("organization_members")
      .select("id, user_id, status, is_primary_admin, joined_at, created_at")
      .eq("organization_id", organization.id)
      .order("created_at", { ascending: false }),
    admin
      .from("user_roles")
      .select("user_id, role")
      .eq("organization_id", organization.id)
      .eq("scope", "ORGANIZATION")
      .is("revoked_at", null),
    admin
      .from("organization_invitations")
      .select("id, email, role, status, created_at, updated_at")
      .eq("organization_id", organization.id)
      .order("created_at", { ascending: false }),
  ]);

  const memberships = membershipResult.data ?? [];
  const accounts = await Promise.all(
    memberships.map(async (membership) => {
      const { data } = await admin.auth.admin.getUserById(membership.user_id);
      return [membership.user_id, data.user] as const;
    })
  );
  const accountById = new Map(accounts);
  const rolesByUserId = new Map<string, string[]>();
  for (const role of roleResult.data ?? []) {
    const assigned = rolesByUserId.get(role.user_id) ?? [];
    assigned.push(role.role);
    rolesByUserId.set(role.user_id, assigned);
  }

  const institutionUsers: InstitutionUser[] = memberships.map((membership) => {
    const account = accountById.get(membership.user_id);
    const metadataName = account?.user_metadata?.full_name;
    return {
      membershipId: membership.id,
      userId: membership.user_id,
      fullName: typeof metadataName === "string" ? metadataName : account?.email ?? "User unavailable",
      email: account?.email ?? "—",
      status: membership.status,
      isPrimaryAdmin: membership.is_primary_admin,
      joinedAt: membership.joined_at,
      createdAt: membership.created_at,
      roles: rolesByUserId.get(membership.user_id) ?? [],
    };
  });
  const tenant = tenantUrl(organization.slug);
  const availableRoles =[...new Set((roleResult.data ?? []).map((role) => role.role))];
  const invitations: InstitutionInvitation[] = (invitationResult.data ?? []).map((invitation) => ({
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    createdAt: invitation.created_at,
    updatedAt: invitation.updated_at,
  }));

  return (
    <div className="space-y-8">
      <div>
        <nav aria-label="Breadcrumb" className="mb-2 text-sm text-gray-500">
          <ol className="flex flex-wrap items-center gap-2">
            <li><Link href="/dashboard" className="hover:text-teal-700 hover:underline">Dashboard</Link></li>
            <li aria-hidden="true">/</li>
            <li><Link href="/dashboard/institutions" className="hover:text-teal-700 hover:underline">Institutions</Link></li>
            <li aria-hidden="true">/</li>
            <li><Link href={`/dashboard/institutions/${organization.id}`} className="hover:text-teal-700 hover:underline">{organization.name}</Link></li>
            <li aria-hidden="true">/</li>
            <li><Link href={`/dashboard/institutions/${organization.id}/users`} aria-current="page" className="font-medium text-gray-700 hover:text-teal-700 hover:underline">Users</Link></li>
          </ol>
        </nav>

        <h1 className="text-2xl font-bold text-gray-900">
          User Management
        </h1>

        <p className="mt-2 text-sm text-gray-500">
          Manage access and administrators for{" "}
          {organization.name}.
        </p>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-semibold text-gray-900">
              {organization.name}
            </h2>
            <div className="mt-1">
              {tenant ? (
                <TenantLink href={tenant.href} label={tenant.label} />
              ) : (
                <p className="text-sm text-gray-500">Slug: {organization.slug}</p>
              )}
            </div>
          </div>

          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              organization.status === "ACTIVE"
                ? "bg-green-100 text-green-700"
                : "bg-gray-100 text-gray-700"
            }`}
          >
            {organization.status}
          </span>
        </div>
      </div>

      <InstitutionUsersManager
        organizationId={organization.id}
        organizationName={organization.name}
        organizationActive={organization.status === "ACTIVE"}
        users={institutionUsers}
        availableRoles={availableRoles}
        invitations={invitations}
        loadError={membershipResult.error?.message ?? roleResult.error?.message ?? invitationResult.error?.message ?? ""}
      />
    </div>
  );
}
