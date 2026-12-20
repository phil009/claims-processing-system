"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentActor } from "@/server/auth/session";
import { homePathFor } from "@/server/auth/page-guards";
import { getContainer } from "@/server/container";
import { logger } from "@/server/logger";
import { getSupabaseAdmin } from "@/server/supabase/admin-client";
import { createSupabaseServerClient } from "@/server/supabase/server-client";
import { loginSchema, signupSchema } from "@/lib/validation/auth";

export interface FormState {
  error?: string;
  fieldErrors?: Record<string, string[] | undefined>;
  message?: string;
}

function fieldErrors(error: z.ZodError) {
  return z.flattenError(error).fieldErrors as Record<string, string[] | undefined>;
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Same message for unknown email and wrong password: no account enumeration.
    logger.warn({ reason: error.code ?? "auth_error" }, "login failed");
    return { error: "Invalid email or password." };
  }

  const actor = await getCurrentActor();
  if (!actor) {
    // Authenticated with Supabase but no active application user (deactivated or never provisioned).
    await supabase.auth.signOut();
    return { error: "Your account is not active. Contact support." };
  }
  redirect(homePathFor(actor.role));
}

/**
 * Claimant self-registration. Creates the Supabase auth user, then our `users` row with role
 * CLAIMANT (the only role a person can give themselves). If the second step fails, the auth user is
 * deleted so the two stores never disagree.
 */
export async function signupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = signupSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const { email, password, fullName } = parsed.data;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error || !data.user) {
    logger.warn({ reason: error?.code ?? "no_user" }, "sign-up failed");
    return { error: "We could not create your account. Check your details and try again." };
  }
  // Supabase returns a user with no identities when the email is already registered (anti-enumeration).
  if (data.user.identities && data.user.identities.length === 0) {
    return { message: "Check your email to continue." };
  }

  try {
    await getContainer().repos.users.createClaimant({ id: data.user.id, email, fullName });
  } catch (err) {
    logger.error({ err, userId: data.user.id }, "provisioning failed; rolling back auth user");
    await getSupabaseAdmin().auth.admin.deleteUser(data.user.id);
    await supabase.auth.signOut();
    return { error: "We could not create your account. Please try again." };
  }

  if (!data.session) {
    // Email confirmation is enabled (production): the user signs in after confirming.
    return { message: "Check your email to confirm your account, then sign in." };
  }
  redirect("/claims");
}

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}
