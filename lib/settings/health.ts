import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { invitationRedirectUrl } from "@/lib/email/invitation";

export type CheckStatus = "ok" | "warning" | "error" | "info";

export type HealthCheck = {
  id: string;
  label: string;
  status: CheckStatus;
  /** Short value shown in the badge. Never a secret. */
  value: string;
  detail?: string;
  /** Environment variable or migration to act on. */
  hint?: string;
};

const TIMEOUT_MS = 5000;

function check(id: string, label: string, status: CheckStatus, value: string, detail?: string, hint?: string): HealthCheck {
  return { id, label, status, value, detail, hint };
}

function host(value: string | undefined) {
  if (!value) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

// Database & migrations ------------------------------------------------------

/** Each migration is detected by a function it creates (as listed in the Data API schema). */
const MIGRATIONS: { file: string; title: string; detect: (rpcs: Map<string, string[]>) => boolean }[] = [
  { file: "20261207000300_organization_member_directory", title: "Organization member directory", detect: (rpcs) => rpcs.has("get_organization_member_directory") },
  { file: "20261212000300_close_organization", title: "Close organization", detect: (rpcs) => rpcs.has("close_organization") },
  { file: "20261212000500_administrative_coordinates", title: "Administrative coordinates", detect: (rpcs) => rpcs.has("apply_country_coordinate_centroids") },
  { file: "20261212000600_global_admin_data_model", title: "Data model & SQL editor", detect: (rpcs) => rpcs.has("global_admin_get_data_model") },
  { file: "20261213000100_harden_global_admin_audit", title: "Audit log hardening", detect: (rpcs) => rpcs.has("global_admin_audit_redact") },
  { file: "20261213000200_institution_management_rpcs", title: "Institution management", detect: (rpcs) => rpcs.has("create_organization_with_geography") },
  { file: "20261213000300_country_management_rpcs", title: "Country management", detect: (rpcs) => rpcs.has("refresh_country_administrative_data") },
  { file: "20261213000400_ocha_country_import", title: "OCHA boundary import", detect: (rpcs) => rpcs.has("import_country_boundaries") },
  { file: "20261213000500_user_management_rpcs", title: "User management", detect: (rpcs) => rpcs.has("list_platform_users") },
  { file: "20261213000600_analytics_and_data_model", title: "Analytics & read-only SQL", detect: (rpcs) => rpcs.get("global_admin_execute_sql")?.includes("p_read_only") ?? false },
];

/** Reads the Data API's OpenAPI document: function name → parameter names. */
async function listRpcFunctions() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  try {
    const response = await fetch(`${url}/rest/v1/`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/openapi+json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const document = (await response.json()) as { paths?: Record<string, { post?: { parameters?: { schema?: { properties?: Record<string, unknown> } }[] } }> };
    const functions = new Map<string, string[]>();
    for (const [path, operations] of Object.entries(document.paths ?? {})) {
      if (!path.startsWith("/rpc/")) continue;
      functions.set(path.slice(5), Object.keys(operations.post?.parameters?.[0]?.schema?.properties ?? {}));
    }
    return functions;
  } catch {
    return null;
  }
}

export type MigrationStatus = { file: string; title: string; applied: boolean | null };

export async function getMigrationStatus(): Promise<MigrationStatus[]> {
  const rpcs = await listRpcFunctions();
  return MIGRATIONS.map((migration) => ({ file: migration.file, title: migration.title, applied: rpcs ? migration.detect(rpcs) : null }));
}

export async function getDatabaseChecks(): Promise<HealthCheck[]> {
  const url = host(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const checks: HealthCheck[] = [];

  checks.push(url
    ? check("supabase-url", "Supabase project", url.protocol === "https:" ? "ok" : "warning", url.host, url.protocol === "https:" ? undefined : "The project URL is not HTTPS.", "NEXT_PUBLIC_SUPABASE_URL")
    : check("supabase-url", "Supabase project", "error", "Not configured", "The dashboard cannot reach the database.", "NEXT_PUBLIC_SUPABASE_URL"));

  checks.push(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ? check("anon-key", "Public (anon) key", "ok", "Configured", undefined, "NEXT_PUBLIC_SUPABASE_ANON_KEY")
    : check("anon-key", "Public (anon) key", "error", "Not configured", "Sign-in will not work.", "NEXT_PUBLIC_SUPABASE_ANON_KEY"));

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    checks.push(check("service-role", "Service role key", "error", "Not configured", "User management, invitations and auditing need it.", "SUPABASE_SERVICE_ROLE_KEY"));
  } else {
    // listUsers only succeeds with a genuine service-role key: this validates the key, not just its presence.
    try {
      const { error } = await createAdminClient().auth.admin.listUsers({ page: 1, perPage: 1 });
      checks.push(error
        ? check("service-role", "Service role key", "error", "Rejected", "Supabase refused the key. It may be revoked, or be the anon key by mistake.", "SUPABASE_SERVICE_ROLE_KEY")
        : check("service-role", "Service role key", "ok", "Valid", "Verified against the Auth admin API; the value is never shown.", "SUPABASE_SERVICE_ROLE_KEY"));
    } catch {
      checks.push(check("service-role", "Service role key", "error", "Unreachable", "The Supabase project did not respond.", "SUPABASE_SERVICE_ROLE_KEY"));
    }
  }
  return checks;
}

// Email -----------------------------------------------------------------------

function senderAddress(from: string) {
  const match = from.match(/<([^<>\s]+@[^<>\s]+)>\s*$/) ?? from.match(/^\s*([^<>\s]+@[^<>\s]+)\s*$/);
  return match?.[1]?.toLowerCase() ?? null;
}

export async function getEmailChecks(): Promise<HealthCheck[]> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  const checks: HealthCheck[] = [];
  const sender = from ? senderAddress(from) : null;
  const senderDomain = sender?.split("@")[1] ?? null;

  if (!from) checks.push(check("resend-from", "Sender address", "error", "Not configured", "Invitations and deletion codes cannot be sent.", "RESEND_FROM_EMAIL"));
  else if (!sender) checks.push(check("resend-from", "Sender address", "error", "Invalid format", "Use name@domain or \"Name <name@domain>\".", "RESEND_FROM_EMAIL"));
  else checks.push(check("resend-from", "Sender address", "ok", sender, undefined, "RESEND_FROM_EMAIL"));

  if (!apiKey) {
    checks.push(check("resend-key", "Resend API key", "error", "Not configured", "Invitations and deletion codes cannot be sent.", "RESEND_API_KEY"));
    return checks;
  }

  try {
    const response = await fetch("https://api.resend.com/domains", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    const body = (await response.json().catch(() => null)) as { name?: string; data?: { name: string; status: string }[] } | null;
    if (response.ok) {
      checks.push(check("resend-key", "Resend API key", "ok", "Valid", "Verified with Resend.", "RESEND_API_KEY"));
      if (senderDomain) {
        const domain = body?.data?.find((entry) => entry.name.toLowerCase() === senderDomain);
        checks.push(!domain
          ? check("resend-domain", "Sender domain", "error", "Not added", `${senderDomain} is not a domain of this Resend account, so emails will be rejected.`, "Resend → Domains")
          : domain.status === "verified"
            ? check("resend-domain", "Sender domain", "ok", "Verified", senderDomain)
            : check("resend-domain", "Sender domain", "warning", domain.status, `${senderDomain} is not verified yet; emails may be rejected.`, "Resend → Domains"));
      }
    } else if (response.status === 401 && body?.name === "restricted_api_key") {
      checks.push(check("resend-key", "Resend API key", "ok", "Valid (sending only)", "A restricted key can send but cannot list domains, so the sender domain is not checked.", "RESEND_API_KEY"));
    } else {
      checks.push(check("resend-key", "Resend API key", "error", "Rejected", "Resend refused the key. Create a new one in Resend.", "RESEND_API_KEY"));
    }
  } catch {
    checks.push(check("resend-key", "Resend API key", "warning", "Unreachable", "Resend did not answer within 5 seconds.", "RESEND_API_KEY"));
  }
  return checks;
}

// Maps & URLs -------------------------------------------------------------------

export async function getIntegrationChecks(): Promise<HealthCheck[]> {
  const checks: HealthCheck[] = [];
  const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;

  if (!token) {
    checks.push(check("mapbox", "Mapbox token", "warning", "Not configured", "Institution and country maps are disabled.", "NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN"));
  } else if (token.startsWith("sk.")) {
    checks.push(check("mapbox", "Mapbox token", "error", "Secret token exposed", "NEXT_PUBLIC_ variables are sent to every browser. Replace it with a public (pk.) token restricted to your domains, and rotate this secret token.", "NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN"));
  } else {
    try {
      const response = await fetch(`https://api.mapbox.com/tokens/v2?access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
      const body = (await response.json().catch(() => null)) as { code?: string } | null;
      checks.push(body?.code === "TokenValid"
        ? check("mapbox", "Mapbox token", "ok", "Valid", "Public token verified with Mapbox. Restrict it to your domains in the Mapbox account.", "NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN")
        : check("mapbox", "Mapbox token", "error", "Rejected", `Mapbox answered ${body?.code ?? response.status}.`, "NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN"));
    } catch {
      checks.push(check("mapbox", "Mapbox token", "warning", "Unreachable", "Mapbox did not answer within 5 seconds.", "NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN"));
    }
  }

  const site = host(process.env.NEXT_PUBLIC_SITE_URL);
  checks.push(!process.env.NEXT_PUBLIC_SITE_URL
    ? check("site-url", "Public application URL", "info", "Not configured", "Optional.", "NEXT_PUBLIC_SITE_URL")
    : !site
      ? check("site-url", "Public application URL", "error", "Invalid URL", undefined, "NEXT_PUBLIC_SITE_URL")
      : check("site-url", "Public application URL", site.protocol === "https:" || site.hostname === "localhost" ? "ok" : "warning", site.host, site.protocol === "https:" ? undefined : "Not HTTPS.", "NEXT_PUBLIC_SITE_URL"));

  const coreRaw = process.env.CORE_PLATFORM_URL?.trim();
  const coreUrl = invitationRedirectUrl("00000000-0000-0000-0000-000000000000", "00000000-0000-0000-0000-000000000000");
  checks.push(!coreUrl
    ? check("core-url", "Core Platform URL", "error", "Invalid", "Must be an HTTPS URL (HTTP only on localhost). Invitations cannot be sent.", "CORE_PLATFORM_URL")
    : check("core-url", "Core Platform URL", coreRaw ? "ok" : "info", coreUrl.host, coreRaw ? "Invitation links point here." : "Not set: using the default core-platform.tengeneza.app.", "CORE_PLATFORM_URL"));

  return checks;
}

// Security --------------------------------------------------------------------

/** Server-only secret names that must never carry the NEXT_PUBLIC_ prefix. */
const SECRET_NAME = /(SECRET|SERVICE_ROLE|PASSWORD|PRIVATE|RESEND_API)/i;

export async function getSecurityChecks(user: User, supabase: SupabaseClient): Promise<HealthCheck[]> {
  const checks: HealthCheck[] = [];
  const admin = createAdminClient();

  const leaked = Object.keys(process.env).filter((name) => name.startsWith("NEXT_PUBLIC_") && SECRET_NAME.test(name));
  checks.push(leaked.length
    ? check("public-secrets", "Secrets in public variables", "error", `${leaked.length} found`, `${leaked.join(", ")} would be bundled into the browser code. Remove the NEXT_PUBLIC_ prefix and rotate the values.`)
    : check("public-secrets", "Secrets in public variables", "ok", "None", "No secret-looking variable uses the NEXT_PUBLIC_ prefix."));

  const deleteSecret = process.env.ORGANIZATION_DELETE_CODE_SECRET ?? "";
  checks.push(!deleteSecret
    ? check("delete-secret", "Deletion code secret", "error", "Not configured", "Institutions cannot be deleted.", "ORGANIZATION_DELETE_CODE_SECRET")
    : deleteSecret.length < 32
      ? check("delete-secret", "Deletion code secret", "warning", `${deleteSecret.length} characters`, "Use at least 32 random characters (e.g. openssl rand -hex 32).", "ORGANIZATION_DELETE_CODE_SECRET")
      : check("delete-secret", "Deletion code secret", "ok", "Strong", "At least 32 characters; the value is never shown.", "ORGANIZATION_DELETE_CODE_SECRET"));

  const [{ count: adminCount, error: adminError }, factors, { data: lastAudit, error: auditError }] = await Promise.all([
    admin.from("global_admins").select("user_id", { count: "exact", head: true }).eq("status", "ACTIVE"),
    supabase.auth.mfa.listFactors().catch(() => null),
    admin.from("global_admin_audit_logs").select("occurred_at").order("occurred_at", { ascending: false }).limit(1).maybeSingle(),
  ]);

  checks.push(adminError
    ? check("global-admins", "Active Global Admins", "warning", "Unknown", "Could not count Global Admins.")
    : (adminCount ?? 0) >= 2
      ? check("global-admins", "Active Global Admins", "ok", String(adminCount), "More than one admin: losing one account does not lock the platform.")
      : check("global-admins", "Active Global Admins", "warning", String(adminCount ?? 0), "Add a second active Global Admin so the platform is never locked out.", "User Management → Global Admin"));

  const verified = factors?.data?.all?.filter((factor) => factor.status === "verified").length ?? 0;
  checks.push(verified
    ? check("mfa", "Your multi-factor authentication", "ok", `${verified} factor${verified === 1 ? "" : "s"}`)
    : check("mfa", "Your multi-factor authentication", "warning", "Not enrolled", `${user.email ?? "This account"} signs in with a password only. Global Admin accounts should use MFA (enable it in Supabase Auth and enrol a TOTP factor).`));

  checks.push(auditError
    ? check("audit", "Audit log", "error", "Unavailable", "The audit table cannot be read. Sensitive actions that require auditing (SQL editor) will refuse to run.")
    : check("audit", "Audit log", "ok", "Recording", lastAudit?.occurred_at ? `Last event ${new Date(lastAudit.occurred_at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC.` : "No events recorded yet."));

  return checks;
}

export function runtimeInfo() {
  return {
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "unknown",
    node: process.version,
    region: process.env.VERCEL_REGION ?? null,
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
  };
}
