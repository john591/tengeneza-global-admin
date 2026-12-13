"use server";

import { requireSuperuser } from "@/lib/auth";
import { isUuid } from "@/lib/institutions/validation";
import { getInstitutionCoverage } from "@/lib/institutions/map-data";
import type { CoverageArea } from "@/lib/institutions/map-types";

const MAX_INSTITUTIONS_PER_REQUEST = 50;

/** Loads province/commune polygons for institutions, on demand. */
export async function loadInstitutionCoverage(
  organizationIds: string[]
): Promise<
  | { success: true; coverage: Record<string, CoverageArea[]> }
  | { success: false; message: string }
> {
  const auth = await requireSuperuser();
  if (!auth.ok) return { success: false, message: "Superuser access is required." };

  const ids = [...new Set((organizationIds ?? []).filter(isUuid))].slice(0, MAX_INSTITUTIONS_PER_REQUEST);
  if (ids.length === 0) return { success: true, coverage: {} };

  try {
    return { success: true, coverage: await getInstitutionCoverage(ids) };
  } catch (error) {
    console.error("Institution coverage failed:", error);
    return { success: false, message: "Could not load coverage areas." };
  }
}
