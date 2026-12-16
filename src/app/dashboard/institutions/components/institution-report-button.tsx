"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FileBarChart, FileSpreadsheet, FileText, Send, Trash2, X } from "lucide-react";

import { createClient } from "@/lib/supabase/client";

import { ActionMessage, Modal, inputClass, type Feedback } from "../../users/components/user-management-ui";
import { prepareReportUpload, publishInstitutionReport, withdrawInstitutionReport } from "../report-actions";
import {
  MAX_REPORT_BYTES, REPORTS_BUCKET, REPORT_EXTENSIONS, REPORT_KIND_LABELS, defaultReportTitle, fileExtension, reportPeriod,
  type ReportFileFormat, type ReportKind, type ReportRecipient, type SentReport,
} from "../report-types";

type Props = {
  organizationId: string;
  organizationName: string;
  recipients: ReportRecipient[];
  sentReports: SentReport[];
  emailConfigured: boolean;
};

export default function InstitutionReportButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:border-teal-600 hover:text-teal-800"
      >
        <FileBarChart size={16} aria-hidden="true" />
        Reports
        {props.sentReports.length ? (
          <span className="rounded-full bg-slate-100 px-1.5 text-xs font-medium text-slate-600">{props.sentReports.length}</span>
        ) : null}
      </button>
      {open ? <ReportDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });
const DATE_TIME = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

