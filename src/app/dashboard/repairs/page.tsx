import PageHeader from "@/components/page-header";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { requireSuperuser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import RepairReviewList, { type RepairCase } from "./repair-review-list";

const REPAIR_BUCKET = "report-photos";

function publicUrl(path: string | null, bucket: string | null) {
  if (!path) return null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Newer uploads: "<bucket>/<path>" (e.g. reports-cd/CD-KN/...); older: report-photos.
  const prefixed = path.match(/^(reports-[a-z]{2})\/(.+)$/);
  const finalBucket = bucket ?? (prefixed ? prefixed[1] : REPAIR_BUCKET);
  const finalPath = !bucket && prefixed ? prefixed[2] : path;
  return `${base}/storage/v1/object/public/${finalBucket}/${finalPath.split("/").map(encodeURIComponent).join("/")}`;
}

/** Decodes a PostGIS EWKB point (hex), as returned by PostgREST for geography. */
function decodePoint(hex: string | null | undefined): { lat: number; lng: number } | null {
  if (!hex || hex.length < 42) return null;
  try {
    const bytes = new Uint8Array(hex.match(/../g)!.map((b) => parseInt(b, 16)));
    const view = new DataView(bytes.buffer);
    const little = view.getUint8(0) === 1;
    const type = view.getUint32(1, little);
    const offset = type & 0x20000000 ? 9 : 5;
    if ((type & 0xff) !== 1) return null;
    const lng = view.getFloat64(offset, little);
    const lat = view.getFloat64(offset + 8, little);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  } catch {
    return null;
  }
}

type RepairRow = {
  id: string;
  report_id: string;
  organization_id: string;
  submitted_by: string | null;
  submitted_at: string;
  photo_path: string | null;
  note: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewed_at: string | null;
  review_note: string | null;
};

export default function RepairsPage() {
  return <RepairsContent />;
}

async function RepairsContent() {
  await connection();
  const auth = await requireSuperuser();
  if (!auth.ok) redirect(auth.reason === "unauthenticated" ? "/login" : "/dashboard");
  const admin = createAdminClient();

  const [pending, recent] = await Promise.all([
    admin.from("report_repairs").select("*").eq("status", "PENDING").order("submitted_at", { ascending: true }).limit(200),
    admin.from("report_repairs").select("*").neq("status", "PENDING").order("reviewed_at", { ascending: false }).limit(30),
  ]);
  const error = pending.error ?? recent.error;

  if (error) {
    return (
      <main className="mx-auto w-full max-w-[1500px] space-y-8">
        <PageHeader title="Repair reviews" description="Repairs declared by institutions, waiting for Tengeneza's final confirmation." />
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <h2 className="font-bold">Repair reviews are not installed yet.</h2>
          <p className="mt-2">
            Apply <code className="rounded bg-white px-1.5 py-0.5">core-platform/supabase/repair_review.sql</code> in Supabase. It creates the
            <code className="mx-1 rounded bg-white px-1.5 py-0.5">report_repairs</code> table and the <code className="rounded bg-white px-1.5 py-0.5">repair_submitted</code> status.
          </p>
          <p className="mt-2 text-xs text-amber-800">Details: {error.message}</p>
        </div>
      </main>
    );
  }

  const rows = [...((pending.data ?? []) as RepairRow[]), ...((recent.data ?? []) as RepairRow[])];
  const reportIds = [...new Set(rows.map((r) => r.report_id))];
  const orgIds = [...new Set(rows.map((r) => r.organization_id))];
  const userIds = [...new Set(rows.map((r) => r.submitted_by).filter((id): id is string => Boolean(id)))];

  const [reports, orgs, users] = await Promise.all([
    reportIds.length
      ? admin.from("reports").select("id, description, photo_path, photo_bucket, created_at, location, commune_id").in("id", reportIds)
      : Promise.resolve({ data: [] as never[] }),
    orgIds.length ? admin.from("organizations").select("id, name, slug, country_code").in("id", orgIds) : Promise.resolve({ data: [] as never[] }),
    Promise.all(userIds.map((id) => admin.auth.admin.getUserById(id))),
  ]);

  type ReportInfo = { id: string; description: string | null; photo_path: string | null; photo_bucket: string | null; created_at: string; location: string | null; commune_id: number | null };
  const reportById = new Map(((reports.data ?? []) as ReportInfo[]).map((r) => [r.id, r]));
  const communeIds = [...new Set([...reportById.values()].map((r) => r.commune_id).filter((id): id is number => id != null))];
  const communes = communeIds.length ? await admin.from("communes").select("id, nom").in("id", communeIds) : { data: [] };
  const communeById = new Map(((communes.data ?? []) as { id: number; nom: string }[]).map((c) => [c.id, c.nom]));
  const orgById = new Map(((orgs.data ?? []) as { id: string; name: string; slug: string; country_code: string | null }[]).map((o) => [o.id, o]));
  const emailById = new Map(users.map((u) => [u.data.user?.id ?? "", u.data.user?.email ?? null]));

  const toCase = (row: RepairRow): RepairCase => {
    const report = reportById.get(row.report_id);
    const point = decodePoint(report?.location);
    return {
      id: row.id,
      status: row.status,
      ref: `NP-${row.report_id.replace(/-/g, "").slice(0, 6).toUpperCase()}`,
      organization: orgById.get(row.organization_id)?.name ?? "Unknown institution",
      country: orgById.get(row.organization_id)?.country_code ?? null,
      commune: report?.commune_id != null ? communeById.get(report.commune_id) ?? null : null,
      description: report?.description ?? null,
      reportedAt: report?.created_at ?? null,
      lat: point?.lat ?? null,
      lng: point?.lng ?? null,
      before: publicUrl(report?.photo_path ?? null, report?.photo_bucket ?? null),
      after: publicUrl(row.photo_path, REPAIR_BUCKET),
      note: row.note,
      submittedAt: row.submitted_at,
      submittedBy: row.submitted_by ? emailById.get(row.submitted_by) ?? null : null,
      reviewedAt: row.reviewed_at,
      reviewNote: row.review_note,
    };
  };

  return (
    <main className="mx-auto w-full max-w-[1500px] space-y-8">
      <PageHeader
        title="Repair reviews"
        description="Institutions declare a pothole repaired with an after photo. Confirm it to archive the pothole, or send it back with a reason."
      />
      <RepairReviewList pending={((pending.data ?? []) as RepairRow[]).map(toCase)} recent={((recent.data ?? []) as RepairRow[]).map(toCase)} />
    </main>
  );
}
