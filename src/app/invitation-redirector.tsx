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
    if (fragment.get("type") !== "invite") {
      router.replace("/login");
      return;
    }

    setStatus("invitation");
    const supabase = createClient();

    let redirected = false;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const organizationId = session?.user.user_metadata?.organization_id;
      if (redirected || typeof organizationId !== "string") return;

      redirected = true;
      router.replace(
        `/accept-invitation?organizationId=${encodeURIComponent(organizationId)}`
      );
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
