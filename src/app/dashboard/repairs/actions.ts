"use server";

import { revalidatePath } from "next/cache";
import { requireSuperuser } from "@/lib/auth";
import { recordAuditEvent } from "@/lib/audit";
import { createAdminClient } from "@/lib/supabase/admin";

export type ReviewResult = { ok: true } | { ok: false; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Final review of a repair declared by an institution. Approving archives the
 * pothole (status "repaired"); rejecting sends it back to "in_progress" with a reason.
 */
export async function reviewRepair(repairId: string, decision: "approve" | "reject", note?: string): Promise<ReviewResult> {
  const auth = await requireSuperuser();
  if (!auth.ok) return { ok: false, message: auth.reason === "unauthenticated" ? "Your session has expired." : "Superuser permission is required." };
  if (!UUID.test(repairId)) return { ok: false, message: "Invalid repair." };
  const reason = note?.trim().slice(0, 1000) ?? "";
  if (decision === "reject" && !reason) return { ok: false, message: "Explain to the institution why the repair is refused." };

  const admin = createAdminClient(auth.user.id);
  const now = new Date().toISOString();

  // Only a pending repair can be decided (protects against two reviewers at once).
  const { data: repair, error } = await admin
    .from("report_repairs")
    .update({
      status: decision === "approve" ? "APPROVED" : "REJECTED",
      reviewed_by: auth.user.id,
      reviewed_at: now,
      review_note: reason || null,
    })
    .eq("id", repairId)
    .eq("status", "PENDING")
    .select("id, report_id, organization_id")
    .maybeSingle();
  if (error) return { ok: false, message: "The review could not be saved." };
  if (!repair) return { ok: false, message: "This repair was already reviewed." };

  const { error: reportError } = await admin
    .from("reports")
    .update(decision === "approve" ? { status: "repaired", repaired_at: now } : { status: "in_progress" })
    .eq("id", repair.report_id);
  if (reportError) {
    // Put the repair back in the queue so nothing is half done.
    await admin.from("report_repairs").update({ status: "PENDING", reviewed_by: null, reviewed_at: null, review_note: null }).eq("id", repair.id);
    return { ok: false, message: "The pothole status could not be updated." };
  }

  await recordAuditEvent({
    actorUserId: auth.user.id,
    action: "UPDATE",
    tableSchema: "public",
    tableName: "report_repairs",
    recordKey: { id: repair.id },
    oldData: { status: "PENDING" },
    newData: { status: decision === "approve" ? "APPROVED" : "REJECTED", report_id: repair.report_id, review_note: reason || null },
  });

  revalidatePath("/dashboard/repairs");
  return { ok: true };
}
