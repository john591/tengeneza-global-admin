"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";

import { requireSuperuser } from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import { escapeHtml, isEmailConfigured, sendEmail } from "@/lib/email/resend";
import { tenantUrl } from "@/lib/institutions/tenant-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/users/validation";

import {
  MAX_REPORT_BYTES, REPORTS_BUCKET, REPORT_EXTENSIONS, fileExtension, reportPeriod,
  type ReportFileFormat, type ReportKind,
} from "./report-types";

/**
 * Reports prepared outside the system by the Tengeneza team, sent to an
 * institution through the platform: the files go to the private
 * "organization-reports" bucket, a row in organization_reports makes them
 * appear on the institution's Reports page in the Core Platform ("sent by
 * Tengeneza"), and the chosen members are notified by email.
 *
 * Files are uploaded straight from the browser to Storage with one-time signed
 * upload URLs, so large files never pass through a server action.
 */

type Failure = { ok: false; message: string };
const KINDS: ReportKind[] = ["MONTHLY", "ANNUAL", "OTHER"];
const MAX_RECIPIENTS = 30;

function uploadPrefix(organizationId: string) {
  return `${organizationId}/uploads/`;
}

function safeFileName(name: string, format: ReportFileFormat) {
  const extension = fileExtension(name);
  const base = name
    .replace(/\.[^.]+$/, "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "report";
  return `${base}.${REPORT_EXTENSIONS[format].includes(extension) ? extension : REPORT_EXTENSIONS[format][0]}`;
}

async function guard(): Promise<{ ok: true; userId: string } | Failure> {
  const auth = await requireSuperuser();
  if (!auth.ok) return { ok: false, message: auth.reason === "unauthenticated" ? "Your session has expired." : "Only active Global Admins can send reports." };
  return { ok: true, userId: auth.user.id };
}

/** Step 1: one-time upload URLs for the PDF and/or Excel file. */
export async function prepareReportUpload(input: {
  organizationId: string;
  files: { format: ReportFileFormat; name: string; size: number }[];
}): Promise<{ ok: true; targets: { format: ReportFileFormat; path: string; token: string }[] } | Failure> {
  const auth = await guard();
  if (!auth.ok) return auth;
  if (!isUuid(input.organizationId)) return { ok: false, message: "Unknown institution." };

  const formats = input.files.map((file) => file.format);
  if (!input.files.length || new Set(formats).size !== formats.length || formats.some((format) => !(format in REPORT_EXTENSIONS))) {
    return { ok: false, message: "Attach a PDF and/or an Excel file." };
  }
  for (const file of input.files) {
    if (!REPORT_EXTENSIONS[file.format].includes(fileExtension(file.name))) {
      return { ok: false, message: `${file.name} is not a ${file.format === "pdf" ? "PDF" : "Excel"} file.` };
    }
    if (!(file.size > 0) || file.size > MAX_REPORT_BYTES) {
      return { ok: false, message: `${file.name} must be between 1 byte and ${MAX_REPORT_BYTES / 1024 / 1024} MB.` };
    }
  }

  const admin = createAdminClient(auth.userId);
  const { data: organization } = await admin.from("organizations").select("id").eq("id", input.organizationId).maybeSingle();
  if (!organization) return { ok: false, message: "Unknown institution." };

  const folder = `${uploadPrefix(input.organizationId)}${randomUUID()}`;
  const targets: { format: ReportFileFormat; path: string; token: string }[] = [];
  for (const file of input.files) {
    const path = `${folder}/${safeFileName(file.name, file.format)}`;
    const { data, error } = await admin.storage.from(REPORTS_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return { ok: false, message: `Upload could not start: ${error?.message ?? "unknown error"}` };
    targets.push({ format: file.format, path: data.path, token: data.token });
  }
  return { ok: true, targets };
}

/** Checks the uploaded object really is a PDF / Excel file of an accepted size. */
async function verifyUploadedFile(admin: ReturnType<typeof createAdminClient>, path: string, format: ReportFileFormat) {
  const { data, error } = await admin.storage.from(REPORTS_BUCKET).download(path);
  if (error || !data) return "The uploaded file was not found. Upload it again.";
  if (data.size > MAX_REPORT_BYTES) return "The uploaded file is too large.";
  const head = new Uint8Array(await data.slice(0, 8).arrayBuffer());
  const startsWith = (bytes: number[]) => bytes.every((byte, index) => head[index] === byte);
  if (format === "pdf" && !startsWith([0x25, 0x50, 0x44, 0x46])) return "The PDF file is not a valid PDF.";
  if (format === "xlsx" && !startsWith([0x50, 0x4b, 0x03, 0x04]) && !startsWith([0xd0, 0xcf, 0x11, 0xe0])) {
    return "The Excel file is not a valid Excel workbook.";
  }
  return null;
}

/** Step 2: records the report for the institution and notifies the recipients. */
export async function publishInstitutionReport(input: {
  organizationId: string;
  kind: ReportKind;
  period: { month?: string; year?: string; start?: string; end?: string };
  title: string;
  note: string;
  pdfPath: string | null;
  xlsxPath: string | null;
  recipientUserIds: string[];
}): Promise<{ ok: true; emailed: string[]; failed: string[]; replaced: boolean; warning?: string } | Failure> {
  const auth = await guard();
  if (!auth.ok) return auth;
  if (!isUuid(input.organizationId) || !KINDS.includes(input.kind)) return { ok: false, message: "Choose a valid report type." };

  const period = reportPeriod(input.kind, input.period);
  if (!period) return { ok: false, message: "Choose a valid period." };
  const title = input.title.trim().replace(/\s+/g, " ");
  if (!title || title.length > 200) return { ok: false, message: "The title is required (200 characters at most)." };
  const note = input.note.trim();
  if (note.length > 500) return { ok: false, message: "The message is limited to 500 characters." };
  if (!input.pdfPath && !input.xlsxPath) return { ok: false, message: "Attach a PDF and/or an Excel file." };
  for (const path of [input.pdfPath, input.xlsxPath]) {
    if (path && (!path.startsWith(uploadPrefix(input.organizationId)) || path.includes(".."))) {
      return { ok: false, message: "Invalid file." };
    }
  }
  const recipientIds = [...new Set(input.recipientUserIds)].filter(isUuid);
  if (recipientIds.length > MAX_RECIPIENTS) return { ok: false, message: `Select at most ${MAX_RECIPIENTS} recipients.` };

  const admin = createAdminClient(auth.userId);
  const { data: organization } = await admin
    .from("organizations")
    .select("id, name, slug")
    .eq("id", input.organizationId)
    .maybeSingle();
  if (!organization) return { ok: false, message: "Unknown institution." };

  for (const [path, format] of [[input.pdfPath, "pdf"], [input.xlsxPath, "xlsx"]] as const) {
    if (!path) continue;
    const problem = await verifyUploadedFile(admin, path, format);
    if (problem) return { ok: false, message: problem };
  }

  // Recipients must be active members of the institution.
  let recipients: { email: string; name: string }[] = [];
  if (recipientIds.length) {
    const { data: members, error } = await admin
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", organization.id)
      .eq("status", "ACTIVE")
      .in("user_id", recipientIds);
    if (error) return { ok: false, message: "Could not verify the recipients." };
    if ((members ?? []).length !== recipientIds.length) {
      return { ok: false, message: "Every recipient must be an active member of this institution." };
    }
    const users = await Promise.all(recipientIds.map((id) => admin.auth.admin.getUserById(id)));
    recipients = users.flatMap(({ data }) => {
      const email = data.user?.email;
      if (!email) return [];
      const name = data.user?.user_metadata?.full_name;
      return [{ email, name: typeof name === "string" && name.trim() ? name.trim() : email }];
    });
  }

  // Same institution, type and start date: the new files replace the previous ones.
  const { data: previous } = await admin
    .from("organization_reports")
    .select("id, pdf_path, xlsx_path")
    .eq("organization_id", organization.id)
    .eq("kind", input.kind)
    .eq("period_start", period.start)
    .maybeSingle();

  const now = new Date().toISOString();
  const { data: row, error: rowError } = await admin
    .from("organization_reports")
    .upsert(
      {
        organization_id: organization.id,
        kind: input.kind,
        period_start: period.start,
        period_end: period.end,
        title,
        pdf_path: input.pdfPath,
        xlsx_path: input.xlsxPath,
        summary: note ? { Message: note } : {},
        created_by: auth.userId,
        created_at: now,
        sent_at: now,
      },
      { onConflict: "organization_id,kind,period_start" }
    )
    .select("id")
    .single();
  if (rowError || !row) {
    const needsMigration = rowError?.code === "23514" && input.kind !== "MONTHLY";
    return {
      ok: false,
      message: needsMigration
        ? "Annual and special reports need migration 20261216000100_organization_reports_sent_by_tengeneza.sql. Apply it in Supabase."
        : `The report could not be recorded: ${rowError?.message ?? "unknown error"}`,
    };
  }

  const stale = [previous?.pdf_path, previous?.xlsx_path].filter(
    (path): path is string => Boolean(path) && path !== input.pdfPath && path !== input.xlsxPath
  );
  if (stale.length) await admin.storage.from(REPORTS_BUCKET).remove(stale);

  const emailed: string[] = [];
  const failed: string[] = [];
  if (recipients.length && isEmailConfigured()) {
    const base = tenantUrl(organization.slug);
    const link = base ? `${base.href}/rapports` : null;
    const formats = [input.pdfPath ? "PDF" : null, input.xlsxPath ? "Excel" : null].filter(Boolean).join(" et ");
    for (const recipient of recipients) {
      const text = [
        `Bonjour ${recipient.name},`,
        "",
        `L'équipe Tengeneza vous a envoyé un rapport pour ${organization.name} : « ${title} » (${formats}).`,
        ...(note ? ["", note] : []),
        "",
        link ? `Retrouvez-le dans votre espace Tengeneza, page Rapports :\n${link}` : "Retrouvez-le dans votre espace Tengeneza, page Rapports.",
        "",
        "L'équipe Tengeneza",
      ].join("\n");
      const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#1e293b"><p>Bonjour ${escapeHtml(recipient.name)},</p><p>L'équipe Tengeneza vous a envoyé un rapport pour <strong>${escapeHtml(organization.name)}</strong> : <strong>${escapeHtml(title)}</strong> (${formats}).</p>${note ? `<p style="white-space:pre-line">${escapeHtml(note)}</p>` : ""}${link ? `<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#0f766e;color:#fff;text-decoration:none;font-weight:600">Ouvrir mes rapports</a></p>` : "<p>Retrouvez-le dans votre espace Tengeneza, page Rapports.</p>"}<p style="color:#64748b">L'équipe Tengeneza</p></div>`;
      const ok = await sendEmail({ to: recipient.email, subject: `Tengeneza · ${title}`, text, html });
      (ok ? emailed : failed).push(recipient.email);
    }
  }

  await recordAuditEvent({
    actorUserId: auth.userId,
    action: previous ? "UPDATE" : "INSERT",
    tableSchema: "public",
    tableName: "organization_reports",
    recordKey: { id: row.id },
    newData: {
      organization_id: organization.id, kind: input.kind, period_start: period.start, period_end: period.end, title,
      pdf: Boolean(input.pdfPath), xlsx: Boolean(input.xlsxPath), emailed: emailed.length, failed: failed.length,
    },
  });

  revalidatePath(`/dashboard/institutions/${organization.id}`);
  revalidatePath("/dashboard/monthly-reports");
  const warning = recipients.length && !isEmailConfigured()
    ? "Email is not configured, so nobody was notified."
    : recipientIds.length && !recipients.length
      ? "The selected members have no email address."
      : undefined;
  return { ok: true, emailed, failed, replaced: Boolean(previous), warning };
}

/** Withdraws a report: it disappears from the institution's Reports page and its files are deleted. */
export async function withdrawInstitutionReport(input: { organizationId: string; reportId: string }): Promise<{ ok: true } | Failure> {
  const auth = await guard();
  if (!auth.ok) return auth;
  if (!isUuid(input.organizationId) || !isUuid(input.reportId)) return { ok: false, message: "Unknown report." };

  const admin = createAdminClient(auth.userId);
  const { data: report } = await admin
    .from("organization_reports")
    .select("id, kind, title, period_start, pdf_path, xlsx_path")
    .eq("id", input.reportId)
    .eq("organization_id", input.organizationId)
    .maybeSingle();
  if (!report) return { ok: false, message: "Report not found." };

  const { error } = await admin.from("organization_reports").delete().eq("id", report.id);
  if (error) return { ok: false, message: `The report could not be withdrawn: ${error.message}` };
  const files = [report.pdf_path, report.xlsx_path].filter((path): path is string => Boolean(path));
  if (files.length) await admin.storage.from(REPORTS_BUCKET).remove(files);

  await recordAuditEvent({
    actorUserId: auth.userId,
    action: "DELETE",
    tableSchema: "public",
    tableName: "organization_reports",
    recordKey: { id: report.id },
    oldData: { organization_id: input.organizationId, kind: report.kind, title: report.title, period_start: report.period_start },
  });
  revalidatePath(`/dashboard/institutions/${input.organizationId}`);
  revalidatePath("/dashboard/monthly-reports");
  return { ok: true };
}
