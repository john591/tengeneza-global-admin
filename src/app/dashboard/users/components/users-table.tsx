"use client";

import { useRouter } from "next/navigation";
import { Eye, KeyRound, Mail, Pencil, Plus, Send, ShieldCheck, Trash2, UserPlus, UsersRound, X } from "lucide-react";
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import {
  assignOrganizationRoles,
  createPlatformUser,
  deletePlatformUser,
  revokeOrganizationRole,
  setGlobalAdminStatus,
  deleteOrganizationInvitation,
  resendOrganizationInvitation,
  updateOrganizationMemberStatus,
  updatePlatformUser,
} from "../actions";

export type RoleAssignment = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  scope: string;
  role: string;
  organizationId: string | null;
  organizationName: string;
  createdAt: string;
  revokedAt: string | null;
};

export type GlobalAdminRecord = {
  userId: string;
  userName: string;
  email: string;
  status: string;
  createdAt: string;
};

export type InvitationRecord = {
  id: string;
  email: string;
  role: string;
  status: string;
  organizationId: string;
  organizationName: string;
  createdAt: string;
  updatedAt: string;
};

export type OrganizationOption = { id: string; name: string; status: string };

export type MembershipRecord = {
  id: string;
  userId: string;
  userName: string;
  email: string;
  organizationId: string;
  organizationName: string;
  status: string;
  isPrimaryAdmin: boolean;
  joinedAt: string | null;
  createdAt: string;
};

export type PlatformUser = {
  id: string;
  fullName: string;
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
  emailConfirmedAt: string | null;
  organizationName: string | null;
  roles: RoleAssignment[];
  globalAdmin: GlobalAdminRecord | null;
};

type Dialog = "view" | "edit" | "delete" | "invitations" | "roles" | "globalAdmins" | "members" | "create" | "userRoles" | null;

function formatDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });
}

