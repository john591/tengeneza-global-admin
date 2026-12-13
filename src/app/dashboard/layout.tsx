import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireSuperuser } from "@/lib/auth";
import DashboardShell from "./dashboard-shell";
import { SIDEBAR_COOKIE } from "./sidebar-cookie";
import DashboardLoading from "./loading";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <AuthenticatedDashboard>{children}</AuthenticatedDashboard>
    </Suspense>
  );
}

async function AuthenticatedDashboard({
  children,
}: {
  children: React.ReactNode;
}) {
  // Auth and role checks depend on request cookies and may call Date.now()
  // internally. Keep them out of the cached prerender and run per request.
  await connection();

  const auth = await requireSuperuser();
  if (!auth.ok) {
    redirect(auth.reason === "unauthenticated" ? "/login" : "/login?error=unauthorized");
  }

  const fullName = auth.user.user_metadata?.full_name;
  const cookieStore = await cookies();

  return (
    <DashboardShell
      user={{
        name: typeof fullName === "string" && fullName.trim() ? fullName.trim() : null,
        email: auth.user.email ?? "",
      }}
      environment={process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development"}
      initialCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === "1"}
    >
      {children}
    </DashboardShell>
  );
}
