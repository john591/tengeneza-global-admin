"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, X } from "lucide-react";
import {
  updateOrganizationProvinceAssignments,
  updateOrganizationProvinceCommunes,
} from "../geography-actions";

type GeographyOption = { id: number; name: string; code: string; description?: string };

function AssignmentEditor({
  title,
  description,
  options,
  initialIds,
  allowEmpty,
  onSave,
}: {
  title: string;
  description: string;
  options: GeographyOption[];
  initialIds: number[];
  allowEmpty: boolean;
  onSave: (ids: number[]) => Promise<{ success: boolean; message: string }>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState(initialIds);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  async function save() {
    if (!allowEmpty && selectedIds.length === 0) {
      setMessage("Attach at least one province.");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      const result = await onSave(selectedIds);
      if (!result.success) {
        setMessage(result.message);
        return;
      }
      setOpen(false);
      router.refresh();
    } catch {
      setMessage("Could not save these assignments. Please retry.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setSelectedIds(initialIds);
          setMessage("");
          setOpen(true);
        }}
        aria-label={title}
        title={title}
        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition hover:bg-teal-50 hover:text-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-500"
      >
        <Pencil size={15} />
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) setOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="geography-editor-title"
            className="my-auto flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between border-b border-slate-200 p-5">
              <div>
                <h3 id="geography-editor-title" className="font-semibold text-slate-900">{title}</h3>
                <p className="mt-1 text-sm text-slate-500">{description}</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={saving}
                aria-label="Close"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </header>
            <div className="overflow-y-auto p-5">
              {options.length === 0 ? (
                <p className="text-sm text-slate-500">No subdivisions are available.</p>
              ) : (
                <div className="space-y-1">
                  {options.map((option) => (
                    <label key={option.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(option.id)}
                        onChange={(event) => setSelectedIds((current) =>
                          event.target.checked
                            ? [...current, option.id]
                            : current.filter((id) => id !== option.id)
                        )}
                        className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                      />
                      <span>{option.name}</span>
                      {option.description && <span className="text-xs text-slate-400">{option.description}</span>}
                      <span className="ml-auto text-xs text-slate-400">{option.code}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            {message && <p role="alert" className="mx-5 mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{message}</p>}
            <footer className="flex items-center justify-between border-t border-slate-200 p-4">
              <span className="text-xs text-slate-500">{selectedIds.length} selected</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setOpen(false)} disabled={saving} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
                <button type="button" onClick={save} disabled={saving || options.length === 0} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-wait disabled:opacity-50">
                  {saving ? "Saving…" : "Save assignments"}
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}

export function ManageProvinceAssignmentsButton({
  organizationId,
  options,
  selectedIds,
}: {
  organizationId: string;
  options: GeographyOption[];
  selectedIds: number[];
}) {
  return (
    <AssignmentEditor
      title="Manage attached provinces"
      description="Select the provinces covered by this institution. At least one province is required."
      options={options}
      initialIds={selectedIds}
      allowEmpty={false}
      onSave={(ids) => updateOrganizationProvinceAssignments(organizationId, ids)}
    />
  );
}

export function ManageProvinceCommunesButton({
  organizationId,
  provinceId,
  provinceName,
  options,
  selectedIds,
}: {
  organizationId: string;
  provinceId: number;
  provinceName: string;
  options: GeographyOption[];
  selectedIds: number[];
}) {
  return (
    <AssignmentEditor
      title={`Manage communes in ${provinceName}`}
      description="Choose zero or more subdivisions to attach directly. Unchecked subdivisions are not assigned to this institution."
      options={options}
      initialIds={selectedIds}
      allowEmpty
      onSave={(ids) => updateOrganizationProvinceCommunes(organizationId, provinceId, ids)}
    />
  );
}
