
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { inviteOrganizationAdmin } from "../actions";

type InviteUserFormProps = {
  organizationId: string;
  organizationName: string;
};

export default function InviteUserForm({
  organizationId,
  organizationName,
}: InviteUserFormProps) {
  const router = useRouter();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    setLoading(true);
    setMessage("");
    setSuccess(false);

    try {
      const result = await inviteOrganizationAdmin({
        organizationId,
        fullName,
        email,
      });

      setMessage(result.message);
      setSuccess(result.success);

      if (result.success) {
        setFullName("");
        setEmail("");
        router.refresh();
      }
    } catch {
      setMessage("An unexpected error occurred.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <div className="mb-6">
        <h2 className="text-lg font-semibold text-gray-900">
          Invite an administrator
        </h2>

        <p className="mt-1 text-sm text-gray-500">
          Designate the primary administrator for{" "}
          <strong>{organizationName}</strong>.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label
            htmlFor="fullName"
            className="mb-2 block text-sm font-medium text-gray-700"
          >
            Full name
          </label>

          <input
            id="fullName"
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="e.g. John Smith"
            required
            maxLength={150}
            className="w-full rounded-lg border border-gray-300 px-4 py-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
          />
        </div>

        <div>
          <label
            htmlFor="email"
            className="mb-2 block text-sm font-medium text-gray-700"
          >
            Professional email address
          </label>

          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="administrator@institution.cd"
            required
            maxLength={254}
            className="w-full rounded-lg border border-gray-300 px-4 py-3 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
          />
        </div>

        <div className="rounded-lg bg-teal-50 p-4">
          <p className="text-sm font-medium text-teal-900">
            Assigned role
          </p>
          <p className="mt-1 text-sm text-teal-800">
            ORG_ADMIN — Primary administrator
          </p>
          <p className="mt-2 text-xs text-teal-700">
            This user will be able to manage members and access for their organization.
          </p>
        </div>

        {message && (
          <div
            role="status"
            className={`rounded-lg p-3 text-sm ${
              success
                ? "bg-green-50 text-green-700"
                : "bg-red-50 text-red-700"
            }`}
          >
            {message}
          </div>
        )}

        <div className="flex justify-center">
          <button
            type="submit"
            disabled={loading}
            aria-busy={loading}
            className="inline-flex w-auto items-center justify-center gap-2 rounded-lg bg-[#123B50] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#167D83] disabled:cursor-wait disabled:opacity-60"
          >
            {loading ? "Sending invitation..." : "Send invitation"}
          </button>
        </div>
      </form>
    </div>
  );
}
