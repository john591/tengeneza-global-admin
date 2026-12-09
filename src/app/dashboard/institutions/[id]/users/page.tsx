
import { redirect, notFound } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

import InviteUserForm from "./components/invite-user-form";

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function InstitutionUsersPage({
  params,
}: PageProps) {
  const { id } = await params;

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: isSuperuser } = await supabase.rpc(
    "is_active_superuser"
  );

  if (isSuperuser !== true) {
    redirect("/dashboard");
  }

  const admin = createAdminClient();

  const { data: organization, error } = await admin
    .from("organizations")
    .select("id, name, slug, status, country_code")
    .eq("id", id)
    .maybeSingle();

  if (error || !organization) {
    notFound();
  }

  return (
    <div className="space-y-8">
      <div>
        <div className="mb-2 text-sm text-gray-500">
          Dashboard / Institutions / {organization.name} / Users
        </div>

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
            <p className="mt-1 text-sm text-gray-500">
              Slug: {organization.slug}
            </p>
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

      {organization.status === "ACTIVE" ? (
        <InviteUserForm
          organizationId={organization.id}
          organizationName={organization.name}
        />
      ) : (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          This institution must be active before you can invite its administrator.
        </div>
      )}
    </div>
  );
}
