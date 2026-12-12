import Link from "next/link";
import { ArrowUpRight, CheckCircle2, CircleHelp, Settings2, ShieldCheck, XCircle } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";

function getHost(value: string | undefined) {
  if (!value) return null;
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}

function SettingRow({ label, value, configured, note }: { label: string; value: string; configured: boolean; note?: string }) {
  const Icon = configured ? CheckCircle2 : XCircle;
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 py-4 last:border-0 last:pb-0">
      <div><p className="font-medium text-slate-800">{label}</p>{note && <p className="mt-1 text-xs text-slate-500">{note}</p>}</div>
      <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${configured ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}><Icon size={14} />{value}</span>
    </div>
  );
}

const adminLinks = [
  { href: "/dashboard/users", label: "Manage global administrators", note: "Review platform accounts, roles and memberships." },
  { href: "/dashboard/institutions", label: "Institution defaults", note: "Manage registered institutions and their status." },
  { href: "/dashboard/countries", label: "Country data", note: "Manage countries and administrative divisions." },
];

export default async function SettingsPage() {
  const admin = createAdminClient();
  const { error: databaseError } = await admin.from("organizations").select("id", { count: "exact", head: true });
  const supabaseHost = getHost(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const publicSiteHost = getHost(process.env.NEXT_PUBLIC_SITE_URL);
  const corePlatformHost = getHost(process.env.CORE_PLATFORM_URL);
  const runtime = process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "unknown";
  const databaseConnected = !databaseError;

  return (
    <main className="mx-auto w-full max-w-[1280px] space-y-8">
      <header>
        <p className="text-sm font-medium text-teal-700">TENGENEZA GLOBAL ADMIN</p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Settings</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-500">Review the active platform configuration and jump to the administration areas where it can be managed.</p>
      </header>

      <section className="grid gap-5 lg:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-800"><Settings2 size={20} /></span><div><h2 className="font-bold text-slate-900">Runtime configuration</h2><p className="mt-0.5 text-sm text-slate-500">Values are read from this deployment.</p></div></div>
          <div className="mt-4">
            <SettingRow label="Application environment" value={runtime} configured={runtime !== "unknown"} note="Deployment environment name." />
            <SettingRow label="Supabase connection" value={databaseConnected ? supabaseHost ?? "Connected" : "Connection unavailable"} configured={databaseConnected && Boolean(supabaseHost)} note={databaseError?.message} />
            <SettingRow label="Public application URL" value={publicSiteHost ?? "Not configured"} configured={Boolean(publicSiteHost)} note="NEXT_PUBLIC_SITE_URL" />
            <SettingRow label="Core Platform URL" value={corePlatformHost ?? "Using default URL"} configured={Boolean(corePlatformHost)} note="CORE_PLATFORM_URL; the invitation service falls back to core-platform.tengeneza.app." />
          </div>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-800"><ShieldCheck size={20} /></span><div><h2 className="font-bold text-slate-900">Service integrations</h2><p className="mt-0.5 text-sm text-slate-500">Only configuration status is shown; secret values are never displayed.</p></div></div>
          <div className="mt-4">
            <SettingRow label="Mapbox maps" value={process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ? "Configured" : "Not configured"} configured={Boolean(process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN)} note="NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN" />
            <SettingRow label="Resend email service" value={process.env.RESEND_API_KEY ? "Configured" : "Not configured"} configured={Boolean(process.env.RESEND_API_KEY)} note="RESEND_API_KEY" />
            <SettingRow label="Invitation sender address" value={process.env.RESEND_FROM_EMAIL ?? "Not configured"} configured={Boolean(process.env.RESEND_FROM_EMAIL)} note="RESEND_FROM_EMAIL" />
            <SettingRow label="Deletion code protection" value={process.env.ORGANIZATION_DELETE_CODE_SECRET ? "Configured" : "Not configured"} configured={Boolean(process.env.ORGANIZATION_DELETE_CODE_SECRET)} note="ORGANIZATION_DELETE_CODE_SECRET" />
            <SettingRow label="Admin database access" value={process.env.SUPABASE_SERVICE_ROLE_KEY ? "Configured" : "Not configured"} configured={Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)} note="Service role key presence only; the value is hidden." />
          </div>
        </article>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-start gap-3"><CircleHelp size={21} className="mt-0.5 text-teal-700" /><div><h2 className="font-bold text-slate-900">Manage platform settings</h2><p className="mt-1 text-sm text-slate-500">Environment variables are changed in the deployment provider. Data settings are managed from the relevant dashboard sections.</p></div></div>
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {adminLinks.map((item) => <Link key={item.href} href={item.href} className="group rounded-xl border border-slate-200 p-4 transition hover:border-teal-300 hover:bg-teal-50/40"><span className="flex items-center justify-between gap-3 text-sm font-semibold text-slate-800">{item.label}<ArrowUpRight size={16} className="shrink-0 text-slate-400 group-hover:text-teal-700" /></span><span className="mt-2 block text-xs leading-5 text-slate-500">{item.note}</span></Link>)}
        </div>
      </section>
    </main>
  );
}
