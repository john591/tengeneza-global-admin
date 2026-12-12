
"use client";
import Image from "next/image";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";

import { useState } from "react";

export default function SuperuserLogin() {
  const router = useRouter();
  const supabase = createClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (authError) {
        throw new Error("Email ou mot de passe incorrect.");
      }

      if (!data.user) {
        throw new Error("Impossible de vérifier votre identité.");
      }

      const { data: isSuperuser, error: roleError } = await supabase.rpc(
        "is_active_superuser"
      );

      if (roleError) {
        await supabase.auth.signOut();
        throw new Error(
          "Impossible de vérifier vos autorisations. Contactez l'administrateur."
        );
      }

      if (isSuperuser !== true) {
        await supabase.auth.signOut();
        throw new Error(
          "Accès refusé. Ce compte n'est pas autorisé à accéder au Global Admin."
        );
      }

      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Une erreur inattendue est survenue."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 flex items-center justify-center px-6 py-12">
      <div className="grid w-full max-w-6xl overflow-hidden rounded-3xl bg-white shadow-2xl lg:grid-cols-2">

        {/* Left panel */}
        <section className="hidden lg:flex flex-col justify-between bg-gradient-to-br from-slate-900 via-[#123B50] to-[#167D83] p-12 text-white">
          <div>
              <div className="flex items-center gap-3">
              <Image
                src="/tengeneza-logo-round.svg"
                alt="Tengeneza"
                width={56}
                height={56}
                className="h-14 w-14 rounded-full"
                priority
              />
              <div>
                <h1 className="text-2xl font-bold tracking-wide">
                  TENGENEZA
                </h1>
                <p className="text-xs tracking-[0.25em] text-teal-200">
                  GLOBAL ADMINISTRATION
                </p>
              </div>
            </div>

            <div className="mt-28">
              <p className="mb-4 text-sm font-semibold uppercase tracking-[0.25em] text-teal-200">
                Smart Cities. Better Roads.
              </p>
              <h2 className="max-w-md text-4xl font-bold leading-tight">
                Building smarter infrastructure through technology.
              </h2>
              <p className="mt-6 max-w-md leading-7 text-slate-300">
                A centralized platform to manage institutions, users,
                contracts and intelligent road infrastructure solutions.
              </p>
            </div>
          </div>

          <div className="border-t border-white/20 pt-6 text-sm text-slate-300">
            © 2026 Tengeneza. All rights reserved.
          </div>
        </section>

        {/* Login panel */}
        <section className="flex flex-col justify-center px-8 py-14 sm:px-14 lg:px-16">
          <div className="mx-auto w-full max-w-md">
            <div className="mb-10 lg:hidden">
              <Image
                src="/tengeneza-logo-round.svg"
                alt="Tengeneza"
                width={48}
                height={48}
                className="mb-3 h-12 w-12 rounded-full"
                priority
              />
              <h1 className="text-2xl font-bold text-[#123B50]">
                TENGENEZA
              </h1>
              <p className="text-xs tracking-widest text-slate-500">
                GLOBAL ADMINISTRATION
              </p>
            </div>

            <div className="mb-8">
              <div className="mb-5 inline-flex rounded-xl bg-teal-50 p-3 text-2xl">
                🔐
              </div>
              <h2 className="text-3xl font-bold text-slate-900">
                Welcome back
              </h2>
              <p className="mt-2 text-sm text-slate-500">
                Sign in to access the Tengeneza Superuser Portal.
              </p>
            </div>

            <form onSubmit={handleLogin} className="space-y-6">
              <div>
                <label
                  htmlFor="email"
                  className="mb-2 block text-sm font-semibold text-slate-700"
                >
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@tengeneza.com"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm outline-none transition focus:border-teal-600 focus:ring-4 focus:ring-teal-600/10"
                />
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label
                    htmlFor="password"
                    className="text-sm font-semibold text-slate-700"
                  >
                    Password
                  </label>
                  <a
                    href="/forgot-password"
                    className="text-xs font-semibold text-teal-700 hover:text-teal-900"
                  >
                    Forgot password?
                  </a>
                </div>

                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 pr-20 text-sm outline-none transition focus:border-teal-600 focus:ring-4 focus:ring-teal-600/10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500 hover:text-teal-700"
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-[#123B50] px-5 py-4 text-sm font-semibold text-white shadow-lg shadow-slate-900/10 transition hover:bg-[#167D83] focus:outline-none focus:ring-4 focus:ring-teal-600/20"
              >
                {loading ? "Signing in..." : "Sign in securely"}
              </button>

              {error && (
                <p
                  role="alert"
                  className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
                >
                  {error}
                </p>
              )}
            </form>

            <div className="mt-10 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <span className="text-lg">🛡️</span>
              <div>
                <p className="text-xs font-semibold text-slate-700">
                  Protected administration area
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  Authorized Superusers only. All access attempts will be
                  subject to security controls and audit logging.
                </p>
              </div>
            </div>

            <p className="mt-8 text-center text-xs text-slate-400">
              Tengeneza Global Administration Platform
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
