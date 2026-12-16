/** Shared by the Reports dialog (client) and the report actions (server). */

export const REPORTS_BUCKET = "organization-reports";
export const MAX_REPORT_BYTES = 25 * 1024 * 1024;

export type ReportKind = "MONTHLY" | "ANNUAL" | "OTHER";
export type ReportFileFormat = "pdf" | "xlsx";

export const REPORT_KIND_LABELS: Record<ReportKind, string> = {
  MONTHLY: "Monthly",
  ANNUAL: "Annual",
  OTHER: "Special",
};

/** Accepted extensions per slot: the Excel slot also takes legacy .xls files. */
export const REPORT_EXTENSIONS: Record<ReportFileFormat, string[]> = {
  pdf: ["pdf"],
  xlsx: ["xlsx", "xls"],
};

export type SentReport = {
  id: string;
  kind: string;
  title: string;
  periodStart: string;
  periodEnd: string;
  hasPdf: boolean;
  hasXlsx: boolean;
  sentAt: string | null;
  createdAt: string;
};

export type ReportRecipient = { userId: string; name: string; email: string; isPrimaryAdmin: boolean };

const FR_MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function lastDayOfMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const pad = (value: number) => String(value).padStart(2, "0");
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Period of a report as dates (YYYY-MM-DD), from the dialog's inputs:
 * MONTHLY "2026-11", ANNUAL "2026", OTHER start/end dates.
 */
export function reportPeriod(kind: ReportKind, value: { month?: string; year?: string; start?: string; end?: string }) {
  if (kind === "MONTHLY") {
    const match = /^(\d{4})-(\d{2})$/.exec(value.month ?? "");
    const month = Number(match?.[2]);
    if (!match || month < 1 || month > 12) return null;
    const year = Number(match[1]);
    return { start: `${year}-${pad(month)}-01`, end: `${year}-${pad(month)}-${pad(lastDayOfMonth(year, month))}` };
  }
  if (kind === "ANNUAL") {
    if (!/^\d{4}$/.test(value.year ?? "")) return null;
    return { start: `${value.year}-01-01`, end: `${value.year}-12-31` };
  }
  const start = value.start ?? "";
  const end = value.end ?? "";
  if (!ISO_DATE.test(start) || !ISO_DATE.test(end) || end < start) return null;
  if (Number.isNaN(Date.parse(`${start}T00:00:00Z`)) || Number.isNaN(Date.parse(`${end}T00:00:00Z`))) return null;
  return { start, end };
}

function frenchDate(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return `${day} ${FR_MONTHS[month - 1]} ${year}`;
}

/** Default title, in French like the institution's Reports page. */
export function defaultReportTitle(kind: ReportKind, period: { start: string; end: string } | null) {
  if (!period) return "";
  const [year, month] = period.start.split("-").map(Number);
  if (kind === "MONTHLY") return `Rapport mensuel · ${FR_MONTHS[month - 1]} ${year}`;
  if (kind === "ANNUAL") return `Rapport annuel · ${year}`;
  return `Rapport spécial · ${frenchDate(period.start)} – ${frenchDate(period.end)}`;
}

export function fileExtension(name: string) {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  return match ? match[1].toLowerCase() : "";
}
