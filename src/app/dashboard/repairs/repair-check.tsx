"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";

const LABELS = ["a road with a pothole", "a freshly repaired road patch", "a smooth road surface", "a photo that is not a road"];
const MODEL = "Xenova/clip-vit-base-patch32";

type Result = { pothole: number; repaired: number; notRoad: number };

/**
 * Automatic check of the "after" photo with CLIP, in the browser: does it still show a pothole?
 * Calibrated on real reports: between 25 % and 50 % the answer is "uncertain". An aid, not a decision.
 */
export default function RepairCheck({ after }: { after: string }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  async function run() {
    setError("");
    setBusy("Loading the image model (≈150 MB, once)…");
    try {
      const { pipeline } = await import("@huggingface/transformers");
      const classify = await pipeline("zero-shot-image-classification", MODEL, { dtype: "q8" });
      setBusy("Analysing the after photo…");
      const scores = (await classify(after, LABELS)) as { label: string; score: number }[];
      const p = (label: string) => scores.find((s) => s.label === label)?.score ?? 0;
      setResult({ pothole: p(LABELS[0]), repaired: p(LABELS[1]) + p(LABELS[2]), notRoad: p(LABELS[3]) });
    } catch (e) {
      setError(e instanceof Error ? `Analysis failed: ${e.message}` : "Analysis failed.");
    } finally {
      setBusy("");
    }
  }

  const verdict = result
    ? result.notRoad > 0.5
      ? { cls: "text-rose-700", text: "The after photo does not seem to show a road." }
      : result.pothole >= 0.5
        ? { cls: "text-rose-700", text: "The after photo still seems to show a pothole." }
        : result.pothole > 0.25
          ? { cls: "text-amber-700", text: "Uncertain: look closely at the after photo." }
          : { cls: "text-emerald-700", text: "No pothole visible on the after photo." }
    : null;

  return (
    <div className="space-y-1 rounded-xl border border-slate-200 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="size-4 text-teal-600" />
        <span className="font-semibold">Automatic check</span>
        <span className="flex-1 text-xs text-slate-500">AI in your browser. An aid, not a decision; also check it is the same place.</span>
        {!result && (
          <button type="button" disabled={!!busy} onClick={run} className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold hover:bg-slate-50 disabled:opacity-60">
            Analyse
          </button>
        )}
      </div>
      {busy && <p role="status" className="text-xs text-slate-500">{busy}</p>}
      {error && <p role="alert" className="text-xs text-amber-800">{error}</p>}
      {result && verdict && (
        <>
          <p className={`font-semibold ${verdict.cls}`}>{verdict.text}</p>
          <p className="text-xs text-slate-500">
            Pothole {Math.round(result.pothole * 100)}% · repaired or smooth {Math.round(result.repaired * 100)}% · not a road {Math.round(result.notRoad * 100)}%
          </p>
        </>
      )}
    </div>
  );
}
