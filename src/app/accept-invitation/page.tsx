import { Suspense } from "react";
import InvitationAcceptanceForm from "./invitation-acceptance-form";

type AcceptInvitationPageProps = {
  searchParams: Promise<{ invitation?: string; organizationId?: string }>;
};

export default function AcceptInvitationPage({
  searchParams,
}: AcceptInvitationPageProps) {
  return (
    <Suspense fallback={<InvitationLoading />}>
      <InvitationPageContent searchParams={searchParams} />
    </Suspense>
  );
}

async function InvitationPageContent({
  searchParams,
}: AcceptInvitationPageProps) {
  const { invitation = "", organizationId = "" } = await searchParams;
  return (
    <InvitationAcceptanceForm
      invitationId={invitation}
      organizationId={organizationId}
    />
  );
}

function InvitationLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-5 py-12">
      <section
        role="status"
        aria-live="polite"
        className="w-full max-w-lg rounded-2xl bg-white p-7 shadow-2xl sm:p-9"
      >
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-700">
          Tengeneza Organization Portal
        </p>
        <h1 className="mt-3 text-2xl font-bold text-slate-900">
          Accept your invitation
        </h1>
        <p className="mt-5 text-sm text-slate-600">
          Verifying your invitation link...
        </p>
      </section>
    </main>
  );
}
