import PageHeader from "@/components/page-header";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { requireSuperuser } from "@/lib/auth";
import DataModelWorkbench from "./components/data-model-workbench";
import type { DatabaseModel } from "./types";

export default async function DataModelPage() {
  await connection();
  const auth = await requireSuperuser();
  if (!auth.ok) redirect(auth.reason === "unauthenticated" ? "/login" : "/dashboard");

  const { data, error } = await auth.supabase.rpc("global_admin_get_data_model");
  const schemaError = !error ? "" : error.code === "PGRST202"
    ? "The schema functions are missing. Apply the data-model migrations (20261212000600 and 20261213000600) in Supabase, then reload this page."
    : "The database did not return its schema. Reload the page, and check the Supabase logs if the problem persists.";

  return (
    <main className="mx-auto w-full max-w-[1600px] space-y-8">
      <PageHeader title="Data model" description="Tables, relationships and row-level security. The diagram shows structure only and never loads table records." />

      <DataModelWorkbench model={error ? null : (data as DatabaseModel | null)} schemaError={schemaError} />
    </main>
  );
}
