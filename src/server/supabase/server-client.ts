import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { serverEnv } from "../env";

/**
 * Per-request Supabase client bound to the caller's auth cookies (publishable key, so it has only
 * the caller's own privileges). Create a new one per request: the library relies on that to attach
 * no-store cache headers to responses that set auth cookies.
 */
export async function createSupabaseServerClient() {
  // Read cookies first: this marks the render as request-time before anything else runs.
  const cookieStore = await cookies();
  const env = serverEnv();

  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component, where cookies are read-only. The proxy refreshes the
          // session on every request, so a skipped write here is safe.
        }
      },
    },
  });
}
