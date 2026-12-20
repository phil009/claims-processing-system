import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Runs before every page and API request. Two jobs only:
 *   1. Refresh the Supabase session so auth cookies stay valid.
 *   2. UX: send signed-out visitors on app pages to /login.
 *
 * It is NOT the authorization layer. Role and claim-scope checks happen in the route wrapper and the
 * service layer, so a request that reaches a handler by any path is still checked.
 */
const PROTECTED_PAGE_PREFIXES = ["/claims", "/officer", "/admin", "/notifications"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
          for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
        },
      },
    },
  );

  // Must run immediately after creating the client: it refreshes an expired access token.
  const { data } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isProtectedPage = PROTECTED_PAGE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!data.user && isProtectedPage) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    // Everything except static assets and the payment webhook (server-to-server, no cookies).
    "/((?!_next/static|_next/image|favicon.ico|api/webhooks|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
