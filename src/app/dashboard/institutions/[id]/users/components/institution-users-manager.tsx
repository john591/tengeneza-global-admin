"use client";

import { useRouter } from "next/navigation";
import { Eye, Mail, Pencil, Plus, Send, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { deleteOrganizationInvitation, resendOrganizationInvitation } from "../../../../users/actions";
import {
  inviteOrganizationUser,
  removeOrganizationMember,
  updateOrganizationMemberProfile,
} from "../actions";

export type InstitutionUser = {
  membershipId: string;
  userId: string;
  fullName: string;
  email: string;
  status: string;
  isPrimaryAdmin: boolean;
  joinedAt: string | null;
  createdAt: string;
  roles: string[];
};

type Dialog = "create" | "invitations" | "view" | "edit" | "delete" | null;

export type InstitutionInvitation = {
  id: string;
  email: string;
  role: string;
  status: string;
  createdAt: string;
  updatedAt: string | null;
};

const inputClass = "w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-800 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" });
}

function Modal({ title, onClose, children, wide = false, showClose = true, closeOnEscape = true }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; showClose?: boolean; closeOnEscape?: boolean }) {
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  const closeOnEscapeRef = useRef(closeOnEscape);
  onCloseRef.current = onClose;
  closeOnEscapeRef.current = closeOnEscape;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    const dialog = dialogRef.current;
    const focusableSelector = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])";
    const focusTimer = window.requestAnimationFrame(() => dialog?.querySelector<HTMLElement>(focusableSelector)?.focus());

    function keepFocusInside(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (closeOnEscapeRef.current) onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector));
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", keepFocusInside);
    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener("keydown", keepFocusInside);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4" onMouseDown={(event) => event.stopPropagation()}>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${wide ? "max-w-5xl" : "max-w-xl"}`}>
        <header className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          {showClose && <button type="button" onClick={onClose} aria-label="Close modal" title="Close" className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:border-slate-400 hover:bg-slate-100 hover:text-slate-900"><X size={18} /></button>}
        </header>
        <div className="min-h-0 overflow-y-auto px-6 py-5">{children}</div>
      </section>
    </div>
  );
}

function ActionMessage({ message, success = false }: { message: string; success?: boolean }) {
  return <p role="status" className={`rounded-lg px-3.5 py-3 text-sm ${success ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"}`}>{message}</p>;
}

