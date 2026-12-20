import "server-only";
import { cache } from "react";
import type { UserActor } from "../domain/actor";
import { getContainer } from "../container";
import { createSupabaseServerClient } from "../supabase/server-client";

/**
 * Resolves the caller to an application actor, or null.
 *
 * 1. Supabase verifies the session (`getUser` asks the auth server, so revoked sessions fail —
 *    unlike decoding the cookie locally).
 * 2. The role comes from OUR `users` table, not from the token or user metadata, so a user cannot
 *    grant themselves a role.
 * 3. Deactivated users are treated as signed out.
 *
 * Wrapped in React `cache` so a page and its components share one lookup per request.
 */
export const getCurrentActor = cache(async (): Promise<UserActor | null> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  const user = await getContainer().repos.users.findById(data.user.id);
  if (!user || !user.isActive) return null;

  return { kind: "user", id: user.id, role: user.role, email: user.email, fullName: user.fullName };
});
