export type CountryInput = {
  code: string;
  iso3: string;
  name: string;
  currency: string;
  timezone: string;
};

/** Validates and normalizes the "Add a country" form. */
export function parseCountryInput(input: CountryInput):
  | { ok: true; value: CountryInput }
  | { ok: false; message: string } {
  const value = {
    code: (input.code ?? "").trim().toUpperCase(),
    iso3: (input.iso3 ?? "").trim().toUpperCase(),
    name: (input.name ?? "").trim(),
    currency: (input.currency ?? "").trim().toUpperCase(),
    timezone: (input.timezone ?? "").trim(),
  };
  if (
    !/^[A-Z]{2}$/.test(value.code) ||
    !/^[A-Z]{3}$/.test(value.iso3) ||
    !value.name || value.name.length > 120 ||
    !/^[A-Z]{3}$/.test(value.currency) ||
    !value.timezone || value.timezone.length > 80
  ) {
    return { ok: false, message: "Enter valid country details." };
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value.timezone });
  } catch {
    return { ok: false, message: "Enter a valid IANA timezone." };
  }
  return { ok: true, value };
}
