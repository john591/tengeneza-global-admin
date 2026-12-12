"use client";

import { FormEvent, useState } from "react";
import { createCountry } from "../actions";

export default function CountryForm() {
  const [code, setCode] = useState("");
  const [iso3, setIso3] = useState("");
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("");
  const [timezone, setTimezone] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage("Saving country and importing subdivisions...");

    try {
      const result = await createCountry({ code, iso3, name, currency, timezone });
      setMessage(result.message);
      if (result.success) {
        setCode("");
        setIso3("");
        setName("");
        setCurrency("");
        setTimezone("");
      }
    } catch {
      setMessage("The country and its subdivisions could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-5">
        <h2 className="text-lg font-semibold text-slate-900">Add a country</h2>
        <p className="mt-1 text-sm text-slate-500">
          Country, province, and subdivision centre coordinates are calculated automatically from the imported geoBoundaries.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block text-sm font-medium text-slate-700">
          Country name
          <input
            required
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Democratic Republic of the Congo"
            className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            ISO 3166-1 alpha-2
            <input
              required
              minLength={2}
              maxLength={2}
              pattern="[A-Za-z]{2}"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="CD"
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal uppercase outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            ISO 3166-1 alpha-3
            <input
              required
              minLength={3}
              maxLength={3}
              pattern="[A-Za-z]{3}"
              value={iso3}
              onChange={(event) => setIso3(event.target.value.toUpperCase())}
              placeholder="COD"
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal uppercase outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            />
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Currency (ISO 4217)
            <input
              required
              minLength={3}
              maxLength={3}
              pattern="[A-Za-z]{3}"
              value={currency}
              onChange={(event) => setCurrency(event.target.value.toUpperCase())}
              placeholder="CDF"
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal uppercase outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            IANA timezone
            <input
              required
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
              placeholder="Africa/Kinshasa"
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            />
          </label>
        </div>

        {message && (
          <p
            role={message.startsWith("Saving") ? "status" : "alert"}
            className={`rounded-lg p-3 text-sm ${
              message.includes("successfully")
                ? "bg-emerald-50 text-emerald-800"
                : message.startsWith("Saving")
                  ? "bg-slate-50 text-slate-700"
                  : "bg-red-50 text-red-800"
            }`}
          >
            {message}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          aria-busy={saving}
          className="w-full cursor-pointer rounded-lg bg-[#123B50] px-5 py-3 text-sm font-semibold text-white hover:bg-[#167D83] disabled:cursor-wait disabled:opacity-60"
        >
          {saving ? "Importing subdivisions..." : "Create country"}
        </button>
      </form>
    </section>
  );
}
