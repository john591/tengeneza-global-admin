"use server";

import { revalidatePath } from "next/cache";
import { requireSuperuser } from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import { sendEmail } from "@/lib/email/resend";
import { createAdminClient } from "@/lib/supabase/admin";

export type SendResult = { ok: true; emailed: number; warning?: string } | { ok: false; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function coreBase() {
  return (process.env.CORE_PLATFORM_URL?.trim() || "https://core-platform.tengeneza.app").replace(/\/$/, "");
}

/** https://<slug>.core-platform.tengeneza.app/rapports (localhost keeps the slug as subdomain too). */
function reportsUrl(slug: string) {
  const url = new URL(coreBase());
  url.hostname = `${slug}.${url.hostname}`;
  url.pathname = "/rapports";
  return url.toString();
}

function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(y, m - 1, 1));
}

/**
 * Asks core-platform to produce the monthly report (PDF + Excel) of one institution,
 * then emails its active administrators a link to their Reports page.
 */
export async function sendMonthlyReport(organizationId: string, month: string): Promise<SendResult> {
  const auth = await requireSuperuser();
  if (!auth.ok) return { ok: false, message: auth.reason === "unauthenticated" ? "Your session has expired." : "Superuser permission is required." };
  if (!UUID.test(organizationId) || !MONTH.test(month)) return { ok: false, message: "Invalid institution or month." };
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret || secret.length < 32) return { ok: false, message: "INTERNAL_API_SECRET is missing (at least 32 characters, same value in core-platform)." };

  let produced: { id: string; title: string };
  try {
    const response = await fetch(`${coreBase()}/api/internal/monthly-report`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({ organizationId, month, createdBy: auth.user.id }),
      signal: AbortSignal.timeout(120_000),
      cache: "no-store",
    });
    const json = (await response.json().catch(() => ({}))) as { id?: string; title?: string; error?: string };
    if (!response.ok || !json.id) return { ok: false, message: json.error ?? `Core platform answered ${response.status}.` };
    produced = { id: json.id, title: json.title ?? "Rapport mensuel" };
  } catch {
    return { ok: false, message: "Core platform did not answer. Check CORE_PLATFORM_URL." };
  }

  const admin = createAdminClient(auth.user.id);
  const { data: org } = await admin.from("organizations").select("name, slug").eq("id", organizationId).single();

  // Active administrators of the institution.
  const [{ data: roles }, { data: members }] = await Promise.all([
    admin.from("user_roles").select("user_id").eq("organization_id", organizationId).eq("scope", "ORGANIZATION").eq("role", "ORG_ADMIN").is("revoked_at", null),
    admin.from("organization_members").select("user_id").eq("organization_id", organizationId).eq("status", "ACTIVE"),
  ]);
  const active = new Set((members ?? []).map((m) => m.user_id));
  const adminIds = [...new Set((roles ?? []).map((r) => r.user_id).filter((id) => active.has(id)))];
  const users = await Promise.all(adminIds.map((id) => admin.auth.admin.getUserById(id)));
  const emails = users.map((u) => u.data.user?.email).filter((e): e is string => !!e);

  const link = reportsUrl(org?.slug ?? "");
  const label = monthLabel(month);
  let emailed = 0;
  for (const to of emails) {
    const ok = await sendEmail({
      to,
      subject: `Tengeneza · rapport mensuel de ${label}`,
      text: `Bonjour,\n\nLe rapport mensuel de ${org?.name ?? "votre institution"} pour ${label} est prêt, en PDF et en Excel.\n\nOuvrez-le dans votre espace Tengeneza :\n${link}\n\nL'équipe Tengeneza`,
      html: `<p>Bonjour,</p><p>Le rapport mensuel de <strong>${escapeHtml(org?.name ?? "votre institution")}</strong> pour ${label} est prêt, en PDF et en Excel.</p><p><a href="${link}" style="display:inline-block;padding:10px 16px;background:#027a37;color:#fff;border-radius:8px;text-decoration:none;font-weight:600">Ouvrir mes rapports</a></p><p>L'équipe Tengeneza</p>`,
    });
    if (ok) emailed++;
  }

  // Visible to the institution once marked as sent, even when no email could go out.
  await admin.from("organization_reports").update({ sent_at: new Date().toISOString() }).eq("id", produced.id);
  await recordAuditEvent({
    actorUserId: auth.user.id,
    action: "UPDATE",
    tableSchema: "public",
    tableName: "organization_reports",
    recordKey: { id: produced.id },
    newData: { organization_id: organizationId, month, sent: true, emailed },
  });

  revalidatePath("/dashboard/monthly-reports");
  const warning = !emails.length
    ? "No active administrator to email; the report is in the institution's Reports page."
    : emailed < emails.length
      ? `${emails.length - emailed} email(s) could not be sent (check RESEND_API_KEY).`
      : undefined;
  return { ok: true, emailed, warning };
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
