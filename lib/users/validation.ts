const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const ROLE_PATTERN = /^[A-Z][A-Z0-9_]{1,49}$/;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_RULE = `At least ${PASSWORD_MIN_LENGTH} characters, with upper- and lower-case letters and a number.`;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function normalizeEmail(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email && email.length <= 254 && EMAIL_PATTERN.test(email) ? email : null;
}

export function normalizeFullName(value: unknown) {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return name && name.length <= 150 ? name : null;
}

/** Returns an error message, or null when the password is acceptable. */
export function passwordProblem(password: string, context: { email?: string; fullName?: string } = {}) {
  // bcrypt (used by Supabase Auth) only reads the first 72 bytes.
  if (password.length < PASSWORD_MIN_LENGTH || new TextEncoder().encode(password).length > 72) {
    return `Password must be ${PASSWORD_MIN_LENGTH}–72 characters long.`;
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return "Password must include upper- and lower-case letters and a number.";
  }
  const lowered = password.toLowerCase();
  const localPart = context.email?.split("@")[0]?.toLowerCase();
  if (localPart && localPart.length >= 4 && lowered.includes(localPart)) {
    return "Password must not contain the email address.";
  }
  const nameParts = (context.fullName ?? "").toLowerCase().split(/\s+/).filter((part) => part.length >= 4);
  if (nameParts.some((part) => lowered.includes(part))) {
    return "Password must not contain the user's name.";
  }
  return null;
}

export function parseRoleNames(input: unknown) {
  const roles = [...new Set((Array.isArray(input) ? input : [])
    .map((role) => (typeof role === "string" ? role.trim().toUpperCase() : ""))
    .filter(Boolean))];
  return roles.length && roles.length <= 20 && roles.every((role) => ROLE_PATTERN.test(role)) ? roles : null;
}

const ERROR_MESSAGES: Record<string, string> = {
  ROLE_INVALID: "Enter one or more role names using letters, numbers, and underscores.",
  ROLE_NOT_FOUND: "That role assignment is no longer active.",
  ROLE_NOT_ORGANIZATION: "Only organization-scoped roles can be revoked here.",
  USER_NOT_FOUND: "The user could not be found.",
  USER_INVALID_FILTER: "Unknown account status filter.",
  ORG_NOT_FOUND: "Organization not found.",
  ORG_NOT_ACTIVE: "This action requires an active organization.",
  PRIMARY_ADMIN_EXISTS: "This organization already has an active primary administrator.",
  MEMBER_INACTIVE: "This user's organization membership is not active. Reactivate it first.",
  MEMBER_NOT_FOUND: "Organization membership not found.",
  MEMBER_INVALID_STATUS: "Unknown membership status.",
  GLOBAL_ADMIN_INVALID_STATUS: "Unknown Global Admin status.",
  GLOBAL_ADMIN_SELF: "You cannot suspend or remove your own Global Admin access.",
  GLOBAL_ADMIN_LAST: "This is the last active Global Admin. Activate another one first.",
};

/**
 * Turns a Supabase/RPC error into a message safe to show in the UI. Known
 * codes raised by the user-management RPCs map to fixed text; anything else
 * becomes the fallback so database internals never reach the browser.
 */
export function userErrorMessage(error: { message?: string; code?: string } | null | undefined, fallback: string) {
  if (!error) return fallback;
  if (error.code === "42501") return "Access denied. Superuser permission is required.";
  if (error.code === "PGRST202") return "The database is missing the user-management functions. Apply the latest migration.";
  if (error.code === "23505") return "That record already exists.";
  const code = Object.keys(ERROR_MESSAGES).find((key) => error.message?.includes(key));
  return code ? ERROR_MESSAGES[code] : fallback;
}

/** Messages from Supabase Auth that are safe and useful to show as-is. */
export function authErrorMessage(error: { message?: string; code?: string } | null | undefined, fallback: string) {
  switch (error?.code) {
    case "email_exists":
    case "user_already_exists":
      return "An account with this email address already exists.";
    case "weak_password":
      return "Supabase rejected this password as too weak. Choose a stronger one.";
    case "user_not_found":
      return "The user could not be found.";
    case "email_address_invalid":
      return "Enter a valid email address.";
    default:
      return fallback;
  }
}
