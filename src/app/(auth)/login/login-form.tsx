"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Eye, EyeOff, LoaderCircle } from "lucide-react";

import { createClient } from "@/lib/supabase/client";

const inputClass = "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100";

export default function LoginForm({ initialError }: { initialError: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initialError);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    const supabase = createClient();

    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (authError || !data.user) {
        setError(authError?.code === "email_not_confirmed"
          ? "Confirm your email address before signing in."
          : "Incorrect email or password.");
        return;
      }

      const { data: isSuperuser, error: roleError } = await supabase.rpc("is_active_superuser");
      if (roleError || isSuperuser !== true) {
        await supabase.auth.signOut();
        setError(roleError
          ? "Your permissions could not be checked. Try again, or contact another Global Admin."
          : "This account is not an active Global Admin.");
        return;
      }

      router.replace("/dashboard");
      router.refresh();
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleLogin} className="mt-8 space-y-5" noValidate={false}>
      <label className="block text-sm font-medium text-slate-700">
        Email address
        <input type="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@tengeneza.com" className={inputClass} />
      </label>

      <div>
        <label htmlFor="password" className="block text-sm font-medium text-slate-700">Password</label>
        <div className="relative">
          <input id="password" type={showPassword ? "text" : "password"} required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className={`${inputClass} pr-11`} />
          <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}
            className="absolute right-1.5 top-1/2 mt-[3px] -translate-y-1/2 rounded-md p-2 text-slate-400 hover:text-slate-700">
            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
        <p className="mt-1.5 text-xs text-slate-500">Forgot it? Contact another Global Admin.</p>
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      <button type="submit" disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 disabled:cursor-wait disabled:opacity-70">
        {loading && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
        {loading ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