function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";

    const dialog = dialogRef.current;
    const focusableSelector = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])";
    const focusFirst = () => dialog?.querySelector<HTMLElement>(focusableSelector)?.focus();
    const focusTimer = window.requestAnimationFrame(focusFirst);

    function keepFocusInside(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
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
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${wide ? "max-w-5xl" : "max-w-lg"}`}>
        <header className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close modal" title="Close" className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:border-slate-400 hover:bg-slate-100 hover:text-slate-900">
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto px-6 py-5">{children}</div>
      </section>
    </div>
  );
}

export default function UsersTable({
  users,
  currentUserId,
  invitations,
  roles,
  globalAdmins,
  memberships,
  organizations,
  loadError,
  hasMoreUsers,
}: {
  users: PlatformUser[];
  currentUserId: string;
  invitations: InvitationRecord[];
  roles: RoleAssignment[];
  globalAdmins: GlobalAdminRecord[];
  memberships: MembershipRecord[];
  organizations: OrganizationOption[];
  loadError: string;
  hasMoreUsers: boolean;
}) {
  const [selectedUser, setSelectedUser] = useState<PlatformUser | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [message, setMessage] = useState("");
  const [roleOrganizationId, setRoleOrganizationId] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function openDialog(nextDialog: Dialog, user?: PlatformUser) {
    setSelectedUser(user ?? null);
    setDialog(nextDialog);
    setMessage("");
    if (nextDialog === "userRoles") {
      setRoleOrganizationId(user?.roles.find((role) => role.organizationId)?.organizationId ?? organizations.find((organization) => organization.status === "ACTIVE")?.id ?? "");
    }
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
    const values = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await updatePlatformUser({
        id: selectedUser.id,
        fullName: String(values.get("fullName") ?? ""),
        email: String(values.get("email") ?? ""),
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

  function handleCreateUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await createPlatformUser({
        fullName: String(values.get("fullName") ?? ""),
        email: String(values.get("email") ?? ""),
        password: String(values.get("password") ?? ""),
      });
      setMessage(result.message);
      if (result.success) router.refresh();
    });
  }

  function handleAssignRoles(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedUser) return;
    const values = new FormData(event.currentTarget);
    const roleNames = String(values.get("roles") ?? "").split(/[\n,]+/).map((role) => role.trim()).filter(Boolean);
    startTransition(async () => {
      const result = await assignOrganizationRoles({
        userId: selectedUser.id,
        organizationId: roleOrganizationId,
        roles: roleNames,
      });
      setMessage(result.message);
      if (result.success) router.refresh();
    });
  }

  function runGlobalAdminChange(userId: string, status: "ACTIVE" | "SUSPENDED" | "REMOVED") {
    setMessage("");
    startTransition(async () => {
      const result = await setGlobalAdminStatus(userId, status);
      setMessage(result.message);
      if (result.success) router.refresh();
    });
  }

  function runInvitationResend(invitation: InvitationRecord) {
    setMessage("");
    startTransition(async () => {
      const result = await resendOrganizationInvitation(invitation.id);
      setMessage(result.message);
      if (result.success) router.refresh();
    });
  }

  function runInvitationDelete(invitation: InvitationRecord) {
    if (invitation.status === "ACCEPTED") return;
    if (!window.confirm(`Delete the invitation for ${invitation.email} to ${invitation.organizationName}?`)) return;
    setMessage("");
    startTransition(async () => {
      const result = await deleteOrganizationInvitation(invitation.id);
      setMessage(result.message);
      if (result.success) router.refresh();
    });
  }

  function runRoleRevoke(roleId: string) {
    setMessage("");
    startTransition(async () => {
      const result = await revokeOrganizationRole(roleId);
      setMessage(result.message);
      if (result.success) router.refresh();
    });
  }

  function runMembershipChange(membership: MembershipRecord, status: "ACTIVE" | "SUSPENDED" | "REMOVED") {
    if (status === "REMOVED" && !window.confirm(`Remove ${membership.userName} from ${membership.organizationName}? Their organization roles will also be revoked.`)) return;
    setMessage("");
    startTransition(async () => {
      const result = await updateOrganizationMemberStatus(membership.id, status);
      setMessage(result.message);
      if (result.success) router.refresh();
    });
  }

  const activeOrganizations = organizations.filter((organization) => organization.status === "ACTIVE");

  return (
    <section className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
        <div>
          <p className="text-sm font-medium text-teal-700">TENGENEZA GLOBAL ADMIN</p>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">User Management</h1>
          <p className="mt-2 text-sm text-slate-500">View accounts, roles, invitations, and platform access.</p>
        </div>
        <nav aria-label="User management tools" className="flex flex-wrap gap-2">
          <button type="button" onClick={() => openDialog("invitations")} className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-teal-500 hover:text-teal-800">
            <Mail size={16} /> Invitations
          </button>
          <button type="button" onClick={() => openDialog("roles")} className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-teal-500 hover:text-teal-800">
            <KeyRound size={16} /> Roles
          </button>
          <button type="button" onClick={() => openDialog("globalAdmins")} className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-teal-500 hover:text-teal-800">
            <ShieldCheck size={16} /> Global Admin
          </button>
          <button type="button" onClick={() => openDialog("members")} className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-teal-500 hover:text-teal-800">
            <UsersRound size={16} /> Organization Members
          </button>
          <button type="button" onClick={() => openDialog("create")} className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-800">
            <UserPlus size={16} /> Create user
          </button>
        </nav>
      </header>

      {loadError ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">Unable to load user management data: {loadError}</div>
      ) : users.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="font-semibold text-slate-800">No users to display</h2>
          <p className="mt-2 text-sm text-slate-500">Create an account to get started.</p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-4 font-semibold">User</th>
                    <th className="px-5 py-4 font-semibold">Email</th>
                    <th className="px-5 py-4 font-semibold">Roles</th>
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
                        <td className="px-5 py-3">
                          <div className="flex max-w-[390px] flex-wrap items-center gap-1.5">
                            {user.globalAdmin && <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${user.globalAdmin.status === "ACTIVE" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>GLOBAL_ADMIN · {user.globalAdmin.status}</span>}
                            {user.roles.map((role) => <span key={role.id} title={role.organizationName} className="rounded-full bg-sky-100 px-2 py-1 text-[11px] font-semibold text-sky-800">{role.role}{role.organizationName !== "—" ? ` · ${role.organizationName}` : ""}</span>)}
                            {!user.globalAdmin && user.roles.length === 0 && <span className="text-xs text-slate-400">No roles</span>}
                            <button type="button" onClick={() => openDialog("userRoles", user)} aria-label={`Add roles for ${user.fullName || user.email}`} title="Add organization roles" className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-slate-200 text-slate-500 hover:border-teal-500 hover:bg-teal-50 hover:text-teal-800"><Plus size={15} /></button>
                          </div>
                        </td>
                        <td className="px-5 py-4 text-slate-600">{formatDate(user.createdAt)}</td>
                        <td className="px-5 py-4">
                          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${confirmed ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{confirmed ? "Confirmed" : "Pending confirmation"}</span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-center gap-1">
                            <button type="button" onClick={() => openDialog("view", user)} aria-label={`View ${user.fullName || user.email}`} title="View" className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-sky-50 hover:text-sky-700"><Eye size={17} /></button>
                            <button type="button" onClick={() => openDialog("edit", user)} aria-label={`Edit ${user.fullName || user.email}`} title="Edit" className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-amber-50 hover:text-amber-700"><Pencil size={17} /></button>
                            <button type="button" onClick={() => openDialog("delete", user)} aria-label={`Delete ${user.fullName || user.email}`} title={user.id === currentUserId ? "You cannot delete your active account" : "Delete"} disabled={user.id === currentUserId} className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-40"><Trash2 size={17} /></button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          {hasMoreUsers && <p className="px-1 py-2 text-xs text-slate-500">Showing the first 100 accounts.</p>}
        </div>
      )}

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
            <Detail label="Roles" value={[...(selectedUser.globalAdmin ? [`Global Admin (${selectedUser.globalAdmin.status})`] : []), ...selectedUser.roles.map((role) => `${role.role} · ${role.organizationName}`)].join(", ") || "No assigned roles"} />
          </dl>
        </Modal>
      )}

      {selectedUser && dialog === "edit" && (
        <Modal title="Edit user" onClose={closeDialog}>
          <form onSubmit={handleUpdate} className="space-y-4">
            <label className="block text-sm font-medium text-slate-700">Full name<input name="fullName" defaultValue={selectedUser.fullName} required maxLength={150} className={inputClass} /></label>
            <label className="block text-sm font-medium text-slate-700">Email address<input name="email" type="email" defaultValue={selectedUser.email} required maxLength={254} className={inputClass} /></label>
            <p className="text-xs text-slate-500">Changing the email address will require the user to confirm the new address.</p>
            <ActionMessage message={message} />
            <FormButtons onCancel={closeDialog} pending={pending} submitLabel="Save changes" busyLabel="Saving…" />
          </form>
        </Modal>
      )}

      {selectedUser && dialog === "delete" && (
        <Modal title="Delete user" onClose={closeDialog}>
          <form onSubmit={handleDelete} className="space-y-4">
            <p className="text-sm leading-6 text-slate-600">Permanently delete <strong className="text-slate-900">{selectedUser.fullName || selectedUser.email}</strong>? This removes the account and its access to the platform.</p>
            <label className="block text-sm font-medium text-slate-700">Type <span className="font-bold text-red-700">DELETE</span> to confirm<input name="confirmation" required pattern="DELETE" autoComplete="off" className={inputClass} /></label>
            <ActionMessage message={message} error />
            <FormButtons onCancel={closeDialog} pending={pending} submitLabel="Delete account" busyLabel="Deleting…" danger />
          </form>
        </Modal>
      )}

      {dialog === "create" && (
        <Modal title="Create new user" onClose={closeDialog}>
          <form onSubmit={handleCreateUser} className="space-y-4">
            <label className="block text-sm font-medium text-slate-700">Full name<input name="fullName" required maxLength={150} className={inputClass} /></label>
            <label className="block text-sm font-medium text-slate-700">Email address<input name="email" type="email" required maxLength={254} className={inputClass} /></label>
            <label className="block text-sm font-medium text-slate-700">Temporary password<input name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" className={inputClass} /></label>
            <p className="text-xs text-slate-500">The account is created as confirmed. Share the temporary password securely with the user.</p>
            <ActionMessage message={message} />
            <FormButtons onCancel={closeDialog} pending={pending} submitLabel="Create user" busyLabel="Creating…" />
          </form>
        </Modal>
      )}

      {dialog === "invitations" && (
        <Modal title="Organization invitations" onClose={closeDialog} wide>
          {message && <ActionMessage message={message} />}
          {invitations.length === 0 ? <p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-500">No organization invitations found.</p> : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Email</th><th className="px-4 py-3">Organization</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Created</th><th className="px-4 py-3">Actions</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{invitations.map((invitation) => <tr key={invitation.id}><td className="px-4 py-3">{invitation.email}</td><td className="px-4 py-3">{invitation.organizationName}</td><td className="px-4 py-3">{invitation.role}</td><td className="px-4 py-3">{invitation.status}</td><td className="px-4 py-3">{formatDate(invitation.createdAt)}</td><td className="px-4 py-3"><div className="flex items-center gap-2">{invitation.status === "ACCEPTED" ? <span className="text-xs text-slate-500">Accepted</span> : <><button type="button" disabled={pending} onClick={() => runInvitationResend(invitation)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-teal-200 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:cursor-wait disabled:opacity-50"><Send size={13} /> Resend</button><button type="button" disabled={pending} onClick={() => runInvitationDelete(invitation)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-wait disabled:opacity-50"><Trash2 size={13} /> Delete</button></>}</div></td></tr>)}</tbody>
              </table>
            </div>
          )}
        </Modal>
      )}

      {dialog === "roles" && (
        <Modal title="Role assignments" onClose={closeDialog} wide>
          {message && <ActionMessage message={message} />}
          {roles.length === 0 ? <p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-500">No role assignments found.</p> : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">User</th><th className="px-4 py-3">Scope</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Organization</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Action</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{roles.map((role) => <tr key={role.id}><td className="px-4 py-3">{role.userName}<span className="block text-xs text-slate-500">{role.userEmail}</span></td><td className="px-4 py-3">{role.scope}</td><td className="px-4 py-3 font-medium">{role.role}</td><td className="px-4 py-3">{role.organizationName}</td><td className="px-4 py-3">{role.revokedAt ? "Revoked" : "Active"}</td><td className="px-4 py-3">{role.revokedAt ? "—" : <button type="button" disabled={pending} onClick={() => runRoleRevoke(role.id)} className="cursor-pointer rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-wait">Revoke</button>}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </Modal>
      )}

      {dialog === "globalAdmins" && (
        <Modal title="Global Admin access" onClose={closeDialog} wide>
          <form onSubmit={(event) => {
            event.preventDefault();
            const userId = String(new FormData(event.currentTarget).get("userId") ?? "");
            runGlobalAdminChange(userId, "ACTIVE");
          }} className="mb-5 flex flex-col gap-3 sm:flex-row">
            <select name="userId" required defaultValue="" className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">
              <option value="" disabled>Select a user to add</option>
              {users.filter((user) => !user.globalAdmin).map((user) => <option key={user.id} value={user.id}>{user.fullName || user.email} · {user.email}</option>)}
            </select>
            <button type="submit" disabled={pending || users.every((user) => user.globalAdmin)} className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"><Plus size={16} /> Add Global Admin</button>
          </form>
          {message && <ActionMessage message={message} />}
          {globalAdmins.length === 0 ? <p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-500">No Global Admin accounts found.</p> : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[650px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">User</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Created</th><th className="px-4 py-3">Actions</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{globalAdmins.map((record) => <tr key={record.userId}><td className="px-4 py-3">{record.userName}<span className="block text-xs text-slate-500">{record.email}</span></td><td className="px-4 py-3">{record.status}</td><td className="px-4 py-3">{formatDate(record.createdAt)}</td><td className="px-4 py-3"><div className="flex gap-2"><button type="button" disabled={pending || record.userId === currentUserId || record.status === "ACTIVE"} onClick={() => runGlobalAdminChange(record.userId, "ACTIVE")} className="cursor-pointer rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50">Activate</button><button type="button" disabled={pending || record.userId === currentUserId || record.status === "SUSPENDED"} onClick={() => runGlobalAdminChange(record.userId, "SUSPENDED")} className="cursor-pointer rounded-md border border-amber-200 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50">Suspend</button><button type="button" disabled={pending || record.userId === currentUserId} onClick={() => runGlobalAdminChange(record.userId, "REMOVED")} className="cursor-pointer rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50">Remove</button></div></td></tr>)}</tbody>
              </table>
            </div>
          )}
        </Modal>
      )}

      {dialog === "members" && (
        <Modal title="Organization members" onClose={closeDialog} wide>
          <p className="mb-4 text-sm text-slate-500">Suspending or removing a member also revokes their roles for that organization. Reactivating a member does not restore those roles.</p>
          {message && <ActionMessage message={message} />}
          {memberships.length === 0 ? <p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-500">No organization memberships found.</p> : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Member</th><th className="px-4 py-3">Organization</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Primary admin</th><th className="px-4 py-3">Joined</th><th className="px-4 py-3">Actions</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{memberships.map((membership) => <tr key={membership.id}>
                  <td className="px-4 py-3">{membership.userName}<span className="block text-xs text-slate-500">{membership.email}</span></td>
                  <td className="px-4 py-3">{membership.organizationName}</td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${membership.status === "ACTIVE" ? "bg-emerald-100 text-emerald-800" : membership.status === "SUSPENDED" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>{membership.status}</span></td>
                  <td className="px-4 py-3">{membership.isPrimaryAdmin ? "Yes" : "No"}</td>
                  <td className="px-4 py-3">{formatDate(membership.joinedAt)}</td>
                  <td className="px-4 py-3"><div className="flex gap-2">
                    {membership.status !== "ACTIVE" && <button type="button" disabled={pending} onClick={() => runMembershipChange(membership, "ACTIVE")} className="cursor-pointer rounded-md border border-emerald-200 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50">Activate</button>}
                    {membership.status === "ACTIVE" && <button type="button" disabled={pending} onClick={() => runMembershipChange(membership, "SUSPENDED")} className="cursor-pointer rounded-md border border-amber-200 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50">Suspend</button>}
                    {membership.status !== "REMOVED" && <button type="button" disabled={pending} onClick={() => runMembershipChange(membership, "REMOVED")} className="cursor-pointer rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50">Remove</button>}
                  </div></td>
                </tr>)}</tbody>
              </table>
            </div>
          )}
        </Modal>
      )}

      {selectedUser && dialog === "userRoles" && (
        <Modal title={`Manage roles · ${selectedUser.fullName || selectedUser.email}`} onClose={closeDialog}>
          <form onSubmit={handleAssignRoles} className="space-y-4">
            <label className="block text-sm font-medium text-slate-700">Organization<select value={roleOrganizationId} onChange={(event) => setRoleOrganizationId(event.target.value)} required className={inputClass}><option value="" disabled>Select an active organization</option>{activeOrganizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}</select></label>
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Roles currently assigned here</p><div className="mt-2 flex flex-wrap gap-2">{selectedUser.roles.filter((role) => role.organizationId === roleOrganizationId).length ? selectedUser.roles.filter((role) => role.organizationId === roleOrganizationId).map((role) => <span key={role.id} className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-800">{role.role}</span>) : <span className="text-sm text-slate-500">None</span>}</div></div>
            <label className="block text-sm font-medium text-slate-700">Add one or more roles<textarea name="roles" required rows={3} placeholder="ORG_ADMIN, ORG_EDITOR" className={inputClass} /><span className="mt-1 block text-xs font-normal text-slate-500">Separate role names with commas. Use letters, numbers, and underscores.</span></label>
            <p className="text-xs text-slate-500">Assigning a role creates an active organization membership if the user does not already have one.</p>
            <ActionMessage message={message} />
            <FormButtons onCancel={closeDialog} pending={pending} submitLabel="Add roles" busyLabel="Assigning…" />
          </form>
        </Modal>
      )}
    </section>
  );
}

const inputClass = "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";

function ActionMessage({ message, error = false }: { message: string; error?: boolean }) {
  if (!message) return null;
  return <p role={error ? "alert" : "status"} className={`rounded-lg p-3 text-sm ${error ? "bg-red-50 text-red-800" : "bg-slate-50 text-slate-700"}`}>{message}</p>;
}

function FormButtons({ onCancel, pending, submitLabel, busyLabel, danger = false }: { onCancel: () => void; pending: boolean; submitLabel: string; busyLabel: string; danger?: boolean }) {
  return (
    <div className="flex justify-end gap-3 pt-2">
      <button type="button" onClick={onCancel} disabled={pending} className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-wait">Cancel</button>
      <button type="submit" disabled={pending} className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-60 ${danger ? "bg-red-700 hover:bg-red-800" : "bg-teal-700 hover:bg-teal-800"}`}>{pending ? busyLabel : submitLabel}</button>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 rounded-lg bg-slate-50 p-3"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt><dd className="mt-1 break-words text-sm text-slate-900">{value}</dd></div>;
}
