"use client";

import { Plus, Send, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import {
  deleteOrganizationInvitation,
  resendOrganizationInvitation,
  revokeOrganizationRole,
  setGlobalAdminStatus,
  updateOrganizationMemberStatus,
} from "../actions";
import type { GlobalAdminRecord, InvitationRecord, MembershipRecord, PlatformUser, RoleAssignment } from "../types";
import { ActionMessage, EmptyState, formatDate, Modal, StatusPill, type ActionResult, type ConfirmRequest, type Feedback } from "./user-management-ui";

type DialogProps = {
  pending: boolean;
  feedback: Feedback;
  onClose: () => void;
  run: (action: () => Promise<ActionResult>) => void;
  confirm: (request: ConfirmRequest) => void;
  limit: number;
};

const buttonClass = "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50";
const tones = {
  neutral: `${buttonClass} border-slate-300 text-slate-700 hover:bg-slate-50`,
  good: `${buttonClass} border-emerald-200 text-emerald-800 hover:bg-emerald-50`,
  warn: `${buttonClass} border-amber-200 text-amber-800 hover:bg-amber-50`,
  danger: `${buttonClass} border-red-200 text-red-700 hover:bg-red-50`,
  primary: `${buttonClass} border-teal-200 text-teal-800 hover:bg-teal-50`,
};

function Filter({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={label} aria-label={label}
      className="mb-4 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100" />
  );
}

function useFiltered<T>(items: T[], text: (item: T) => string) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? items.filter((item) => text(item).toLowerCase().includes(needle)) : items;
  }, [items, query, text]);
  return { query, setQuery, filtered };
}

function LimitNote({ count, limit }: { count: number; limit: number }) {
  return count >= limit ? <p className="mt-3 text-xs text-slate-500">Showing the {limit} most recent records.</p> : null;
}

const invitationText = (invitation: InvitationRecord) => `${invitation.email} ${invitation.organizationName} ${invitation.role} ${invitation.status}`;

