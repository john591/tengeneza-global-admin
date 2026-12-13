"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { getCountryProvinces } from "../geography-actions";

type ProvinceOption = { id: number; code: string; name: string };

export default function ProvinceMultiSelect({
  countryCode,
  value,
  onChange,
}: {
  countryCode: string;
  value: number[];
  onChange: (provinceIds: number[]) => void;
}) {
  const [provinces, setProvinces] = useState<ProvinceOption[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      if (!countryCode) {
        setProvinces([]);
        return;
      }
      setLoading(true);
      setError("");
      try {
        const result = await getCountryProvinces(countryCode);
        if (!active) return;
        if (!result.success) {
          setError(result.message);
          setProvinces([]);
        } else {
          setProvinces(result.provinces);
        }
      } catch {
        if (!active) return;
        setError("Could not load provinces for this country.");
        setProvinces([]);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [countryCode]);

  const filtered = provinces.filter((province) =>
    `${province.name} ${province.code}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  );

  return (
    <fieldset className="rounded-xl border border-slate-200 p-4">
      <legend className="px-1 text-sm font-medium text-slate-700">Provinces * (select one or more)</legend>
      <div className="relative mt-1">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search provinces"
          aria-label="Search provinces"
          className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-teal-600"
        />
      </div>
      <div className="mt-3 max-h-56 space-y-1 overflow-y-auto rounded-lg bg-slate-50 p-2">
        {loading ? (
          <p role="status" className="p-2 text-sm text-slate-500">Loading provinces…</p>
        ) : error ? (
          <p role="alert" className="p-2 text-sm text-red-700">{error}</p>
        ) : provinces.length === 0 ? (
          <p className="p-2 text-sm text-slate-500">No provinces are available for this country.</p>
        ) : filtered.length === 0 ? (
          <p className="p-2 text-sm text-slate-500">No matching provinces.</p>
        ) : filtered.map((province) => (
          <label key={province.id} className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm text-slate-700 hover:bg-white">
            <input
              type="checkbox"
              checked={value.includes(province.id)}
              onChange={(event) => onChange(
                event.target.checked
                  ? [...value, province.id]
                  : value.filter((id) => id !== province.id)
              )}
              className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>{province.name}</span>
            <span className="ml-auto text-xs text-slate-400">{province.code}</span>
          </label>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-500">{value.length} selected</p>
    </fieldset>
  );
}
