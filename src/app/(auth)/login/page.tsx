import Image from "next/image";
import { Suspense } from "react";
import { ShieldCheck } from "lucide-react";

import LoginForm from "./login-form";

const ERRORS: Record<string, string> = {
  unauthorized: "This account is not an active Global Admin. Sign in with an authorized account.",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Reads ?error= at request time; the rest of the page stays prerendered. */
async function LoginFormWithError({ searchParams }: { searchParams: SearchParams }) {
  const { error } = await searchParams;
  return <LoginForm initialError={ERRORS[Array.isArray(error) ? error[0] : error ?? ""] ?? ""} />;
}

export default function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="flex min-h-screen bg-white">
      <section className="relative hidden w-[46%] max-w-[640px] flex-col justify-between overflow-hidden bg-brand-navy p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-teal-500/20 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-teal-400/10 blur-3xl" aria-hidden />

        <div className="relative flex items-center gap-3">
          <Image src="/tengeneza-logo-round.svg" alt="" width={44} height={44} className="h-11 w-11 rounded-full" priority />
          <div className="leading-tight">
            <p className="text-lg font-semibold tracking-wide">Tengeneza</p>
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-teal-300">Global Admin</p>
          </div>
        </div>

        <div className="relative">
          <p className="text-sm font-medium text-teal-300">Smart cities. Better roads.</p>
          <h1 className="mt-4 max-w-md text-4xl font-semibold leading-tight tracking-tight">The control center of the Tengeneza platform.</h1>
          <p className="mt-5 max-w-md leading-7 text-slate-300">
            Onboard institutions, define where they operate, and manage who has access — with every change recorded.
          </p>
        </div>

        <p className="relative text-sm text-slate-400">© Tengeneza</p>
      </section>

      <section className="flex flex-1 items-center justify-center px-6 py-12 sm:px-12">
        <div className="w-full max-w-sm">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <Image src="/tengeneza-logo-round.svg" alt="" width={40} height={40} className="h-10 w-10 rounded-full" priority />
            <div className="leading-tight">
              <p className="font-semibold tracking-wide text-slate-900">Tengeneza</p>
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-teal-700">Global Admin</p>
            </div>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Sign in</h2>
          <p className="mt-1.5 text-sm text-slate-500">Use your Global Admin account.</p>

          <Suspense fallback={<LoginForm initialError="" />}>
            <LoginFormWithError searchParams={searchParams} />
          </Suspense>

          <div className="mt-10 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <ShieldCheck size={18} aria-hidden className="mt-0.5 shrink-0 text-teal-700" />
            <p className="text-xs leading-5 text-slate-600">
              <span className="font-semibold text-slate-800">Restricted area.</span> Only active Global Admins can sign in. Access is logged.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
