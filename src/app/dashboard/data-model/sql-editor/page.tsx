import PageHeader from "@/components/page-header";
import SqlEditor from "./sql-editor";

export default async function SqlEditorPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { q } = await searchParams;
  const initialQuery = (Array.isArray(q) ? q[0] : q)?.slice(0, 50_000);

  return (
    <main className="mx-auto w-full max-w-[1600px] space-y-8">
      <PageHeader title="SQL editor" description="Run statements against the production database. Read-only by default; every statement is recorded in the audit log." />
      <SqlEditor initialQuery={initialQuery} />
    </main>
  );
}
