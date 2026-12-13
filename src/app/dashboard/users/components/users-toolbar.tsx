import Link from "next/link";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";

import { ACCOUNT_STATUSES, type UserDirectoryQuery } from "../types";

const STATUS_LABELS = { ACTIVE: "Active", PENDING: "Pending confirmation", DISABLED: "Disabled" } as const;

function href(query: UserDirectoryQuery, page: number) {
  const params = new URLSearchParams();
  if (query.search) params.set("q", query.search);
  if (query.status) params.set("status", query.status);
  if (page > 1) params.set("page", String(page));
  const value = params.toString();
  return value ? `/dashboard/users?${value}` : "/dashboard/users";
}

/** Search and status filter. A plain GET form: works without JavaScript and keeps the URL shareable. */
export function UsersSearchForm({ query }: { query: UserDirectoryQuery }) {
  if (!query.searchable) {
    return (
      <p role="note" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        Search and filters need the latest user-management migration (20261213000500). Until it is applied, accounts are listed page by page without search.
      </p>
    );
  }
  return (
    <form method="get" action="/dashboard/users" role="search" className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end">
      <label className="block min-w-0 flex-1 text-sm font-medium text-slate-700">
        Search
        <span className="relative mt-1.5 block">
          <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input name="q" type="search" defaultValue={query.search} maxLength={100} placeholder="Name, email, or account ID" className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" />
        </span>
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Status
        <select name="status" defaultValue={query.status ?? ""} className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm sm:w-56">
          <option value="">All accounts</option>
          {ACCOUNT_STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
        </select>
      </label>
      <div className="flex gap-2">
        <button type="submit" className="cursor-pointer rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">Apply</button>
        {(query.search || query.status) && (
          <Link href="/dashboard/users" className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Clear</Link>
        )}
      </div>
    </form>
  );
}

export function UsersPagination({ query, shown }: { query: UserDirectoryQuery; shown: number }) {
  const pageCount = Math.max(1, Math.ceil(query.total / query.pageSize));
  const from = shown ? (query.page - 1) * query.pageSize + 1 : 0;
  const to = (query.page - 1) * query.pageSize + shown;
  const linkClass = "inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50";
  const disabledClass = "inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-300";

  return (
    <nav aria-label="Account pages" className="flex flex-col items-center justify-between gap-3 px-1 sm:flex-row">
      <p className="text-sm text-slate-500" aria-live="polite">
        {query.total ? <>Showing <strong className="text-slate-800">{from}–{to}</strong> of <strong className="text-slate-800">{query.total}</strong> accounts</> : "No accounts"}
      </p>
      <div className="flex items-center gap-2">
        {query.page > 1
          ? <Link href={href(query, query.page - 1)} className={linkClass} rel="prev"><ChevronLeft size={16} /> Previous</Link>
          : <span className={disabledClass} aria-disabled="true"><ChevronLeft size={16} /> Previous</span>}
        <span className="text-sm text-slate-500">Page {Math.min(query.page, pageCount)} of {pageCount}</span>
        {query.page < pageCount
          ? <Link href={href(query, query.page + 1)} className={linkClass} rel="next">Next <ChevronRight size={16} /></Link>
          : <span className={disabledClass} aria-disabled="true">Next <ChevronRight size={16} /></span>}
      </div>
    </nav>
  );
}
