"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { getCountryCommunes } from "../geography-actions";

type CommuneOption = {
  id: number;
  code: string;
  name: string;
  provinceId: number;
  level: number;
};

export default function CommuneMultiSelect({
  countryCode,
  provinceIds,
  value,
  onChange,
}: {
  countryCode: string;
  provinceIds: number[];
  value: number[];
  onChange: (communeIds: number[]) => void;
}) {
  const [communes, setCommunes] = useState<CommuneOption[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const provinceKey = [...provinceIds].sort((a, b) => a - b).join(",");

  useEffect(() => {
    let active = true;
    async function load() {
      if (!countryCode || !provinceKey) {
        setCommunes([]);
        return;
      }
      setLoading(true);
      setError("");
      try {
        const ids = provinceKey.split(",").map(Number);
        const result = await getCountryCommunes(countryCode, ids);
        if (!active) return;
        if (!result.success) {
          setError(result.message);
          setCommunes([]);
        } else {
          setCommunes(result.communes);
        }
      } catch {
        if (!active) return;
        setError("Could not load subdivisions for the selected provinces.");
        setCommunes([]);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [countryCode, provinceKey]);

  const filtered = communes.filter((commune) =>
    `${commune.name} ${commune.code} ADM${commune.level}`
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase())
  );

  return (
    <fieldset className="rounded-xl border border-slate-200 p-4">
      <legend className="px-1 text-sm font-medium text-slate-700">Communes / subdivisions (optional)</legend>
      {provinceIds.length === 0 ? (
        <p className="mt-1 text-sm text-slate-500">Select provinces first to choose specific subdivisions.</p>
      ) : (
        <>
          <div className="relative mt-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search communes or subdivisions"
              aria-label="Search communes or subdivisions"
              className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-teal-600"
            />
          </div>
          <div className="mt-3 max-h-56 space-y-1 overflow-y-auto rounded-lg bg-slate-50 p-2">
            {loading ? (
              <p role="status" className="p-2 text-sm text-slate-500">Loading subdivisions…</p>
            ) : error ? (
              <p role="alert" className="p-2 text-sm text-red-700">{error}</p>
            ) : communes.length === 0 ? (
              <p className="p-2 text-sm text-slate-500">No subdivisions are available for the selected provinces.</p>
            ) : filtered.length === 0 ? (
              <p className="p-2 text-sm text-slate-500">No matching subdivisions.</p>
            ) : filtered.map((commune) => (
              <label key={commune.id} className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm text-slate-700 hover:bg-white">
                <input
                  type="checkbox"
                  checked={value.includes(commune.id)}
                  onChange={(event) => onChange(
                    event.target.checked
                      ? [...value, commune.id]
                      : value.filter((id) => id !== commune.id)
                  )}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>{commune.name}</span>
                <span className="ml-auto text-xs text-slate-400">{commune.code}</span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">{value.length} selected; you may leave this empty.</p>
        </>
      )}
    </fieldset>
  );
}
