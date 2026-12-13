import "server-only";

import { createClient } from "@supabase/supabase-js";

/**
 * Service-role client. Pass the acting Global Admin's user id so database audit
 * triggers can attribute the write (service-role requests carry no auth.uid()).
 * The header is only trusted by the trigger when the JWT role is service_role.
 */
export function createAdminClient(actorUserId?: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing Supabase admin environment variables.");
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: actorUserId ? { headers: { "x-admin-actor": actorUserId } } : undefined,
  });
}
