"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function InvitationRedirector() {
  const router = useRouter();
  const [status, setStatus] = useState<"redirecting" | "invitation">(
    "redirecting"
  );

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const linkType = fragment.get("type");
    if (linkType !== "invite" && linkType !== "magiclink") {
      router.replace("/login");
      return;
    }

    setStatus("invitation");
    const supabase = createClient();
    const query = new URLSearchParams(window.location.search);
    const invitationId = query.get("invitation");
    const linkedOrganizationId = query.get("organizationId");

    let redirected = false;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const metadataOrganizationId = session?.user.user_metadata?.organization_id;
      const organizationId = linkedOrganizationId ?? metadataOrganizationId;
      if (redirected || typeof organizationId !== "string") return;

      redirected = true;
      const params = new URLSearchParams({ organizationId });
      if (invitationId) params.set("invitation", invitationId);
      router.replace(`/accept-invitation?${params.toString()}`);
    });

    return () => subscription.unsubscribe();
  }, [router]);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-white">
      <div role="status" className="flex items-center gap-3 text-sm font-medium text-slate-700">
        <LoaderCircle className="animate-spin text-teal-700" size={22} />
          {status === "invitation"
            ? "Opening your invitation..."
            : "Opening Global Admin..."}
      </div>
    </div>
  );
}
