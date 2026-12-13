"use client";

import PageHeader from "@/components/page-header";
import { useRouter } from "next/navigation";
import { Ban, Eye, KeyRound, Mail, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, UserCheck, UserPlus, UsersRound } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";

import { PASSWORD_MIN_LENGTH, PASSWORD_RULE, passwordProblem } from "@/lib/users/validation";
import {
  assignOrganizationRoles,
  createPlatformUser,
  deletePlatformUser,
  setPlatformUserAccess,
  updatePlatformUser,
} from "../actions";
import type {
  GlobalAdminRecord,
  InvitationRecord,
  MembershipRecord,
  OrganizationOption,
  PlatformUser,
  RoleAssignment,
  UserDirectoryQuery,
} from "../types";
import { GlobalAdminsDialog, InvitationsDialog, MembersDialog, RolesDialog } from "./access-dialogs";
import {
  ActionMessage,
  ConfirmDialog,
  Detail,
  FormButtons,
  formatDate,
  inputClass,
  Modal,
  type ActionResult,
  type ConfirmRequest,
  type Feedback,
} from "./user-management-ui";
import UserStatusBadge from "./user-status-badge";
import { UsersPagination, UsersSearchForm } from "./users-toolbar";

type Dialog = "view" | "edit" | "delete" | "invitations" | "roles" | "globalAdmins" | "members" | "create" | "userRoles" | null;

const toolButtonClass = "inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-teal-500 hover:text-teal-800";
const iconButtonClass = "inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition disabled:cursor-not-allowed disabled:opacity-40";

/** A random password that satisfies the server policy, from the browser's CSPRNG. */
function generatePassword(length = 20) {
  const groups = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%*-_=+?"];
  const all = groups.join("");
  const random = (max: number) => {
    const values = new Uint32Array(1);
    // Rejection sampling avoids modulo bias.
    const limit = Math.floor(0x1_0000_0000 / max) * max;
    do crypto.getRandomValues(values); while (values[0] >= limit);
    return values[0] % max;
  };
  const characters = groups.map((group) => group[random(group.length)]);
  while (characters.length < length) characters.push(all[random(all.length)]);
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const swap = random(index + 1);
    [characters[index], characters[swap]] = [characters[swap], characters[index]];
  }
  return characters.join("");
}