export default function InstitutionUsersManager({
  organizationId,
  organizationName,
  organizationActive,
  users,
  availableRoles,
  invitations,
  loadError,
}: {
  organizationId: string;
  organizationName: string;
  organizationActive: boolean;
  users: InstitutionUser[];
  availableRoles: string[];
  invitations: InstitutionInvitation[];
  loadError: string;
}) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const [selected, setSelected] = useState<InstitutionUser | null>(null);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const roles = [...new Set(["ORG_MEMBER", "ORG_ADMIN", ...availableRoles])].sort((a, b) => a.localeCompare(b));

  function open(nextDialog: Dialog, user?: InstitutionUser) {
    setDialog(nextDialog);
    setSelected(user ?? null);
    setMessage("");
    setSuccess(false);
  }

  function close() {
    if (pending) return;
    setDialog(null);
    setSelected(null);
    setMessage("");
    setSuccess(false);
  }

  function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setMessage("");
    startTransition(async () => {
      const result = await inviteOrganizationUser({
        organizationId,
        fullName: String(values.get("fullName") ?? ""),
        email: String(values.get("email") ?? ""),
        role: String(values.get("role") ?? "ORG_MEMBER"),
      });
      setMessage(result.message);
      setSuccess(result.success);
      if (result.success) {
        router.refresh();
        setDialog(null);
        setSelected(null);
      }
    });
  }

  function handleEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const values = new FormData(event.currentTarget);
    setMessage("");
    startTransition(async () => {
      const result = await updateOrganizationMemberProfile({
        organizationId,
        membershipId: selected.membershipId,
        fullName: String(values.get("fullName") ?? ""),
        email: String(values.get("email") ?? ""),
      });
      setMessage(result.message);
      setSuccess(result.success);
      if (result.success) {
        router.refresh();
        setDialog(null);
        setSelected(null);
      }
    });
  }

  function handleDelete() {
    if (!selected) return;
    setMessage("");
    startTransition(async () => {
      const result = await removeOrganizationMember(organizationId, selected.membershipId);
      setMessage(result.message);
      setSuccess(result.success);
      if (result.success) {
        router.refresh();
        setDialog(null);
        setSelected(null);
      }
    });
  }

  function handleResendInvitation(invitation: InstitutionInvitation) {
    setMessage("");
    startTransition(async () => {
      const result = await resendOrganizationInvitation(invitation.id);
      setMessage(result.message);
      setSuccess(result.success);
      if (result.success) router.refresh();
    });
  }

  function handleDeleteInvitation(invitation: InstitutionInvitation) {
    if (invitation.status === "ACCEPTED") return;
    if (!window.confirm(`Delete the invitation for ${invitation.email}?`)) return;
    setMessage("");
    startTransition(async () => {
      const result = await deleteOrganizationInvitation(invitation.id);
      setMessage(result.message);
      setSuccess(result.success);
      if (result.success) router.refresh();
    });
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Users at this institution</h2>
          <p className="mt-1 text-sm text-slate-500">Manage members and their institution access.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!organizationActive} title={!organizationActive ? "Activate the institution before creating users." : undefined} onClick={() => open("create")} className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#123B50] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#167D83] disabled:cursor-not-allowed disabled:opacity-50">
            <Plus size={17} /> Create user
          </button>
          <button type="button" onClick={() => open("invitations")} className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-teal-600 hover:text-teal-800">
            <Mail size={17} /> See invitations
          </button>
        </div>
      </header>

      {!organizationActive && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">This institution must be active before you can invite users.</p>}
      {loadError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">Could not load institution management data: {loadError}</p>}

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Full name</th><th className="px-4 py-3">Email</th><th className="px-4 py-3">Roles</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Joined</th><th className="px-4 py-3 text-right">Actions</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {users.length === 0 ? <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">No users are associated with this institution yet.</td></tr> : users.map((user) => (
              <tr key={user.membershipId} className="hover:bg-slate-50/70">
                <td className="px-4 py-3 font-medium text-slate-800">{user.fullName}{user.isPrimaryAdmin && <span className="ml-2 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">PRIMARY ADMIN</span>}</td>
                <td className="px-4 py-3 text-slate-600">{user.email}</td>
                <td className="px-4 py-3 text-slate-600">{user.roles.length ? user.roles.join(", ") : "—"}</td>
                <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${user.status === "ACTIVE" ? "bg-emerald-100 text-emerald-800" : user.status === "SUSPENDED" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>{user.status}</span></td>
                <td className="px-4 py-3 text-slate-600">{formatDate(user.joinedAt)}</td>
                <td className="px-4 py-3"><div className="flex justify-end gap-1.5">
                  <button type="button" aria-label={`View ${user.fullName}`} title="View" onClick={() => open("view", user)} className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:border-teal-500 hover:text-teal-800"><Eye size={16} /></button>
                  <button type="button" aria-label={`Edit ${user.fullName}`} title="Edit" onClick={() => open("edit", user)} className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:border-blue-500 hover:text-blue-700"><Pencil size={16} /></button>
                  <button type="button" disabled={user.status === "REMOVED"} aria-label={`Remove ${user.fullName}`} title="Remove from institution" onClick={() => open("delete", user)} className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-rose-600 hover:border-rose-400 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"><Trash2 size={16} /></button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dialog === "create" && <Modal title={`Create user · ${organizationName}`} onClose={close} showClose={false} closeOnEscape={false}>
        <form onSubmit={handleCreate} className="space-y-4">
          <p className="text-sm text-slate-600">An invitation email will be sent. The user joins the institution after accepting the invitation.</p>
          <label className="block text-sm font-medium text-slate-700">Full name<input name="fullName" required maxLength={150} autoComplete="name" className={`mt-1.5 ${inputClass}`} /></label>
          <label className="block text-sm font-medium text-slate-700">Email address<input name="email" type="email" required maxLength={254} autoComplete="email" className={`mt-1.5 ${inputClass}`} /></label>
          <label className="block text-sm font-medium text-slate-700">Institution role<select name="role" defaultValue="ORG_MEMBER" className={`mt-1.5 ${inputClass}`}>{roles.map((role) => <option key={role} value={role}>{role}{role === "ORG_ADMIN" ? " — Primary administrator" : ""}</option>)}</select></label>
          {message && <ActionMessage message={message} success={success} />}
          <div className="flex justify-end gap-2 pt-2"><button type="button" disabled={pending} onClick={close} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed">Cancel</button><button type="submit" disabled={pending} aria-busy={pending} className="cursor-pointer rounded-lg bg-[#123B50] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#167D83] disabled:cursor-wait disabled:opacity-60">{pending ? "Creating user..." : "Create user"}</button></div>
        </form>
      </Modal>}

      {dialog === "invitations" && <Modal title={`Organization invitations · ${organizationName}`} onClose={close} wide>
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Review every invitation sent by this institution. Pending or failed invitations can be resent or deleted.</p>
          {message && <ActionMessage message={message} success={success} />}
          {invitations.length === 0 ? <p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-500">No invitations have been sent for this institution.</p> : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Email</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Sent</th><th className="px-4 py-3">Last updated</th><th className="px-4 py-3">Actions</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{invitations.map((invitation) => <tr key={invitation.id}>
                  <td className="px-4 py-3">{invitation.email}</td>
                  <td className="px-4 py-3">{invitation.role}</td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${invitation.status === "ACCEPTED" ? "bg-emerald-100 text-emerald-800" : invitation.status === "PENDING" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>{invitation.status}</span></td>
                  <td className="px-4 py-3">{formatDate(invitation.createdAt)}</td>
                  <td className="px-4 py-3">{formatDate(invitation.updatedAt)}</td>
                  <td className="px-4 py-3"><div className="flex items-center gap-2">
                    {invitation.status === "ACCEPTED" ? <span className="text-xs text-slate-500">Accepted</span> : <>
                      <button type="button" disabled={pending || !organizationActive} onClick={() => handleResendInvitation(invitation)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-teal-200 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:cursor-wait disabled:opacity-50"><Send size={13} /> Resend invitation</button>
                      <button type="button" disabled={pending} onClick={() => handleDeleteInvitation(invitation)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-wait disabled:opacity-50"><Trash2 size={13} /> Delete</button>
                    </>}
                  </div></td>
                </tr>)}</tbody>
              </table>
            </div>
          )}
          <div className="flex justify-end"><button type="button" disabled={pending} onClick={close} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed">Close</button></div>
        </div>
      </Modal>}

      {selected && dialog === "view" && <Modal title="User details" onClose={close}>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div><dt className="text-xs font-semibold uppercase text-slate-500">Full name</dt><dd className="mt-1 text-sm text-slate-900">{selected.fullName}</dd></div>
          <div><dt className="text-xs font-semibold uppercase text-slate-500">Email</dt><dd className="mt-1 break-all text-sm text-slate-900">{selected.email}</dd></div>
          <div><dt className="text-xs font-semibold uppercase text-slate-500">Institution status</dt><dd className="mt-1 text-sm text-slate-900">{selected.status}</dd></div>
          <div><dt className="text-xs font-semibold uppercase text-slate-500">Primary administrator</dt><dd className="mt-1 text-sm text-slate-900">{selected.isPrimaryAdmin ? "Yes" : "No"}</dd></div>
          <div><dt className="text-xs font-semibold uppercase text-slate-500">Roles</dt><dd className="mt-1 text-sm text-slate-900">{selected.roles.length ? selected.roles.join(", ") : "None"}</dd></div>
          <div><dt className="text-xs font-semibold uppercase text-slate-500">Joined</dt><dd className="mt-1 text-sm text-slate-900">{formatDate(selected.joinedAt)}</dd></div>
          <div><dt className="text-xs font-semibold uppercase text-slate-500">Membership created</dt><dd className="mt-1 text-sm text-slate-900">{formatDate(selected.createdAt)}</dd></div>
          <div><dt className="text-xs font-semibold uppercase text-slate-500">User ID</dt><dd className="mt-1 break-all text-xs text-slate-600">{selected.userId}</dd></div>
        </dl>
        <div className="mt-6 flex justify-end"><button type="button" onClick={close} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Close</button></div>
      </Modal>}

      {selected && dialog === "edit" && <Modal title="Edit institution user" onClose={close}>
        <form onSubmit={handleEdit} className="space-y-4">
          <label className="block text-sm font-medium text-slate-700">Full name<input name="fullName" required maxLength={150} defaultValue={selected.fullName} className={`mt-1.5 ${inputClass}`} /></label>
          <label className="block text-sm font-medium text-slate-700">Email address<input name="email" type="email" required maxLength={254} defaultValue={selected.email === "—" ? "" : selected.email} className={`mt-1.5 ${inputClass}`} /></label>
          <p className="text-xs text-slate-500">Changing the email may require the user to confirm the new address. Roles: {selected.roles.length ? selected.roles.join(", ") : "none"}.</p>
          {message && <ActionMessage message={message} success={success} />}
          <div className="flex justify-end gap-2"><button type="button" disabled={pending} onClick={close} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button><button type="submit" disabled={pending} className="cursor-pointer rounded-lg bg-[#123B50] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#167D83] disabled:cursor-wait disabled:opacity-60">{pending ? "Saving..." : "Save changes"}</button></div>
        </form>
      </Modal>}

      {selected && dialog === "delete" && <Modal title="Remove user from institution?" onClose={close}>
        <p className="text-sm leading-6 text-slate-600"><strong className="text-slate-900">{selected.fullName}</strong> will lose access and roles for <strong className="text-slate-900">{organizationName}</strong>. Their user account and access to other institutions will remain.</p>
        {message && <div className="mt-4"><ActionMessage message={message} success={success} /></div>}
        <div className="mt-6 flex justify-end gap-2"><button type="button" disabled={pending} onClick={close} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button><button type="button" disabled={pending} onClick={handleDelete} className="cursor-pointer rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-wait disabled:opacity-60">{pending ? "Removing..." : "Yes, remove user"}</button></div>
      </Modal>}
    </section>
  );
}
