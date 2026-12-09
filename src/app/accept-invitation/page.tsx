import InvitationAcceptanceForm from "./invitation-acceptance-form";

export default async function AcceptInvitationPage({
  searchParams,
}: {
  searchParams: Promise<{ invitation?: string; organizationId?: string }>;
}) {
  const { invitation = "", organizationId = "" } = await searchParams;
  return (
    <InvitationAcceptanceForm
      invitationId={invitation}
      organizationId={organizationId}
    />
  );
}
