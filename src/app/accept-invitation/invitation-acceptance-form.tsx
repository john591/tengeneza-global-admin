"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { completeOrganizationInvitation } from "../dashboard/institutions/[id]/users/actions";

type ViewState = "checking" | "ready" | "invalid" | "complete";

export default function InvitationAcceptanceForm({
  invitationId,
  organizationId,
}: {
  invitationId: string;
  organizationId: string;
}) {
  const router = useRouter();
  const [supabase] = useState(() => createClient());
  const [view, setView] = useState<ViewState>("checking");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [sessionOrganizationId, setSessionOrganizationId] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (session?.user) {
        setEmail(session.user.email ?? "");
        const organizationId = session.user.user_metadata?.organization_id;
        setSessionOrganizationId(
          typeof organizationId === "string" ? organizationId : ""
        );
        setFullName(
          session.user.user_metadata?.full_name ??
            session.user.user_metadata?.name ??
            ""
        );
        setView("ready");
      } else if (event === "INITIAL_SESSION") {
        setView("invalid");
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    const targetOrganizationId = organizationId || sessionOrganizationId;
    if (!invitationId && !targetOrganizationId) {
      setMessage("The invitation link is missing its invitation ID.");
      return;
    }
    if (password.length < 8) {
      setMessage("Your password must contain at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setMessage("The passwords do not match.");
      return;
    }

    setSaving(true);
    try {
      const { error: passwordError } = await supabase.auth.updateUser({
        password,
        data: { full_name: fullName.trim() },
      });
      if (passwordError) {
        setMessage(passwordError.message);
        return;
      }

      const result = await completeOrganizationInvitation(
        invitationId,
        targetOrganizationId
      );
      if (!result.success) {
        setMessage(result.message);
        return;
      }

      setView("complete");
      setMessage(result.message);
      router.refresh();
    } catch {
      setMessage("The invitation could not be completed. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-5 py-12">
      <section className="w-full max-w-lg rounded-2xl bg-white p-7 shadow-2xl sm:p-9">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-700">
          Tengeneza Organization Portal
        </p>
        <h1 className="mt-3 text-2xl font-bold text-slate-900">
          {view === "complete" ? "Invitation accepted" : "Accept your invitation"}
        </h1>

        {view === "checking" && (
          <p role="status" className="mt-5 text-sm text-slate-600">
            Verifying your invitation link...
          </p>
        )}

        {view === "invalid" && (
          <div className="mt-5 space-y-4">
            <p role="alert" className="text-sm text-red-700">
              This invitation link is invalid or has expired. Ask the organization administrator to send a new invitation.
            </p>
            <Link href="/login" className="text-sm font-semibold text-teal-700 hover:text-teal-900">
              Go to sign in
            </Link>
          </div>
        )}

        {view === "ready" && (
          <>
            <p className="mt-2 text-sm text-slate-500">
              Set your account details to activate your organization access.
            </p>
            <form onSubmit={handleSubmit} className="mt-7 space-y-5">
              <div>
                <label htmlFor="invite-name" className="mb-2 block text-sm font-medium text-slate-700">
                  Full name
                </label>
                <input
                  id="invite-name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  autoComplete="name"
                  required
                  maxLength={150}
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                />
              </div>
              <div>
                <label htmlFor="invite-email" className="mb-2 block text-sm font-medium text-slate-700">
                  Email address
                </label>
                <input
                  id="invite-email"
                  value={email}
                  readOnly
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500"
                />
              </div>
              <div>
                <label htmlFor="invite-password" className="mb-2 block text-sm font-medium text-slate-700">
                  Create a password
                </label>
                <input
                  id="invite-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                />
              </div>
              <div>
                <label htmlFor="invite-confirm-password" className="mb-2 block text-sm font-medium text-slate-700">
                  Confirm password
                </label>
                <input
                  id="invite-confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                />
              </div>

              {message && (
                <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                  {message}
                </p>
              )}

              <button
                type="submit"
                disabled={saving}
                aria-busy={saving}
                className="w-full rounded-lg bg-[#123B50] px-5 py-3 text-sm font-semibold text-white hover:bg-[#167D83] disabled:cursor-wait disabled:opacity-60"
              >
                {saving ? "Activating account..." : "Accept invitation"}
              </button>
            </form>
          </>
        )}

        {view === "complete" && (
          <p role="status" className="mt-5 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">
            {message}
          </p>
        )}
      </section>
    </main>
  );
}
