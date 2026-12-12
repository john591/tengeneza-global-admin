"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type UserActionResult = { success: boolean; message: string };

async function authorizeSuperuser() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return { userId: null, error: "Your session has expired. Please sign in again." };

  const { data: isSuperuser, error: roleError } = await supabase.rpc("is_active_superuser");
  if (roleError || isSuperuser !== true) {
    return { userId: null, error: "Access denied. Superuser permission is required." };
  }
  return { userId: user.id, error: null };
}

function validUserId(id: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export async function updatePlatformUser(input: {
  id: string;
  fullName: string;
  email: string;
}): Promise<UserActionResult> {
  const authorization = await authorizeSuperuser();
  if (authorization.error) return { success: false, message: authorization.error };

  const id = input.id?.trim();
  const fullName = input.fullName?.trim();
  const email = input.email?.trim().toLowerCase();
  if (!id || !validUserId(id) || !fullName || fullName.length > 150 ||
      !email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, message: "Enter a valid name and email address." };
  }

  const admin = createAdminClient();
  const { data: existing, error: lookupError } = await admin.auth.admin.getUserById(id);
  if (lookupError || !existing.user) {
    return { success: false, message: "The user could not be found." };
  }

  const { error } = await admin.auth.admin.updateUserById(id, {
    email,
    email_confirm: email === existing.user.email?.toLowerCase()
      ? Boolean(existing.user.email_confirmed_at)
      : false,
    user_metadata: {
      ...(existing.user.user_metadata ?? {}),
      full_name: fullName,
    },
  });
  if (error) return { success: false, message: error.message };

  revalidatePath("/dashboard/users");
  return { success: true, message: "User details updated." };
}

export async function deletePlatformUser(id: string, confirmation: string): Promise<UserActionResult> {
  const authorization = await authorizeSuperuser();
  if (authorization.error) return { success: false, message: authorization.error };
  const userId = id?.trim();
  if (!userId || !validUserId(userId)) {
    return { success: false, message: "Select a valid user." };
  }
  if (confirmation !== "DELETE") {
    return { success: false, message: "Type DELETE to confirm account removal." };
  }
  if (userId === authorization.userId) {
    return { success: false, message: "You cannot delete the account you are currently using." };
  }

  const { error } = await createAdminClient().auth.admin.deleteUser(userId);
  if (error) return { success: false, message: error.message };

  revalidatePath("/dashboard/users");
  return { success: true, message: "User account deleted." };
}
