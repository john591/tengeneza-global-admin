"use client";

import { FormEvent, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function ProfilePage() {
  const supabase = createClient();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadProfile() {
      const { data, error: userError } = await supabase.auth.getUser();
      if (userError || !data.user) {
        setError("Impossible de charger le profil.");
      } else {
        setEmail(data.user.email ?? "");
        setFullName(data.user.user_metadata?.full_name ?? "");
      }
      setLoading(false);
    }

    void loadProfile();
  }, [supabase]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    setError("");

    try {
      const { error: updateError } = await supabase.auth.updateUser({
        data: { full_name: fullName },
      });

      if (updateError) {
        setError("La mise à jour du profil a échoué.");
      } else {
        setMessage("Profil mis à jour.");
      }
    } catch {
      setError("La mise à jour du profil a échoué.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:p-8">
      <h1 className="text-2xl font-bold text-slate-900">Modifier le profil</h1>
      <p className="mt-2 text-sm text-slate-500">
        Mettez à jour les informations de votre compte Superuser.
      </p>

      {loading ? (
        <p className="mt-8 text-sm text-slate-500">Chargement du profil...</p>
      ) : (
        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <div>
            <label htmlFor="fullName" className="mb-2 block text-sm font-medium text-slate-700">
              Nom complet
            </label>
            <input
              id="fullName"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              className="w-full rounded-xl border border-slate-200 px-4 py-3 outline-none focus:border-teal-600 focus:ring-4 focus:ring-teal-600/10"
            />
          </div>
          <div>
            <label htmlFor="email" className="mb-2 block text-sm font-medium text-slate-700">
              Adresse e-mail
            </label>
            <input
              id="email"
              type="email"
              value={email}
              readOnly
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-500"
            />
          </div>

          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}

          <button
            type="submit"
            disabled={saving}
            aria-busy={saving}
            className="rounded-xl bg-[#123B50] px-5 py-3 text-sm font-semibold text-white hover:bg-[#167D83] disabled:opacity-50"
          >
            {saving ? "Enregistrement..." : "Enregistrer les modifications"}
          </button>
        </form>
      )}
    </section>
  );
}
