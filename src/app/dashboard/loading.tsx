export default function DashboardLoading() {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-[1400px] space-y-8 p-4 md:p-8">
      <span className="sr-only">Loading page…</span>
      <div className="space-y-3 border-b border-slate-200/80 pb-6">
        <div className="h-7 w-56 animate-pulse rounded-md bg-slate-200/70" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded bg-slate-200/50" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-28 animate-pulse rounded-xl bg-slate-200/50" />)}
      </div>
      <div className="h-80 animate-pulse rounded-xl bg-slate-200/50" />
    </div>
  );
}
