"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, X } from "lucide-react";
import {
  confirmOrganizationDeletion,
  requestOrganizationDeletionCode,
} from "../deletion-actions";

export default function DeleteOrganizationButton({
  organizationId,
  organizationName,
  canDelete,
}: {
  organizationId: string;
  organizationName: string;
  /** Only closed institutions can be deleted. */
  canDelete: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState<"closed" | "confirm" | "code">("closed");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function sendCode() {
    setSending(true);
    setMessage("");
    try {
      const result = await requestOrganizationDeletionCode(organizationId);
      if (!result.success) {
        setMessage(result.message);
      } else {
        setMessage(result.message);
      }
    } catch {
      setMessage("The confirmation email could not be sent.");
    } finally {
      setSending(false);
    }
  }

  async function confirmDeletion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDeleting(true);
    setMessage("");
    try {
      const result = await confirmOrganizationDeletion(organizationId, code);
      if (!result.success) {
        setMessage(result.message);
        return;
      }

      setStep("closed");
      router.refresh();
    } catch {
      setMessage("The organization could not be deleted.");
    } finally {
      setDeleting(false);
    }
  }

  function close() {
    if (sending || deleting) return;
    setStep("closed");
    setCode("");
    setMessage("");
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setStep("confirm")}
        disabled={!canDelete}
        aria-label={`Delete ${organizationName}`}
        title={canDelete ? "Delete" : "Close the institution before deleting it"}
        className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-600"
      >
        <Trash2 size={17} />
      </button>

      {step !== "closed" && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby={`delete-organization-title-${organizationId}`}
            className="my-auto w-full max-w-md rounded-2xl bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between border-b border-slate-100 px-6 py-5">
              <div>
                <h2
                  id={`delete-organization-title-${organizationId}`}
                  className="text-lg font-bold text-slate-900"
                >
                  {step === "confirm" ? "Delete institution?" : "Confirm deletion"}
                </h2>
                <p className="mt-1 text-sm text-slate-500">{organizationName}</p>
              </div>
              <button
                type="button"
                onClick={close}
                disabled={sending || deleting}
                aria-label="Close dialog"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
              >
                <X size={19} />
              </button>
            </header>

            {step === "confirm" ? (
              <div className="space-y-5 p-6">
                <p className="text-sm leading-6 text-slate-600">
                  Do you really want to delete this institution? This action cannot be undone.
                </p>
                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={close}
                    className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    No, cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMessage("");
                      setStep("code");
                    }}
                    className="rounded-lg bg-red-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-800"
                  >
                    Yes, continue
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={confirmDeletion} className="space-y-5 p-6">
                <p className="text-sm leading-6 text-slate-600">
                  Send a one-time confirmation code to your Superuser email. The code expires in 10 minutes.
                </p>
                <button
                  type="button"
                  onClick={sendCode}
                  disabled={sending || deleting}
                  className="rounded-lg border border-teal-700 px-4 py-2.5 text-sm font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                >
                  {sending ? "Sending code..." : "Send code by email"}
                </button>
                <label className="block text-sm font-medium text-slate-700">
                  Confirmation code
                  <input
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={code}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                    placeholder="Enter the 6-digit code"
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 font-normal tracking-[0.25em] outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                  />
                </label>
                {message && (
                  <p
                    role={message.startsWith("A confirmation code") ? "status" : "alert"}
                    className={`rounded-lg p-3 text-sm ${
                      message.startsWith("A confirmation code")
                        ? "bg-teal-50 text-teal-800"
                        : "bg-red-50 text-red-800"
                    }`}
                  >
                    {message}
                  </p>
                )}
                <div className="flex justify-end gap-3 border-t border-slate-100 pt-5">
                  <button
                    type="button"
                    onClick={() => {
                      setStep("confirm");
                      setMessage("");
                    }}
                    disabled={sending || deleting}
                    className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={deleting || code.length !== 6}
                    className="rounded-lg bg-red-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                  >
                    {deleting ? "Deleting..." : "Confirm and delete"}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </>
  );
}
