export const ORGANIZATION_STATUSES = ["PENDING", "ACTIVE", "SUSPENDED", "CLOSED"] as const;
export type OrganizationStatus = (typeof ORGANIZATION_STATUSES)[number];

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function normalizeIds(value: number[] | undefined) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id) => Number.isInteger(id) && id > 0))];
}

export function normalizeCoordinates(latitude: number | null, longitude: number | null) {
  const lat = latitude === null || latitude === undefined ? null : Number(latitude);
  const lng = longitude === null || longitude === undefined ? null : Number(longitude);
  const bothEmpty = lat === null && lng === null;
  const bothValid =
    lat !== null && lng !== null &&
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  return {
    valid: bothEmpty || bothValid,
    latitude: bothValid ? lat : null,
    longitude: bothValid ? lng : null,
  };
}

export type OrganizationInput = {
  name: string;
  slug: string;
  countryCode: string;
  provinceIds: number[];
  communeIds?: number[];
  latitude: number | null;
  longitude: number | null;
};

export type ParsedOrganization = {
  name: string;
  slug: string;
  countryCode: string;
  provinceIds: number[];
  communeIds: number[];
  latitude: number | null;
  longitude: number | null;
};

/**
 * Shape validation shared by create and update. Integrity checks (country,
 * provinces, communes) are enforced authoritatively inside the database RPCs.
 */
export function parseOrganizationInput(
  input: OrganizationInput,
  options: { requireCoordinates: boolean; requireProvinces: boolean }
): { ok: true; value: ParsedOrganization } | { ok: false; message: string } {
  const name = input.name?.trim();
  const slug = input.slug?.trim().toLowerCase();
  const countryCode = input.countryCode?.trim().toUpperCase();
  const provinceIds = normalizeIds(input.provinceIds);
  const communeIds = normalizeIds(input.communeIds);
  const coordinates = normalizeCoordinates(input.latitude, input.longitude);

  const invalid =
    !name ||
    !slug ||
    !SLUG_PATTERN.test(slug) ||
    !countryCode ||
    !/^[A-Z]{2}$/.test(countryCode) ||
    !coordinates.valid ||
    (options.requireCoordinates && coordinates.latitude === null) ||
    (options.requireProvinces && provinceIds.length === 0);
  if (invalid) return { ok: false, message: "Invalid organization information." };

  return {
    ok: true,
    value: {
      name, slug, countryCode, provinceIds, communeIds,
      latitude: coordinates.latitude, longitude: coordinates.longitude,
    },
  };
}

const ORG_ERROR_MESSAGES: Record<string, string> = {
  ORG_NOT_FOUND: "Organization not found.",
  ORG_INVALID_STATUS: "Invalid organization status.",
  ORG_REOPEN_FORBIDDEN: "A closed institution cannot be reopened.",
  ORG_CLOSED: "This institution is closed and cannot have geographic assignments.",
  ORG_COUNTRY_NOT_READY:
    "Import this country's administrative subdivisions in Country Management before assigning it to an institution.",
  ORG_PROVINCES_REQUIRED: "Attach at least one province.",
  ORG_INVALID_PROVINCES: "Choose one or more provinces from the selected country.",
  ORG_INVALID_COMMUNES: "Choose only communes from the selected provinces and country.",
  ORG_PROVINCE_NOT_ATTACHED: "Attach this province to the institution first.",
};

/** Maps a database error to a safe, user-facing message (raw text is only logged). */
export function organizationErrorMessage(
  error: { code?: string; message: string },
  fallback: string
): string {
  if (error.code === "23505") return "This organization URL is already in use.";
  if (error.code === "42501") return "You are not authorized to perform this action.";
  for (const [code, message] of Object.entries(ORG_ERROR_MESSAGES)) {
    if (error.message.includes(code)) return message;
  }
  console.error("Institution operation failed:", error.code, error.message);
  return fallback;
}