function formatPeriod(report: SentReport) {
  const start = new Date(`${report.periodStart}T00:00:00Z`);
  if (report.kind === "MONTHLY") return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(start);
  if (report.kind === "ANNUAL") return String(start.getUTCFullYear());
  return `${DATE.format(start)} – ${DATE.format(new Date(`${report.periodEnd}T00:00:00Z`))}`;
}

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function ReportDialog({ organizationId, organizationName, recipients, sentReports, emailConfigured, onClose }: Props & { onClose: () => void }) {
  const router = useRouter();
  const [now] = useState(() => new Date());
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const previousMonth = (() => {
    const date = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  })();

  const [kind, setKind] = useState<ReportKind>("MONTHLY");
  const [month, setMonth] = useState(previousMonth);
  const [year, setYear] = useState(String(now.getFullYear() - 1));
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [customTitle, setCustomTitle] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<Record<ReportFileFormat, File | null>>({ pdf: null, xlsx: null });
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(recipients.filter((recipient) => recipient.isPrimaryAdmin).map((recipient) => recipient.userId))
  );
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [step, setStep] = useState<"idle" | "uploading" | "publishing">("idle");
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const period = reportPeriod(kind, { month, year, start, end });
  const title = customTitle ?? defaultReportTitle(kind, period);
  const existing = period ? sentReports.find((report) => report.kind === kind && report.periodStart === period.start) : undefined;
  const busy = step !== "idle";
  const years = Array.from({ length: 6 }, (_, index) => String(now.getFullYear() - index));

  function pickFile(format: ReportFileFormat, file: File | null) {
    setFeedback(null);
    if (file && !REPORT_EXTENSIONS[format].includes(fileExtension(file.name))) {
      setFeedback({ text: `${file.name} is not a ${format === "pdf" ? "PDF" : "Excel"} file.`, error: true });
      return;
    }
    if (file && file.size > MAX_REPORT_BYTES) {
      setFeedback({ text: `${file.name} is larger than ${MAX_REPORT_BYTES / 1024 / 1024} MB.`, error: true });
      return;
    }
    setFiles((current) => ({ ...current, [format]: file }));
  }

  function toggle(userId: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  async function send() {
    setFeedback(null);
    const chosen = (Object.entries(files) as [ReportFileFormat, File | null][]).filter((entry): entry is [ReportFileFormat, File] => entry[1] !== null);
    if (!period) return setFeedback({ text: "Choose a valid period.", error: true });
    if (!title.trim()) return setFeedback({ text: "Give the report a title.", error: true });
    if (!chosen.length) return setFeedback({ text: "Attach a PDF and/or an Excel file.", error: true });
    if (existing && !window.confirm(`A ${REPORT_KIND_LABELS[kind].toLowerCase()} report for this period was already sent ("${existing.title}"). Replace it?`)) return;

    setStep("uploading");
    try {
      const prepared = await prepareReportUpload({
        organizationId,
        files: chosen.map(([format, file]) => ({ format, name: file.name, size: file.size })),
      });
      if (!prepared.ok) throw new Error(prepared.message);

      const storage = createClient().storage.from(REPORTS_BUCKET);
      const paths: Record<ReportFileFormat, string | null> = { pdf: null, xlsx: null };
      for (const target of prepared.targets) {
        const file = files[target.format] as File;
        const { error } = await storage.uploadToSignedUrl(target.path, target.token, file, {
          contentType: file.type || (target.format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
        });
        if (error) throw new Error(`Upload of ${file.name} failed: ${error.message}`);
        paths[target.format] = target.path;
      }

      setStep("publishing");
      const result = await publishInstitutionReport({
        organizationId, kind, period: { month, year, start, end }, title, note,
        pdfPath: paths.pdf, xlsxPath: paths.xlsx, recipientUserIds: [...selected],
      });
      if (!result.ok) throw new Error(result.message);

      const parts = [result.replaced ? "Report replaced on the institution's Reports page." : "Report sent to the institution's Reports page."];
      if (result.emailed.length) parts.push(`Email sent to ${result.emailed.join(", ")}.`);
      if (result.failed.length) parts.push(`Email failed for ${result.failed.join(", ")}.`);
      if (result.warning) parts.push(result.warning);
      setFeedback({ text: parts.join(" "), error: result.failed.length > 0 });
      setFiles({ pdf: null, xlsx: null });
      setNote("");
      setCustomTitle(null);
      startTransition(() => router.refresh());
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : "The report could not be sent.", error: true });
    } finally {
      setStep("idle");
    }
  }

  async function withdraw(report: SentReport) {
    if (!window.confirm(`Withdraw "${report.title}"? It disappears from the institution's Reports page and its files are deleted.`)) return;
    setWithdrawing(report.id);
    const result = await withdrawInstitutionReport({ organizationId, reportId: report.id });
    setWithdrawing(null);
    setFeedback(result.ok ? { text: `"${report.title}" was withdrawn.`, error: false } : { text: result.message, error: true });
    if (result.ok) startTransition(() => router.refresh());
  }

  const segment = (active: boolean) =>
    `flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition ${active ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`;

  return (
    <Modal title={`Reports — ${organizationName}`} onClose={onClose} wide>
      <div className="space-y-5">
        <p className="text-sm text-slate-500">
          Send a report prepared by the Tengeneza team. It appears on the institution&apos;s Reports page in the Core
          Platform, under the reports sent by Tengeneza, and the members you choose are notified by email.
        </p>

        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Report type</legend>
          <div className="mt-1.5 flex gap-1 rounded-lg bg-slate-100 p-1">
            {(Object.keys(REPORT_KIND_LABELS) as ReportKind[]).map((value) => (
              <button key={value} type="button" className={segment(kind === value)} aria-pressed={kind === value} onClick={() => setKind(value)} disabled={busy}>
                {REPORT_KIND_LABELS[value]}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          {kind === "MONTHLY" ? (
            <label className="block text-sm font-medium text-slate-700">
              Month
              <input type="month" className={inputClass} value={month} max={currentMonth} onChange={(event) => setMonth(event.target.value)} disabled={busy} required />
            </label>
          ) : kind === "ANNUAL" ? (
            <label className="block text-sm font-medium text-slate-700">
              Year
              <select className={inputClass} value={year} onChange={(event) => setYear(event.target.value)} disabled={busy}>
                {years.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-sm font-medium text-slate-700">
                From
                <input type="date" className={inputClass} value={start} onChange={(event) => setStart(event.target.value)} disabled={busy} required />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                To
                <input type="date" className={inputClass} value={end} min={start || undefined} onChange={(event) => setEnd(event.target.value)} disabled={busy} required />
              </label>
            </div>
          )}
          <label className="block text-sm font-medium text-slate-700">
            Title <span className="font-normal text-slate-400">(shown to the institution)</span>
            <input
              className={inputClass}
              value={title}
              maxLength={200}
              onChange={(event) => setCustomTitle(event.target.value)}
              placeholder={kind === "OTHER" ? "Choose the dates first" : ""}
              disabled={busy}
            />
          </label>
        </div>
        {existing ? (
          <p className="-mt-2 text-xs text-amber-700">
            A {REPORT_KIND_LABELS[kind].toLowerCase()} report already exists for this period (&quot;{existing.title}&quot;). Sending replaces its files.
          </p>
        ) : null}

        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Files <span className="font-normal text-slate-400">(PDF and/or Excel, {MAX_REPORT_BYTES / 1024 / 1024} MB max each)</span></legend>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
            {([
              { format: "pdf", label: "PDF", Icon: FileText, accept: ".pdf,application/pdf" },
              { format: "xlsx", label: "Excel", Icon: FileSpreadsheet, accept: ".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" },
            ] as const).map(({ format, label, Icon, accept }) => {
              const file = files[format];
              return (
                <div key={format} className={`flex items-center gap-3 rounded-lg border p-3 ${file ? "border-teal-600 bg-teal-50/60" : "border-dashed border-slate-300"}`}>
                  <Icon size={22} className={file ? "text-teal-700" : "text-slate-400"} aria-hidden="true" />
                  {file ? (
                    <>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-900">{file.name}</span>
                        <span className="block text-xs text-slate-500">{formatSize(file.size)}</span>
                      </span>
                      <button type="button" onClick={() => pickFile(format, null)} disabled={busy} className="rounded p-1 text-slate-500 hover:bg-white hover:text-slate-800" aria-label={`Remove the ${label} file`}>
                        <X size={16} />
                      </button>
                    </>
                  ) : (
                    <label className="flex-1 cursor-pointer text-sm text-slate-600">
                      <span className="font-semibold text-teal-700 hover:underline">Choose a {label} file</span>
                      <input
                        type="file"
                        accept={accept}
                        className="sr-only"
                        disabled={busy}
                        onChange={(event) => {
                          pickFile(format, event.target.files?.[0] ?? null);
                          event.target.value = "";
                        }}
                      />
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>

        <label className="block text-sm font-medium text-slate-700">
          Message <span className="font-normal text-slate-400">(optional, shown with the report and in the email)</span>
          <textarea className={`${inputClass} min-h-20`} value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} disabled={busy} />
        </label>

        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Notify by email</legend>
          {recipients.length ? (
            <ul className="mt-1.5 max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {recipients.map((recipient) => (
                <li key={recipient.userId}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-slate-50">
                    <input type="checkbox" checked={selected.has(recipient.userId)} onChange={() => toggle(recipient.userId)} disabled={busy} className="h-4 w-4 accent-teal-700" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-900">{recipient.name}</span>
                      <span className="block truncate text-xs text-slate-500">{recipient.email}</span>
                    </span>
                    {recipient.isPrimaryAdmin ? <span className="rounded-full bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-800">Primary admin</span> : null}
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">No active member yet: the report will only appear on the Reports page.</p>
          )}
          {!emailConfigured ? <p className="mt-2 text-xs text-amber-700">Email is not configured: nobody will be notified.</p> : null}
        </fieldset>

        <ActionMessage feedback={feedback} />

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Close</button>
          <button
            type="button"
            onClick={send}
            disabled={busy || !period || !(files.pdf || files.xlsx)}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send size={16} aria-hidden="true" />
            {step === "uploading" ? "Uploading…" : step === "publishing" ? "Sending…" : existing ? "Replace and send" : "Send to institution"}
          </button>
        </div>

        <section className="border-t border-slate-100 pt-4">
          <h3 className="text-sm font-semibold text-slate-900">Sent to this institution</h3>
          {sentReports.length ? (
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
              {sentReports.map((report) => (
                <li key={report.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{report.title}</span>
                    <span className="block text-xs text-slate-500">
                      {REPORT_KIND_LABELS[report.kind as ReportKind] ?? report.kind} · {formatPeriod(report)} ·{" "}
                      {report.sentAt ? `sent ${DATE_TIME.format(new Date(report.sentAt))}` : "not sent"}
                    </span>
                  </span>
                  <span className="flex gap-1 text-xs font-medium text-slate-600">
                    {report.hasPdf ? <span className="rounded bg-slate-100 px-1.5 py-0.5">PDF</span> : null}
                    {report.hasXlsx ? <span className="rounded bg-slate-100 px-1.5 py-0.5">Excel</span> : null}
                  </span>
                  <button
                    type="button"
                    onClick={() => withdraw(report)}
                    disabled={busy || withdrawing === report.id}
                    className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                    aria-label={`Withdraw ${report.title}`}
                    title="Withdraw"
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-slate-500">No report sent yet.</p>
          )}
        </section>
      </div>
    </Modal>
  );
}
