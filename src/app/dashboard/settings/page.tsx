import PageHeader from "@/components/page-header";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ArrowUpRight, CheckCircle2, Database, GitBranch, Mail, Map as MapIcon, Server, ShieldCheck, XCircle, CircleHelp } from "lucide-react";

import { requireSuperuser } from "@/lib/auth";
import {
  getDatabaseChecks,
  getEmailChecks,
  getIntegrationChecks,
  getMigrationStatus,
  getSecurityChecks,
  runtimeInfo,
  type HealthCheck,
  type MigrationStatus,
} from "@/lib/settings/health";
import { Card, CheckList, CheckSkeleton, StatusBadge, summarize } from "./components/check-list";
import RecheckButton from "./components/recheck-button";

const adminLinks = [
  { href: "/dashboard/users", label: "Users & Global Admins", note: "Accounts, roles, memberships and platform access." },
  { href: "/dashboard/institutions", label: "Institutions", note: "Registered institutions and their status." },
  { href: "/dashboard/countries", label: "Country data", note: "Countries and administrative divisions." },
  { href: "/dashboard/audit-logs", label: "Audit log", note: "Every privileged change, with its author." },
];

export default async function SettingsPage() {
  await connection();
  const auth = await requireSuperuser();
  if (!auth.ok) redirect(auth.reason === "unauthenticated" ? "/login" : "/dashboard");

  // Start every check now, in parallel; each section streams in when its own check ends.
  const security = getSecurityChecks(auth.user, auth.supabase);
  const database = getDatabaseChecks();
  const migrations = getMigrationStatus();
  const email = getEmailChecks();
  const integrations = getIntegrationChecks();
  const runtime = runtimeInfo();

  return (
    <main className="mx-auto w-full max-w-[1280px] space-y-8">
      <PageHeader title="Settings" description="Live health checks of this deployment's configuration. Keys are verified with their service; secret values are never displayed." actions={<RecheckButton />} />

      <Suspense fallback={<div className="h-20 animate-pulse rounded-2xl bg-slate-100" aria-label="Running checks" />}>
        <Summary checks={Promise.all([security, database, email, integrations]).then((groups) => groups.flat())} migrations={migrations} />
      </Suspense>

      <section className="grid gap-5 lg:grid-cols-2">
        <Card icon={ShieldCheck} title="Security" description="Access, secrets and the audit trail.">
          <Suspense fallback={<CheckSkeleton rows={5} />}><ChecksSection checks={security} /></Suspense>
        </Card>
        <Card icon={Database} title="Database" description="Supabase connection and keys.">
          <Suspense fallback={<CheckSkeleton />}><ChecksSection checks={database} /></Suspense>
        </Card>
        <Card icon={Mail} title="Email (Resend)" description="Invitations and deletion codes.">
          <Suspense fallback={<CheckSkeleton />}><ChecksSection checks={email} /></Suspense>
        </Card>
        <Card icon={MapIcon} title="Maps & URLs" description="Mapbox and the linked applications.">
          <Suspense fallback={<CheckSkeleton />}><ChecksSection checks={integrations} /></Suspense>
        </Card>
      </section>

      <section className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card icon={GitBranch} title="Database migrations" description="Detected from the functions the Data API exposes.">
          <Suspense fallback={<CheckSkeleton rows={6} />}><MigrationsSection migrations={migrations} /></Suspense>
        </Card>
        <Card icon={Server} title="Runtime" description="This deployment.">
          <dl className="mt-4 space-y-3 text-sm">
            <RuntimeRow label="Environment" value={runtime.environment} />
            <RuntimeRow label="Node.js" value={runtime.node} />
            {runtime.region && <RuntimeRow label="Region" value={runtime.region} />}
            {runtime.commit && <RuntimeRow label="Commit" value={runtime.commit} />}
          </dl>
        </Card>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <CircleHelp size={21} aria-hidden className="mt-0.5 text-teal-700" />
          <div>
            <h2 className="font-bold text-slate-900">Where to change things</h2>
            <p className="mt-1 text-sm text-slate-500">Environment variables are changed in the hosting provider, then the app is redeployed. Migrations are applied in the Supabase SQL editor. Data is managed in these sections:</p>
          </div>
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {adminLinks.map((item) => (
            <Link key={item.href} href={item.href} className="group rounded-xl border border-slate-200 p-4 transition hover:border-teal-300 hover:bg-teal-50/40">
              <span className="flex items-center justify-between gap-3 text-sm font-semibold text-slate-800">{item.label}<ArrowUpRight size={16} aria-hidden className="shrink-0 text-slate-400 group-hover:text-teal-700" /></span>
              <span className="mt-2 block text-xs leading-5 text-slate-500">{item.note}</span>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}

async function Summary({ checks, migrations }: { checks: Promise<HealthCheck[]>; migrations: Promise<MigrationStatus[]> }) {
  const [all, migrationList] = await Promise.all([checks, migrations]);
  const { errors, warnings } = summarize(all);
  const missing = migrationList.filter((migration) => migration.applied === false).length;
  const problems = errors + missing;
  const tone = problems ? "border-red-200 bg-red-50 text-red-900" : warnings ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-900";
  const Icon = problems ? XCircle : CheckCircle2;
  return (
    <section role="status" className={`flex items-start gap-3 rounded-2xl border p-5 ${tone}`}>
      <Icon size={22} aria-hidden className="mt-0.5 shrink-0" />
      <div>
        <p className="font-semibold">
          {problems ? `${problems} problem${problems === 1 ? "" : "s"} to fix` : warnings ? "Working, with recommendations" : "Everything is configured correctly"}
        </p>
        <p className="mt-1 text-sm">
          {all.length} checks: {all.length - errors - warnings} OK, {warnings} warning{warnings === 1 ? "" : "s"}, {errors} problem{errors === 1 ? "" : "s"}
          {missing ? ` · ${missing} migration${missing === 1 ? "" : "s"} not applied` : ""}.
        </p>
      </div>
    </section>
  );
}

async function ChecksSection({ checks }: { checks: Promise<HealthCheck[]> }) {
  return <CheckList checks={await checks} />;
}

async function MigrationsSection({ migrations }: { migrations: Promise<MigrationStatus[]> }) {
  const list = await migrations;
  if (list.every((migration) => migration.applied === null)) {
    return <p className="mt-4 text-sm text-amber-800">The Data API schema could not be read, so migration status is unknown. Check the service role key above.</p>;
  }
  const missing = list.filter((migration) => migration.applied === false);
  return (
    <>
      {missing.length > 0 && (
        <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-900">
          Apply the missing migrations in order from <code className="rounded bg-white px-1">lib/supabase/migrations/</code> in the Supabase SQL editor. Features that depend on them show an error until then.
        </p>
      )}
      <ul className="mt-4 divide-y divide-slate-100">
        {list.map((migration) => (
          <li key={migration.file} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-800">{migration.title}</p>
              <p className="truncate font-mono text-[11px] text-slate-400">{migration.file}.sql</p>
            </div>
            <StatusBadge status={migration.applied ? "ok" : "error"} value={migration.applied ? "Applied" : "Missing"} />
          </li>
        ))}
      </ul>
    </>
  );
}

function RuntimeRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 border-b border-slate-100 pb-3 last:border-0">
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-mono text-slate-800">{value}</dd>
    </div>
  );
}
