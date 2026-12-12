import DataModelWorkbench, { type DatabaseModel } from "./components/data-model-workbench";
import { createClient } from "@/lib/supabase/server";

export default async function DataModelPage() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("global_admin_get_data_model");

  return (
    <main className="mx-auto w-full max-w-[1600px] space-y-8">
      <header>
        <p className="text-sm font-medium text-teal-700">TENGENEZA GLOBAL ADMIN</p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Data Model</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-500">
          Explore the database structure and foreign-key relationships. The diagram shows schema only and does not load table records.
        </p>
      </header>

      <DataModelWorkbench
        model={data as DatabaseModel | null}
        schemaError={error?.message ?? ""}
      />
    </main>
  );
}
