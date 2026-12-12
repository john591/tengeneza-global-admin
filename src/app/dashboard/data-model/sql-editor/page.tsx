import SqlEditor from "./sql-editor";

export default function SqlEditorPage() {
  return (
    <main className="mx-auto w-full max-w-[1600px] space-y-8">
      <header>
        <p className="text-sm font-medium text-teal-700">TENGENEZA GLOBAL ADMIN / DATA MODEL</p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">SQL Editor</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-500">
          Execute database statements and review their results. Access is restricted to active Global Admins.
        </p>
      </header>
      <SqlEditor />
    </main>
  );
}