export function InvitationsDialog({ invitations, pending, feedback, onClose, run, confirm, limit }: DialogProps & { invitations: InvitationRecord[] }) {
  const { query, setQuery, filtered } = useFiltered(invitations, invitationText);
  return (
    <Modal title="Organization invitations" onClose={onClose} wide>
      <ActionMessage feedback={feedback} />
      {invitations.length === 0 ? <EmptyState>No organization invitations found.</EmptyState> : (
        <>
          <div className="mt-3"><Filter value={query} onChange={setQuery} label="Filter by email, organization, role or status" /></div>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Email</th><th className="px-4 py-3">Organization</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Updated</th><th className="px-4 py-3">Actions</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((invitation) => (
                  <tr key={invitation.id}>
                    <td className="px-4 py-3">{invitation.email}</td>
                    <td className="px-4 py-3">{invitation.organizationName}</td>
                    <td className="px-4 py-3">{invitation.role}</td>
                    <td className="px-4 py-3"><StatusPill status={invitation.status} /></td>
                    <td className="px-4 py-3">{formatDate(invitation.updatedAt)}</td>
                    <td className="px-4 py-3">
                      {invitation.status === "ACCEPTED" ? <span className="text-xs text-slate-500">—</span> : (
                        <div className="flex items-center gap-2">
                          <button type="button" disabled={pending} onClick={() => run(() => resendOrganizationInvitation(invitation.id))} className={tones.primary}><Send size={13} /> Resend</button>
                          <button type="button" disabled={pending} onClick={() => confirm({
                            title: "Delete invitation",
                            body: <>Delete the invitation for <strong className="text-slate-900">{invitation.email}</strong> to {invitation.organizationName}? The link already sent will stop working.</>,
                            confirmLabel: "Delete invitation",
                            danger: true,
                            run: () => deleteOrganizationInvitation(invitation.id),
                          })} className={tones.danger}><Trash2 size={13} /> Delete</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <LimitNote count={invitations.length} limit={limit} />
        </>
      )}
    </Modal>
  );
}

const roleText = (role: RoleAssignment) => `${role.userName} ${role.userEmail} ${role.role} ${role.organizationName}`;

export function RolesDialog({ roles, pending, feedback, onClose, confirm, limit }: DialogProps & { roles: RoleAssignment[] }) {
  const [showRevoked, setShowRevoked] = useState(false);
  const visible = useMemo(() => (showRevoked ? roles : roles.filter((role) => !role.revokedAt)), [roles, showRevoked]);
  const { query, setQuery, filtered } = useFiltered(visible, roleText);
  return (
    <Modal title="Role assignments" onClose={onClose} wide>
      <ActionMessage feedback={feedback} />
      {roles.length === 0 ? <EmptyState>No role assignments found.</EmptyState> : (
        <>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="flex-1"><Filter value={query} onChange={setQuery} label="Filter by user, role or organization" /></div>
            <label className="flex items-center gap-2 pt-2 text-sm text-slate-600"><input type="checkbox" checked={showRevoked} onChange={(event) => setShowRevoked(event.target.checked)} /> Show revoked</label>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">User</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Organization</th><th className="px-4 py-3">Assigned</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Action</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((role) => (
                  <tr key={role.id}>
                    <td className="px-4 py-3">{role.userName}<span className="block text-xs text-slate-500">{role.userEmail}</span></td>
                    <td className="px-4 py-3 font-medium">{role.role}<span className="block text-xs font-normal text-slate-500">{role.scope}</span></td>
                    <td className="px-4 py-3">{role.organizationName}</td>
                    <td className="px-4 py-3">{formatDate(role.createdAt)}</td>
                    <td className="px-4 py-3"><StatusPill status={role.revokedAt ? "REVOKED" : "ACTIVE"} /></td>
                    <td className="px-4 py-3">{role.revokedAt || role.scope !== "ORGANIZATION" ? "—" : (
                      <button type="button" disabled={pending} onClick={() => confirm({
                        title: "Revoke role",
                        body: <>Revoke <strong className="text-slate-900">{role.role}</strong> from {role.userName} in {role.organizationName}?{role.role.toUpperCase() === "ORG_ADMIN" ? " They will no longer be the primary administrator." : ""}</>,
                        confirmLabel: "Revoke role",
                        danger: true,
                        run: () => revokeOrganizationRole(role.id),
                      })} className={tones.danger}>Revoke</button>
                    )}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <LimitNote count={roles.length} limit={limit} />
        </>
      )}
    </Modal>
  );
}

export function GlobalAdminsDialog({ globalAdmins, candidates, currentUserId, pending, feedback, onClose, run, confirm }: DialogProps & {
  globalAdmins: GlobalAdminRecord[];
  candidates: PlatformUser[];
  currentUserId: string;
}) {
  const [candidateId, setCandidateId] = useState("");
  const activeCount = globalAdmins.filter((record) => record.status === "ACTIVE").length;
  const available = candidates.filter((user) => !user.globalAdmin && user.status === "ACTIVE");

  return (
    <Modal title="Global Admin access" onClose={onClose} wide>
      <p className="mb-4 text-sm text-slate-500">Global Admins have full control of the platform. At least one must stay active, and you cannot change your own access.</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        const user = available.find((candidate) => candidate.id === candidateId);
        if (!user) return;
        confirm({
          title: "Grant Global Admin access",
          body: <>Give <strong className="text-slate-900">{user.fullName || user.email}</strong> full control of the platform, including user, institution and database management?</>,
          confirmLabel: "Grant access",
          run: () => setGlobalAdminStatus(user.id, "ACTIVE"),
        });
      }} className="mb-5 flex flex-col gap-3 sm:flex-row">
        <label className="sr-only" htmlFor="global-admin-candidate">User to add</label>
        <select id="global-admin-candidate" value={candidateId} onChange={(event) => setCandidateId(event.target.value)} required className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">
          <option value="" disabled>{available.length ? "Select a user to add" : "No eligible users on this page"}</option>
          {available.map((user) => <option key={user.id} value={user.id}>{user.fullName || user.email} · {user.email}</option>)}
        </select>
        <button type="submit" disabled={pending || !candidateId} className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"><Plus size={16} /> Add Global Admin</button>
      </form>
      <p className="-mt-3 mb-4 text-xs text-slate-500">Only active accounts on the current page are listed. Use the search to find someone else first.</p>
      <ActionMessage feedback={feedback} />
      {globalAdmins.length === 0 ? <EmptyState>No Global Admin accounts found.</EmptyState> : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[650px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">User</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Since</th><th className="px-4 py-3">Actions</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {globalAdmins.map((record) => {
                const self = record.userId === currentUserId;
                const lastActive = record.status === "ACTIVE" && activeCount <= 1;
                const locked = pending || self || lastActive;
                const reason = self ? "You cannot change your own access" : lastActive ? "The last active Global Admin cannot be suspended or removed" : undefined;
                return (
                  <tr key={record.userId}>
                    <td className="px-4 py-3">{record.userName}{self && <span className="ml-2 text-xs text-teal-700">(you)</span>}<span className="block text-xs text-slate-500">{record.email}</span></td>
                    <td className="px-4 py-3"><StatusPill status={record.status} /></td>
                    <td className="px-4 py-3">{formatDate(record.createdAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        {record.status !== "ACTIVE" && <button type="button" disabled={pending || self} onClick={() => run(() => setGlobalAdminStatus(record.userId, "ACTIVE"))} className={tones.good}>Activate</button>}
                        {record.status === "ACTIVE" && <button type="button" disabled={locked} title={reason} onClick={() => confirm({
                          title: "Suspend Global Admin",
                          body: <>Suspend Global Admin access for <strong className="text-slate-900">{record.userName}</strong>? They keep their account but lose platform administration until reactivated.</>,
                          confirmLabel: "Suspend",
                          danger: true,
                          run: () => setGlobalAdminStatus(record.userId, "SUSPENDED"),
                        })} className={tones.warn}>Suspend</button>}
                        <button type="button" disabled={locked} title={reason} onClick={() => confirm({
                          title: "Remove Global Admin",
                          body: <>Remove Global Admin access for <strong className="text-slate-900">{record.userName}</strong>? Their account is kept.</>,
                          confirmLabel: "Remove access",
                          danger: true,
                          run: () => setGlobalAdminStatus(record.userId, "REMOVED"),
                        })} className={tones.danger}>Remove</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

const memberText = (membership: MembershipRecord) => `${membership.userName} ${membership.email} ${membership.organizationName} ${membership.status}`;

export function MembersDialog({ memberships, pending, feedback, onClose, run, confirm, limit }: DialogProps & { memberships: MembershipRecord[] }) {
  const { query, setQuery, filtered } = useFiltered(memberships, memberText);
  return (
    <Modal title="Organization members" onClose={onClose} wide>
      <p className="mb-4 text-sm text-slate-500">Suspending or removing a member also revokes their roles for that organization. Reactivating a member does not restore those roles.</p>
      <ActionMessage feedback={feedback} />
      {memberships.length === 0 ? <EmptyState>No organization memberships found.</EmptyState> : (
        <>
          <div className="mt-3"><Filter value={query} onChange={setQuery} label="Filter by member, organization or status" /></div>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Member</th><th className="px-4 py-3">Organization</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Primary admin</th><th className="px-4 py-3">Joined</th><th className="px-4 py-3">Actions</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((membership) => (
                  <tr key={membership.id}>
                    <td className="px-4 py-3">{membership.userName}<span className="block text-xs text-slate-500">{membership.email}</span></td>
                    <td className="px-4 py-3">{membership.organizationName}</td>
                    <td className="px-4 py-3"><StatusPill status={membership.status} /></td>
                    <td className="px-4 py-3">{membership.isPrimaryAdmin ? "Yes" : "No"}</td>
                    <td className="px-4 py-3">{formatDate(membership.joinedAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        {membership.status !== "ACTIVE" && <button type="button" disabled={pending} onClick={() => run(() => updateOrganizationMemberStatus(membership.id, "ACTIVE"))} className={tones.good}>Activate</button>}
                        {membership.status === "ACTIVE" && <button type="button" disabled={pending} onClick={() => confirm({
                          title: "Suspend member",
                          body: <>Suspend <strong className="text-slate-900">{membership.userName}</strong> in {membership.organizationName}? Their roles there are revoked{membership.isPrimaryAdmin ? " and the organization loses its primary administrator" : ""}.</>,
                          confirmLabel: "Suspend member",
                          danger: true,
                          run: () => updateOrganizationMemberStatus(membership.id, "SUSPENDED"),
                        })} className={tones.warn}>Suspend</button>}
                        {membership.status !== "REMOVED" && <button type="button" disabled={pending} onClick={() => confirm({
                          title: "Remove member",
                          body: <>Remove <strong className="text-slate-900">{membership.userName}</strong> from {membership.organizationName}? Their organization roles are revoked{membership.isPrimaryAdmin ? " and the organization loses its primary administrator" : ""}.</>,
                          confirmLabel: "Remove member",
                          danger: true,
                          run: () => updateOrganizationMemberStatus(membership.id, "REMOVED"),
                        })} className={tones.danger}>Remove</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <LimitNote count={memberships.length} limit={limit} />
        </>
      )}
    </Modal>
  );
}

