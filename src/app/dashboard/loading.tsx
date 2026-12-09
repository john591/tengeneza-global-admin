import { LoaderCircle } from "lucide-react";

export default function DashboardLoading() {
  return (
    <section
      role="status"
      aria-live="polite"
      className="flex min-h-[calc(100vh-80px)] flex-col items-center justify-center gap-4 px-6 text-center"
    >
      <LoaderCircle className="animate-spin text-teal-700" size={36} />
      <div>
        <p className="font-semibold text-slate-800">Loading page...</p>
        <p className="mt-1 text-sm text-slate-500">Please wait a moment.</p>
      </div>
    </section>
  );
}
