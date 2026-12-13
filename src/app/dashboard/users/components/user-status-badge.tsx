import type { AccountStatus } from "../types";

const STYLES: Record<AccountStatus, { label: string; className: string; hint: string }> = {
  ACTIVE: { label: "Active", className: "bg-emerald-100 text-emerald-800", hint: "Email confirmed; the user can sign in." },
  PENDING: { label: "Pending confirmation", className: "bg-amber-100 text-amber-800", hint: "The user has not confirmed their email address yet." },
  DISABLED: { label: "Disabled", className: "bg-red-100 text-red-800", hint: "Sign-in is blocked for this account." },
};

export default function UserStatusBadge({ status }: { status: AccountStatus }) {
  const style = STYLES[status];
  return (
    <span title={style.hint} className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${style.className}`}>
      {style.label}
    </span>
  );
}
