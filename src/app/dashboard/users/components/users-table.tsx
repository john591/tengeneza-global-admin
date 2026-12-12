"use client";

import { useRouter } from "next/navigation";
import { Eye, Pencil, Trash2, X } from "lucide-react";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { deletePlatformUser, updatePlatformUser } from "../actions";

export type PlatformUser = {
  id: string;
  fullName: string;
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
  emailConfirmedAt: string | null;
  organizationName: string | null;
};

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <header className="mb-5 flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900">
            <X size={18} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

export default function UsersTable({ users, currentUserId }: { users: PlatformUser[]; currentUserId: string }) {
  const [selectedUser, setSelectedUser] = useState<PlatformUser | null>(null);
  const [dialog, setDialog] = useState<"view" | "edit" | "delete" | null>(null);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function openDialog(user: PlatformUser, nextDialog: "view" | "edit" | "delete") {
    setSelectedUser(user);
    setDialog(nextDialog);
    setMessage("");
  }

  function closeDialog() {
    if (pending) return;
    setDialog(null);
    setSelectedUser(null);
    setMessage("");
  }

  function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedUser) return;
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await updatePlatformUser({
        id: selectedUser.id,
        fullName: String(formData.get("fullName") ?? ""),
        email: String(formData.get("email") ?? ""),
      });
      setMessage(result.message);
      if (result.success) {
        router.refresh();
        setDialog(null);
        setSelectedUser(null);
      }
    });
  }

  function handleDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedUser) return;
    const confirmation = String(new FormData(event.currentTarget).get("confirmation") ?? "");
    startTransition(async () => {
      const result = await deletePlatformUser(selectedUser.id, confirmation);
      setMessage(result.message);
      if (result.success) {
        router.refresh();
        setDialog(null);
        setSelectedUser(null);
      }
    });
  }

  return (
    <>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-4 font-semibold">User</th>
                <th className="px-5 py-4 font-semibold">Email</th>
                <th className="px-5 py-4 font-semibold">Created</th>
                <th className="px-5 py-4 font-semibold">Status</th>
                <th className="px-4 py-4 text-center font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((user) => {
                const confirmed = Boolean(user.emailConfirmedAt);
                return (
                  <tr key={user.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-4 font-medium text-slate-900">{user.fullName || "—"}</td>
                    <td className="px-5 py-4 text-slate-600">{user.email || "—"}</td>
                    <td className="px-5 py-4 text-slate-600">{formatDate(user.createdAt)}</td>
                    <td className="px-5 py-4">
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${confirmed ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                        {confirmed ? "Confirmed" : "Pending confirmation"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-center gap-1">
                        <button type="button" onClick={() => openDialog(user, "view")} aria-label={`View ${user.fullName || user.email}`} title="View" className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-sky-50 hover:text-sky-700">
                          <Eye size={17} />
                        </button>
                        <button type="button" onClick={() => openDialog(user, "edit")} aria-label={`Edit ${user.fullName || user.email}`} title="Edit" className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-amber-50 hover:text-amber-700">
                          <Pencil size={17} />
                        </button>
                        <button type="button" onClick={() => openDialog(user, "delete")} aria-label={`Delete ${user.fullName || user.email}`} title={user.id === currentUserId ? "You cannot delete your active account" : "Delete"} disabled={user.id === currentUserId} className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-40">
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {selectedUser && dialog === "view" && (
        <Modal title="User details" onClose={closeDialog}>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Detail label="Full name" value={selectedUser.fullName || "—"} />
            <Detail label="Email" value={selectedUser.email || "—"} />
            <Detail label="Account ID" value={selectedUser.id} />
            <Detail label="Email status" value={selectedUser.emailConfirmedAt ? "Confirmed" : "Pending confirmation"} />
            <Detail label="Created" value={formatDate(selectedUser.createdAt)} />
            <Detail label="Last sign-in" value={formatDate(selectedUser.lastSignInAt)} />
            <Detail label="Institution" value={selectedUser.organizationName || "—"} />
          </dl>
        </Modal>
      )}

      {selectedUser && dialog === "edit" && (
        <Modal title="Edit user" onClose={closeDialog}>
          <form onSubmit={handleUpdate} className="space-y-4">
            <label className="block text-sm font-medium text-slate-700">
              Full name
              <input name="fullName" defaultValue={selectedUser.fullName} required maxLength={150} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Email address
              <input name="email" type="email" defaultValue={selectedUser.email} required maxLength={254} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" />
            </label>
            <p className="text-xs text-slate-500">Changing the email address will require the user to confirm the new address.</p>
            {message && <p role="status" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{message}</p>}
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={closeDialog} disabled={pending} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-wait">Cancel</button>
              <button type="submit" disabled={pending} className="cursor-pointer rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-wait disabled:opacity-60">{pending ? "Saving…" : "Save changes"}</button>
            </div>
          </form>
        </Modal>
      )}

      {selectedUser && dialog === "delete" && (
        <Modal title="Delete user" onClose={closeDialog}>
          <form onSubmit={handleDelete} className="space-y-4">
            <p className="text-sm leading-6 text-slate-600">
              Permanently delete <strong className="text-slate-900">{selectedUser.fullName || selectedUser.email}</strong>? This removes the account and its access to the platform.
            </p>
            <label className="block text-sm font-medium text-slate-700">
              Type <span className="font-bold text-red-700">DELETE</span> to confirm
              <input name="confirmation" required pattern="DELETE" autoComplete="off" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none focus:border-red-600 focus:ring-2 focus:ring-red-100" />
            </label>
            {message && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{message}</p>}
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={closeDialog} disabled={pending} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-wait">Cancel</button>
              <button type="submit" disabled={pending} className="cursor-pointer rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-wait disabled:opacity-60">{pending ? "Deleting…" : "Delete account"}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg bg-slate-50 p-3">
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 break-words text-sm text-slate-900">{value}</dd>
    </div>
  );
}
