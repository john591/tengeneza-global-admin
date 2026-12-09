import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function UsersPage() {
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
          Review platform accounts and their registration status.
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
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-4 font-semibold">User</th>
                  <th className="px-5 py-4 font-semibold">Email</th>
                  <th className="px-5 py-4 font-semibold">Created</th>
                  <th className="px-5 py-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.users.map((platformUser) => {
                  const fullName = platformUser.user_metadata?.full_name;
                  const name = typeof fullName === "string" ? fullName : "—";
                  const confirmed = Boolean(platformUser.email_confirmed_at);

                  return (
                    <tr key={platformUser.id}>
                      <td className="px-5 py-4 font-medium text-slate-900">{name}</td>
                      <td className="px-5 py-4 text-slate-600">{platformUser.email ?? "—"}</td>
                      <td className="px-5 py-4 text-slate-600">
                        {new Date(platformUser.created_at).toLocaleDateString("en", {
                          year: "numeric",
                          month: "short",
                          day: "numeric",
                        })}
                      </td>
                      <td className="px-5 py-4">
                        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          confirmed
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}>
                          {confirmed ? "Confirmed" : "Pending confirmation"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {data.users.length === 100 && (
            <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
              Showing the first 100 accounts.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
