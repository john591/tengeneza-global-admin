import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export type SuperuserCheck =
  | { ok: true; supabase: SupabaseClient; user: User }
  | { ok: false; reason: "unauthenticated" | "forbidden"; supabase: SupabaseClient };

/**
 * Single entry point for "is the caller an active Global Admin?".
 * Every server action and page that touches privileged data must call this
 * first; callers map `reason` to their own user-facing message.
 */
export async function requireSuperuser(): Promise<SuperuserCheck> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return { ok: false, reason: "unauthenticated", supabase };

  const { data: isSuperuser, error: roleError } = await supabase.rpc("is_active_superuser");
  if (roleError || isSuperuser !== true) return { ok: false, reason: "forbidden", supabase };

  return { ok: true, supabase, user };
}
