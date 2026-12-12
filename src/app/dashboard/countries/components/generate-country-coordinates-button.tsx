"use client";

import { LoaderCircle, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { generateCountryCoordinates } from "../actions";

export default function GenerateCountryCoordinatesButton({
  countryCode,
}: {
  countryCode: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);

  async function handleGenerate() {
    setBusy(true);
    setMessage("Calculating boundary centres...");
    setFailed(false);
    try {
      const result = await generateCountryCoordinates(countryCode);
      setMessage(result.message);
      setFailed(!result.success);
      if (result.success) router.refresh();
    } catch {
      setMessage("Could not generate coordinates for this country.");
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-w-48">
      <button
        type="button"
        onClick={handleGenerate}
        disabled={busy}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:cursor-wait disabled:opacity-60"
      >
        {busy ? <LoaderCircle size={14} className="animate-spin" /> : <MapPin size={14} />}
        {busy ? "Calculating..." : "Generate / refresh"}
      </button>
      {message && (
        <p
          role={failed ? "alert" : "status"}
          className={`mt-1 max-w-64 text-xs ${failed ? "text-red-700" : "text-slate-500"}`}
        >
          {message}
        </p>
      )}
    </div>
  );
}
