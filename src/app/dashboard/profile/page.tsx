import { redirect } from "next/navigation";
import { connection } from "next/server";

import PageHeader from "@/components/page-header";
import { requireSuperuser } from "@/lib/auth";
import ProfileForms from "./profile-forms";

export default async function ProfilePage() {
  await connection();
  const auth = await requireSuperuser();
  if (!auth.ok) redirect(auth.reason === "unauthenticated" ? "/login" : "/dashboard");
  const { user } = auth;
  const fullName = typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "";

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeader title="Your profile" description="Your Global Admin account details and password." />
      <ProfileForms
        initialName={fullName}
        email={user.email ?? ""}
        createdAt={user.created_at}
        lastSignInAt={user.last_sign_in_at ?? null}
      />
    </div>
  );
}