export default function UsersTable({
  users,
  query,
  currentUserId,
  invitations,
  roles,
  globalAdmins,
  memberships,
  organizations,
  dialogLimit,
  loadErrors,
}: {
  users: PlatformUser[];
  query: UserDirectoryQuery;
  currentUserId: string;
  invitations: InvitationRecord[];
  roles: RoleAssignment[];
  globalAdmins: GlobalAdminRecord[];
  memberships: MembershipRecord[];
  organizations: OrganizationOption[];
  dialogLimit: number;
  loadErrors: string[];
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [roleOrganizationId, setRoleOrganizationId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  // Look the user up on every render so dialogs show fresh data after refresh.
  const selectedUser = users.find((user) => user.id === selectedId) ?? null;
  const activeOrganizations = organizations.filter((organization) => organization.status === "ACTIVE");

  function openDialog(nextDialog: Dialog, user?: PlatformUser) {
    setSelectedId(user?.id ?? null);
    setDialog(nextDialog);
    setFeedback(null);
    setPassword("");
    setShowPassword(false);
    if (nextDialog === "userRoles") {
      setRoleOrganizationId(user?.roles.find((role) => role.organizationId)?.organizationId ?? activeOrganizations[0]?.id ?? "");
    }
  }

  function closeDialog() {
    if (pending) return;
    setDialog(null);
    setSelectedId(null);
    setFeedback(null);
  }

  /** Runs a server action, shows its message, and refreshes the data on success. */
  function run(action: () => Promise<ActionResult>, options: { closeOnSuccess?: boolean } = {}) {
    setFeedback(null);
    startTransition(async () => {
      let result: ActionResult;
      try {
        result = await action();
      } catch {
        result = { success: false, message: "The request failed. Check your connection and try again." };
      }
      setFeedback({ text: result.message, error: !result.success });
      if (!result.success) return;
      router.refresh();
      if (options.closeOnSuccess) {
        setDialog(null);
        setSelectedId(null);
      }
    });
  }

  function askConfirm(request: ConfirmRequest) {
    setFeedback(null);
    setConfirmRequest(request);
  }

  function runConfirmed() {
    if (!confirmRequest) return;
    const request = confirmRequest;
    setFeedback(null);
    startTransition(async () => {
      let result: ActionResult;
      try {
        result = await request.run();
      } catch {
        result = { success: false, message: "The request failed. Check your connection and try again." };
      }
      setFeedback({ text: result.message, error: !result.success });
      if (result.success) {
        setConfirmRequest(null);
        router.refresh();
      }
    });
  }

  function closeConfirm() {
    if (pending) return;
    setConfirmRequest(null);
    setFeedback(null);
  }

  function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedUser) return;
    const values = new FormData(event.currentTarget);
    const id = selectedUser.id;
    run(() => updatePlatformUser({ id, fullName: String(values.get("fullName") ?? ""), email: String(values.get("email") ?? "") }), { closeOnSuccess: true });
  }

  function handleDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedUser) return;
    const confirmation = String(new FormData(event.currentTarget).get("confirmation") ?? "");
    const id = selectedUser.id;
    run(() => deletePlatformUser(id, confirmation), { closeOnSuccess: true });
  }

  function handleCreateUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const fullName = String(values.get("fullName") ?? "");
    const email = String(values.get("email") ?? "");
    const problem = passwordProblem(password, { email, fullName });
    if (problem) {
      setFeedback({ text: problem, error: true });
      return;
    }
    run(async () => {
      const result = await createPlatformUser({ fullName, email, password });
      if (result.success) {
        form.reset();
        setPassword("");
      }
      return result;
    });
  }

  function handleAssignRoles(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedUser) return;
    const form = event.currentTarget;
    const roleNames = String(new FormData(form).get("roles") ?? "").split(/[\n,]+/).map((role) => role.trim()).filter(Boolean);
    const userId = selectedUser.id;
    run(async () => {
      const result = await assignOrganizationRoles({ userId, organizationId: roleOrganizationId, roles: roleNames });
      if (result.success) form.reset();
      return result;
    });
  }

  function confirmAccessChange(user: PlatformUser) {
    const disabling = user.status !== "DISABLED";
    askConfirm(disabling
      ? {
          title: "Disable account",
          body: <>Block sign-in for <strong className="text-slate-900">{user.fullName || user.email}</strong>? Their data, roles and memberships are kept, and you can re-enable the account at any time.</>,
          confirmLabel: "Disable account",
          danger: true,
          run: () => setPlatformUserAccess(user.id, "DISABLED"),
        }
      : {
          title: "Re-enable account",
          body: <>Allow <strong className="text-slate-900">{user.fullName || user.email}</strong> to sign in again?</>,
          confirmLabel: "Re-enable",
          run: () => setPlatformUserAccess(user.id, "ENABLED"),
        });
  }

  const dialogProps = { pending, feedback, onClose: closeDialog, run, confirm: askConfirm, limit: dialogLimit };
  const pageFeedback = !dialog && !confirmRequest ? feedback : null;

  return (
    <section className="mx-auto max-w-7xl space-y-6">
      <PageHeader title="Users" description="Accounts, organization roles, invitations and Global Admin access." actions={
        <nav aria-label="User management tools" className="flex flex-wrap gap-2">
          <button type="button" onClick={() => openDialog("invitations")} className={toolButtonClass}><Mail size={16} /> Invitations</button>
          <button type="button" onClick={() => openDialog("roles")} className={toolButtonClass}><KeyRound size={16} /> Roles</button>
          <button type="button" onClick={() => openDialog("globalAdmins")} className={toolButtonClass}><ShieldCheck size={16} /> Global Admin</button>
          <button type="button" onClick={() => openDialog("members")} className={toolButtonClass}><UsersRound size={16} /> Organization Members</button>
          <button type="button" onClick={() => openDialog("create")} className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-800"><UserPlus size={16} /> Create user</button>
        </nav>
      } />

      <UsersSearchForm key={`${query.search}|${query.status ?? ""}`} query={query} />

      {loadErrors.length > 0 && (
        <div role="alert" className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between">
          <span>Some data could not be loaded ({loadErrors.join(", ")}). The page may be incomplete.</span>
          <button type="button" onClick={() => router.refresh()} className="inline-flex cursor-pointer items-center gap-2 self-start rounded-lg border border-red-300 bg-white px-3 py-1.5 font-semibold hover:bg-red-100"><RefreshCw size={14} /> Retry</button>
        </div>
      )}

      <ActionMessage feedback={pageFeedback} />

      {users.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="font-semibold text-slate-800">{query.search || query.status ? "No accounts match these filters" : "No users to display"}</h2>
          <p className="mt-2 text-sm text-slate-500">{query.search || query.status ? "Try a different search or clear the filters." : "Create an account to get started."}</p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] text-left text-sm">
                <caption className="sr-only">Platform accounts</caption>
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="px-5 py-4 font-semibold">User</th>
                    <th scope="col" className="px-5 py-4 font-semibold">Roles</th>
                    <th scope="col" className="px-5 py-4 font-semibold">Last sign-in</th>
                    <th scope="col" className="px-5 py-4 font-semibold">Status</th>
                    <th scope="col" className="px-4 py-4 text-center font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((user) => {
                    const label = user.fullName || user.email;
                    const self = user.id === currentUserId;
                    return (
                      <tr key={user.id} className="hover:bg-slate-50/70">
                        <th scope="row" className="px-5 py-4 text-left font-normal">
                          <span className="block font-medium text-slate-900">{user.fullName || "—"}{self && <span className="ml-2 text-xs font-normal text-teal-700">(you)</span>}</span>
                          <span className="block text-slate-500">{user.email || "—"}</span>
                        </th>
                        <td className="px-5 py-3">
                          <div className="flex max-w-[420px] flex-wrap items-center gap-1.5">
                            {user.globalAdmin && <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${user.globalAdmin.status === "ACTIVE" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>GLOBAL_ADMIN · {user.globalAdmin.status}</span>}
                            {user.roles.map((role) => <span key={role.id} title={role.organizationName} className="rounded-full bg-sky-100 px-2 py-1 text-[11px] font-semibold text-sky-800">{role.role}{role.organizationName !== "—" ? ` · ${role.organizationName}` : ""}</span>)}
                            {!user.globalAdmin && user.roles.length === 0 && <span className="text-xs text-slate-400">No roles</span>}
                            <button type="button" onClick={() => openDialog("userRoles", user)} aria-label={`Add roles for ${label}`} title="Add organization roles" className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-slate-200 text-slate-500 hover:border-teal-500 hover:bg-teal-50 hover:text-teal-800"><Plus size={15} /></button>
                          </div>
                        </td>
                        <td className="px-5 py-4 text-slate-600">{user.lastSignInAt ? formatDate(user.lastSignInAt) : <span className="text-slate-400">Never</span>}</td>
                        <td className="px-5 py-4"><UserStatusBadge status={user.status} /></td>
                        <td className="px-4 py-3">
                          <div className="flex justify-center gap-1">
                            <button type="button" onClick={() => openDialog("view", user)} aria-label={`View ${label}`} title="View" className={`${iconButtonClass} hover:bg-sky-50 hover:text-sky-700`}><Eye size={17} /></button>
                            <button type="button" onClick={() => openDialog("edit", user)} aria-label={`Edit ${label}`} title="Edit" className={`${iconButtonClass} hover:bg-amber-50 hover:text-amber-700`}><Pencil size={17} /></button>
                            {user.status === "DISABLED"
                              ? <button type="button" onClick={() => confirmAccessChange(user)} aria-label={`Re-enable ${label}`} title="Re-enable sign-in" className={`${iconButtonClass} hover:bg-emerald-50 hover:text-emerald-700`}><UserCheck size={17} /></button>
                              : <button type="button" onClick={() => confirmAccessChange(user)} disabled={self} aria-label={`Disable ${label}`} title={self ? "You cannot disable your own account" : "Disable sign-in"} className={`${iconButtonClass} hover:bg-orange-50 hover:text-orange-700`}><Ban size={17} /></button>}
                            <button type="button" onClick={() => openDialog("delete", user)} disabled={self} aria-label={`Delete ${label}`} title={self ? "You cannot delete your own account" : "Delete"} className={`${iconButtonClass} hover:bg-red-50 hover:text-red-700`}><Trash2 size={17} /></button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <UsersPagination query={query} shown={users.length} />
        </div>
      )}

      {confirmRequest ? (
        <ConfirmDialog request={confirmRequest} pending={pending} feedback={feedback} onConfirm={runConfirmed} onClose={closeConfirm} />
      ) : (
        <>
          {selectedUser && dialog === "view" && (
            <Modal title="User details" onClose={closeDialog}>
              <dl className="grid gap-4 sm:grid-cols-2">
                <Detail label="Full name" value={selectedUser.fullName || "—"} />
                <Detail label="Email" value={selectedUser.email || "—"} />
                <Detail label="Account ID" value={selectedUser.id} />
                <Detail label="Status" value={selectedUser.status === "DISABLED" ? `Disabled${selectedUser.bannedUntil ? ` until ${formatDate(selectedUser.bannedUntil)}` : ""}` : selectedUser.status === "ACTIVE" ? "Active" : "Pending email confirmation"} />
                <Detail label="Email confirmed" value={formatDate(selectedUser.emailConfirmedAt)} />
                <Detail label="Created" value={formatDate(selectedUser.createdAt)} />
                <Detail label="Last sign-in" value={selectedUser.lastSignInAt ? formatDate(selectedUser.lastSignInAt) : "Never"} />
                <Detail label="Institution" value={selectedUser.organizationName || "—"} />
                <div className="sm:col-span-2">
                  <Detail label="Roles" value={[...(selectedUser.globalAdmin ? [`Global Admin (${selectedUser.globalAdmin.status.toLowerCase()})`] : []), ...selectedUser.roles.map((role) => `${role.role} · ${role.organizationName}`)].join(", ") || "No assigned roles"} />
                </div>
              </dl>
            </Modal>
          )}

          {selectedUser && dialog === "edit" && (
            <Modal title="Edit user" onClose={closeDialog}>
              <form onSubmit={handleUpdate} className="space-y-4">
                <label className="block text-sm font-medium text-slate-700">Full name<input name="fullName" defaultValue={selectedUser.fullName} required maxLength={150} autoComplete="off" className={inputClass} /></label>
                <label className="block text-sm font-medium text-slate-700">Email address<input name="email" type="email" defaultValue={selectedUser.email} required maxLength={254} autoComplete="off" className={inputClass} /></label>
                <p className="text-xs text-slate-500">Changing the email address requires the user to confirm the new address.</p>
                <ActionMessage feedback={feedback} />
                <FormButtons onCancel={closeDialog} pending={pending} submitLabel="Save changes" busyLabel="Saving…" />
              </form>
            </Modal>
          )}

          {selectedUser && dialog === "delete" && (
            <Modal title="Delete user" onClose={closeDialog} role="alertdialog">
              <form onSubmit={handleDelete} className="space-y-4">
                <p className="text-sm leading-6 text-slate-600">Permanently delete <strong className="text-slate-900">{selectedUser.fullName || selectedUser.email}</strong>? This cannot be undone.</p>
                <p className="rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600">To keep the account&apos;s history, <strong>disable</strong> it instead. Global Admins and primary administrators of open organizations must hand over their responsibilities before deletion.</p>
                <label className="block text-sm font-medium text-slate-700">Type <span className="font-bold text-red-700">DELETE</span> to confirm<input name="confirmation" required pattern="DELETE" autoComplete="off" className={inputClass} /></label>
                <ActionMessage feedback={feedback} />
                <FormButtons onCancel={closeDialog} pending={pending} submitLabel="Delete account" busyLabel="Deleting…" danger />
              </form>
            </Modal>
          )}

          {dialog === "create" && (
            <Modal title="Create new user" onClose={closeDialog}>
              <form onSubmit={handleCreateUser} className="space-y-4">
                <label className="block text-sm font-medium text-slate-700">Full name<input name="fullName" required maxLength={150} autoComplete="off" className={inputClass} /></label>
                <label className="block text-sm font-medium text-slate-700">Email address<input name="email" type="email" required maxLength={254} autoComplete="off" className={inputClass} /></label>
                <div>
                  <label htmlFor="new-user-password" className="block text-sm font-medium text-slate-700">Temporary password</label>
                  <div className="mt-1.5 flex gap-2">
                    <input id="new-user-password" name="password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} required minLength={PASSWORD_MIN_LENGTH} maxLength={72} autoComplete="new-password" aria-describedby="new-user-password-rule" className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" />
                    <button type="button" onClick={() => setShowPassword((value) => !value)} aria-pressed={showPassword} className="cursor-pointer rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">{showPassword ? "Hide" : "Show"}</button>
                    <button type="button" onClick={() => { setPassword(generatePassword()); setShowPassword(true); }} className="cursor-pointer rounded-lg border border-teal-300 px-3 text-sm font-semibold text-teal-800 hover:bg-teal-50">Generate</button>
                  </div>
                  <p id="new-user-password-rule" className="mt-1 text-xs text-slate-500">{PASSWORD_RULE}</p>
                </div>
                <p className="text-xs text-slate-500">The account is created as confirmed. Share the temporary password through a secure channel and ask the user to change it.</p>
                <ActionMessage feedback={feedback} />
                <FormButtons onCancel={closeDialog} pending={pending} submitLabel="Create user" busyLabel="Creating…" />
              </form>
            </Modal>
          )}

          {selectedUser && dialog === "userRoles" && (
            <Modal title={`Manage roles · ${selectedUser.fullName || selectedUser.email}`} onClose={closeDialog}>
              <form onSubmit={handleAssignRoles} className="space-y-4">
                <label className="block text-sm font-medium text-slate-700">Organization
                  <select value={roleOrganizationId} onChange={(event) => setRoleOrganizationId(event.target.value)} required className={inputClass}>
                    <option value="" disabled>Select an active organization</option>
                    {activeOrganizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
                  </select>
                </label>
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Roles currently assigned here</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {selectedUser.roles.some((role) => role.organizationId === roleOrganizationId)
                      ? selectedUser.roles.filter((role) => role.organizationId === roleOrganizationId).map((role) => <span key={role.id} className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-800">{role.role}</span>)
                      : <span className="text-sm text-slate-500">None</span>}
                  </div>
                </div>
                <label className="block text-sm font-medium text-slate-700">Add one or more roles
                  <textarea name="roles" required rows={3} placeholder="ORG_ADMIN, ORG_EDITOR" className={inputClass} />
                  <span className="mt-1 block text-xs font-normal text-slate-500">Separate role names with commas. Use capital letters, numbers, and underscores. ORG_ADMIN makes the user the organization&apos;s primary administrator.</span>
                </label>
                <p className="text-xs text-slate-500">Assigning a role creates an active organization membership if the user does not already have one.</p>
                <ActionMessage feedback={feedback} />
                <FormButtons onCancel={closeDialog} pending={pending} submitLabel="Add roles" busyLabel="Assigning…" />
              </form>
            </Modal>
          )}

          {dialog === "invitations" && <InvitationsDialog {...dialogProps} invitations={invitations} />}
          {dialog === "roles" && <RolesDialog {...dialogProps} roles={roles} />}
          {dialog === "globalAdmins" && <GlobalAdminsDialog {...dialogProps} globalAdmins={globalAdmins} candidates={users} currentUserId={currentUserId} />}
          {dialog === "members" && <MembersDialog {...dialogProps} memberships={memberships} />}
        </>
      )}
    </section>
  );
}
