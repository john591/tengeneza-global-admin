"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { KeyRound, UserRound } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { PASSWORD_MIN_LENGTH, PASSWORD_RULE, normalizeFullName, passwordProblem } from "@/lib/users/validation";

type Feedback = { text: string; error: boolean } | null;

const inputClass = "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";

function formatDate(value: string | null) {
  if (!value) return "Never";
  return new Date(value).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });
}

function Message({ feedback }: { feedback: Feedback }) {
  if (!feedback) return null;
  return <p role={feedback.error ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${feedback.error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>{feedback.text}</p>;
}

function Section({ icon: Icon, title, description, children }: { icon: typeof UserRound; title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center gap-3 border-b border-slate-100 px-6 py-4">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-800"><Icon size={18} aria-hidden /></span>
        <div>
          <h2 className="font-semibold text-slate-900">{title}</h2>
          <p className="text-sm text-slate-500">{description}</p>
        </div>
      </header>
      <div className="px-6 py-5">{children}</div>
    </section>
  );
}

export default function ProfileForms({ initialName, email, createdAt, lastSignInAt }: {
  initialName: string;
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState(initialName);
  const [savingName, setSavingName] = useState(false);
  const [nameFeedback, setNameFeedback] = useState<Feedback>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<Feedback>(null);

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = normalizeFullName(fullName);
    if (!name) {
      setNameFeedback({ text: "Enter your full name (up to 150 characters).", error: true });
      return;
    }
    setSavingName(true);
    setNameFeedback(null);
    const { error } = await createClient().auth.updateUser({ data: { full_name: name } });
    setSavingName(false);
    if (error) {
      setNameFeedback({ text: "Your name could not be saved. Try again.", error: true });
      return;
    }
    setFullName(name);
    setNameFeedback({ text: "Name updated.", error: false });
    router.refresh(); // updates the name shown in the header
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = passwordProblem(password, { email, fullName });
    if (problem) {
      setPasswordFeedback({ text: problem, error: true });
      return;
    }
    if (password !== confirmation) {
      setPasswordFeedback({ text: "The two passwords do not match.", error: true });
      return;
    }
    setSavingPassword(true);
    setPasswordFeedback(null);
    const { error } = await createClient().auth.updateUser({ password });
    setSavingPassword(false);
    if (error) {
      setPasswordFeedback({
        text: error.code === "reauthentication_needed" || error.code === "insufficient_aal"
          ? "For security, sign out and sign in again, then change your password."
          : error.code === "same_password"
            ? "Choose a password different from your current one."
            : "Your password could not be changed. Try again.",
        error: true,
      });
      return;
    }
    setPassword("");
    setConfirmation("");
    setPasswordFeedback({ text: "Password changed. Use it next time you sign in.", error: false });
  }

  return (
    <div className="space-y-6">
      <Section icon={UserRound} title="Account" description="How you appear to other administrators and in the audit log.">
        <dl className="mb-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg bg-slate-50 p-3"><dt className="text-xs font-medium text-slate-500">Role</dt><dd className="mt-0.5 text-sm font-semibold text-slate-900">Global Admin</dd></div>
          <div className="rounded-lg bg-slate-50 p-3"><dt className="text-xs font-medium text-slate-500">Member since</dt><dd className="mt-0.5 text-sm font-semibold text-slate-900">{formatDate(createdAt)}</dd></div>
          <div className="rounded-lg bg-slate-50 p-3"><dt className="text-xs font-medium text-slate-500">Last sign-in</dt><dd className="mt-0.5 text-sm font-semibold text-slate-900">{formatDate(lastSignInAt)}</dd></div>
        </dl>
        <form onSubmit={saveName} className="space-y-4">
          <label className="block text-sm font-medium text-slate-700">Full name
            <input value={fullName} onChange={(event) => setFullName(event.target.value)} required maxLength={150} autoComplete="name" className={inputClass} />
          </label>
          <label className="block text-sm font-medium text-slate-700">Email address
            <input value={email} readOnly aria-describedby="email-note" className={`${inputClass} bg-slate-50 text-slate-500`} />
            <span id="email-note" className="mt-1 block text-xs font-normal text-slate-500">Another Global Admin can change it from Users.</span>
          </label>
          <Message feedback={nameFeedback} />
          <div className="flex justify-end">
            <button type="submit" disabled={savingName} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-wait disabled:opacity-60">
              {savingName ? "Saving…" : "Save name"}
            </button>
          </div>
        </form>
      </Section>

      <Section icon={KeyRound} title="Password" description={PASSWORD_RULE}>
        <form onSubmit={savePassword} className="space-y-4">
          <input type="text" name="username" value={email} autoComplete="username" readOnly hidden />
          <label className="block text-sm font-medium text-slate-700">New password
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={PASSWORD_MIN_LENGTH} maxLength={72} autoComplete="new-password" className={inputClass} />
          </label>
          <label className="block text-sm font-medium text-slate-700">Confirm new password
            <input type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required minLength={PASSWORD_MIN_LENGTH} maxLength={72} autoComplete="new-password" className={inputClass} />
          </label>
          <Message feedback={passwordFeedback} />
          <div className="flex justify-end">
            <button type="submit" disabled={savingPassword} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-wait disabled:opacity-60">
              {savingPassword ? "Changing…" : "Change password"}
            </button>
          </div>
        </form>
      </Section>
    </div>
  );
}
