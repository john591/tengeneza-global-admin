export type AccountStatus = "ACTIVE" | "PENDING" | "DISABLED";
export const ACCOUNT_STATUSES: AccountStatus[] = ["ACTIVE", "PENDING", "DISABLED"];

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
  bannedUntil: string | null;
  status: AccountStatus;
  organizationName: string | null;
  roles: RoleAssignment[];
  globalAdmin: GlobalAdminRecord | null;
};

export type UserDirectoryQuery = {
  search: string;
  status: AccountStatus | null;
  page: number;
  pageSize: number;
  total: number;
  /** False until the user-management migration is applied: search is then unavailable. */
  searchable: boolean;
};

export function accountStatus(input: { bannedUntil: string | null; emailConfirmedAt: string | null }, now = Date.now()): AccountStatus {
  if (input.bannedUntil && new Date(input.bannedUntil).getTime() > now) return "DISABLED";
  return input.emailConfirmedAt ? "ACTIVE" : "PENDING";
}
