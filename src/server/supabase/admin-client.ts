import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "../env";

let adminClient: SupabaseClient | undefined;

/**
 * Service-role client. Bypasses Supabase RLS, so it is only ever used server-side, after our own
 * authorization checks, for: signing storage URLs, uploading to the private bucket, and user
 * administration (seed, sign-up rollback). Never exposed to the browser.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (!adminClient) {
    const env = serverEnv();
    adminClient = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return adminClient;
}
