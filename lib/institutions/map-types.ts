export type OrganizationStatus = "PENDING" | "ACTIVE" | "SUSPENDED" | "CLOSED";

export type LocationSource = "exact" | "commune" | "province" | "country";

export type InstitutionMarker = {
  id: string;
  name: string;
  countryName: string;
  status: string;
  latitude: number;
  longitude: number;
  locationSource: LocationSource;
};

export type CoverageArea = {
  id: string;
  name: string;
  countryName: string;
  kind: "province" | "commune";
  geometry: unknown;
};

/** Status colours shared by the map markers and its legend. */
export const STATUS_COLORS: Record<string, string> = {
  ACTIVE: "#00A86B",
  PENDING: "#0284C7",
  SUSPENDED: "#EA580C",
  CLOSED: "#64748B",
};
export const FALLBACK_STATUS_COLOR = "#64748B";
