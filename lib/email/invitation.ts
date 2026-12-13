import "server-only";

import { escapeHtml, sendEmail } from "./resend";

/**
 * Builds the Core Platform URL an invitation link redirects to. Returns null
 * when CORE_PLATFORM_URL is not HTTPS (plain HTTP is allowed on localhost).
 */
export function invitationRedirectUrl(invitationId: string, organizationId: string) {
  const base = process.env.CORE_PLATFORM_URL?.trim() || "https://core-platform.tengeneza.app";
  try {
    const url = new URL("/accept-invitation", base);
    const isLocalHttp = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
    if (url.protocol !== "https:" && !isLocalHttp) return null;
    url.searchParams.set("invitation", invitationId);
    url.searchParams.set("organizationId", organizationId);
    return url;
  } catch {
    return null;
  }
}

/** Sends the branded invitation email. Returns false on any failure. */
export function sendInvitationEmail(input: {
  to: string;
  fullName: string;
  organizationName: string;
  role: string;
  actionLink: string;
  heading?: string;
}) {
  const heading = input.heading ?? "You're invited";
  const text = [
    `Hello ${input.fullName},`,
    "",
    `You have been invited to join ${input.organizationName} with the role ${input.role}.`,
    "",
    `Accept the invitation: ${input.actionLink}`,
    "",
    "If you were not expecting this invitation, you can ignore this email.",
  ].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#1e293b"><h1>${escapeHtml(heading)}</h1><p>Hello ${escapeHtml(input.fullName)},</p><p>You have been invited to join <strong>${escapeHtml(input.organizationName)}</strong> with the role <strong>${escapeHtml(input.role)}</strong>.</p><p><a href="${escapeHtml(input.actionLink)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#123B50;color:#fff;text-decoration:none;font-weight:600">Accept invitation</a></p><p>If you were not expecting this invitation, you can ignore this email.</p></div>`;

  return sendEmail({ to: input.to, subject: `Invitation to join ${input.organizationName}`, text, html });
}
