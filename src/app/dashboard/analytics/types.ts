export type Counts = Record<string, number>;

export type AnalyticsSnapshot = {
  generatedAt: string;
  months: number;
  users: {
    total: number;
    confirmed: number;
    disabled: number;
    activeLast30Days: number;
    neverSignedIn: number;
    newLast30Days: number;
    newPrevious30Days: number;
  };
  globalAdmins: number;
  organizations: { total: number; newLast30Days: number; newPrevious30Days: number; byStatus: Counts };
  countries: { configured: number; withInstitutions: number };
  topCountries: { code: string; name: string; count: number }[];
  memberships: Counts;
  invitations: Counts;
  roles: { role: string; count: number }[];
  series: { month: string; organizations: number; users: number; invitations: number }[];
};

export const RANGES = [6, 12, 24] as const;
export type Range = (typeof RANGES)[number];

export function sumCounts(counts: Counts) {
  return Object.values(counts).reduce((total, value) => total + Number(value || 0), 0);
}

/** Sorted {label, count} rows from a status → count object. */
export function countRows(counts: Counts) {
  return Object.entries(counts)
    .map(([label, count]) => ({ label, count: Number(count) }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
