
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import OrganizationForm from "../components/organization-form";

export default function NewOrganizationPage() {
  return (
    <Suspense fallback={<OrganizationFormLoading />}>
      <NewOrganizationForm />
    </Suspense>
  );
}

async function NewOrganizationForm() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("countries")
    .select("code, name, currency, timezone")
    .not("iso3", "is", null)
    .gt("subdivision_count", 0)
    .order("name");

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-8">
      {error ? (
        <div role="alert" className="mx-auto max-w-4xl rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
          Unable to load countries: {error.message}. Apply the country migration in Supabase.
        </div>
      ) : (
        <OrganizationForm countries={data ?? []} />
      )}
    </main>
  );
}

function OrganizationFormLoading() {
  return <main className="min-h-screen animate-pulse bg-slate-100 p-8" />;
}
