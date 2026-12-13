"use client";

import { LoaderCircle, RefreshCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { importCountryFromOcha, previewOchaImport, type OchaPreview } from "../ocha-actions";

export default function OchaReimportButton({ countryCode, countryName }: { countryCode: string; countryName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"preview" | "import" | null>(null);
  const [preview, setPreview] = useState<OchaPreview | null>(null);
  const [message, setMessage] = useState("");
  const [succeeded, setSucceeded] = useState(false);

  async function loadPreview() {
    setOpen(true);
    setBusy("preview");
    setPreview(null);
    setMessage("");
    setSucceeded(false);
    try {
      const result = await previewOchaImport(countryCode);
      if (result.success) setPreview(result.preview);
      else setMessage(result.message);
    } catch {
      setMessage("Could not prepare the OCHA import.");
    } finally {
      setBusy(null);
    }
  }

  async function runImport() {
    setBusy("import");
    setMessage("");
    try {
      const result = await importCountryFromOcha(countryCode);
      setMessage(result.message);
      setSucceeded(result.success);
      if (result.success) {
        setPreview(null);
        router.refresh();
      }
    } catch {
      setMessage("The OCHA import failed. Nothing was changed.");
    } finally {
      setBusy(null);
    }
  }

  const dropped = preview?.assignments.filter((assignment) => !assignment.replacement) ?? [];

  return (
    <>
      <button
        type="button"
        onClick={loadPreview}
        className="mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
      >
        <RefreshCw size={13} /> Re-import from OCHA
      </button>

      {open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby={`ocha-title-${countryCode}`}
            className="my-auto w-full max-w-lg rounded-2xl bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between border-b border-slate-100 px-6 py-5">
              <div>
                <h2 id={`ocha-title-${countryCode}`} className="text-lg font-semibold text-slate-900">
                  Re-import {countryName} from OCHA
                </h2>
                <p className="mt-1 text-sm text-slate-500">Review the changes before replacing the current subdivisions.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                <X size={18} />
              </button>
            </header>

            <div className="space-y-4 px-6 py-5 text-sm">
              {busy === "preview" && (
                <p role="status" className="flex items-center gap-2 text-slate-600">
                  <LoaderCircle size={16} className="animate-spin" /> Downloading OCHA boundaries…
                </p>
              )}

              {preview && (
                <>
                  <table className="w-full text-left">
                    <thead className="text-xs uppercase text-slate-500">
                      <tr><th className="py-1" /><th className="py-1">Current</th><th className="py-1">OCHA</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      <tr><td className="py-1.5">Provinces</td><td>{preview.current.provinces}</td><td>{preview.next.provinces}</td></tr>
                      <tr><td className="py-1.5">Subdivisions</td><td>{preview.current.communes}</td><td>{preview.next.communes}</td></tr>
                      <tr>
                        <td className="py-1.5">Without province</td>
                        <td className={preview.current.withoutProvince ? "font-semibold text-amber-700" : ""}>{preview.current.withoutProvince}</td>
                        <td>0</td>
                      </tr>
                    </tbody>
                  </table>
                  <p className="text-xs text-slate-500">
                    Source: <a href={preview.next.datasetUrl} target="_blank" rel="noreferrer" className="text-teal-700 underline">{preview.next.source}</a>
                    {preview.next.year ? ` · updated ${preview.next.year}` : ""} · {preview.next.license}
                  </p>

                  <div>
                    <h3 className="font-semibold text-slate-900">Institution assignments</h3>
                    {preview.assignments.length === 0 ? (
                      <p className="mt-1 text-slate-500">No institution is assigned to this country&apos;s areas.</p>
                    ) : (
                      <ul className="mt-2 space-y-1">
                        {preview.assignments.map((assignment, index) => (
                          <li key={index} className={assignment.replacement ? "text-slate-700" : "font-medium text-red-700"}>
                            {assignment.organization} · {assignment.kind} {assignment.area}
                            {assignment.replacement ? ` → ${assignment.replacement}` : " → will be removed (no matching OCHA area)"}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
                    This replaces all of {countryName}&apos;s provinces and subdivisions in one transaction. If anything fails, nothing changes.
                    {dropped.length > 0 && ` ${dropped.length} assignment(s) will be removed.`}
                  </p>
                </>
              )}

              {message && (
                <p role={succeeded ? "status" : "alert"} className={`rounded-lg p-3 ${succeeded ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
                  {message}
                </p>
              )}
            </div>

            <footer className="flex justify-end gap-3 border-t border-slate-100 px-6 py-4">
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                {succeeded ? "Close" : "Cancel"}
              </button>
              {preview && (
                <button
                  type="button"
                  onClick={runImport}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#123B50] px-4 py-2 text-sm font-semibold text-white hover:bg-[#167D83] disabled:cursor-wait disabled:opacity-60"
                >
                  {busy === "import" && <LoaderCircle size={15} className="animate-spin" />}
                  Replace with OCHA data
                </button>
              )}
            </footer>
          </section>
        </div>
      )}
    </>
  );
}
