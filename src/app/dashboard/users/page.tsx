import { redirect } from "next/navigation";
import { connection } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import UsersTable, { type PlatformUser } from "./components/users-table";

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

  return (
    <section className="mx-auto max-w-7xl space-y-6">
      <div>
        <p className="text-sm font-medium text-teal-700">TENGENEZA GLOBAL ADMIN</p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">User Management</h1>
        <p className="mt-2 text-sm text-slate-500">
          View accounts, update user details, and manage platform access.
        </p>
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
          Unable to load users: {error.message}
        </div>
      ) : data.users.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="font-semibold text-slate-800">No users to display</h2>
          <p className="mt-2 text-sm text-slate-500">Platform accounts will appear here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          <UsersTable
            users={data.users.map((platformUser): PlatformUser => {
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
              };
            })}
            currentUserId={currentUser.id}
          />
          {data.users.length === 100 && (
            <p className="px-1 py-2 text-xs text-slate-500">
              Showing the first 100 accounts.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
