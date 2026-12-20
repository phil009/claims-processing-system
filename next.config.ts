import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

/**
 * Content Security Policy. Documents are only ever shown through short-lived signed Supabase URLs,
 * so Supabase is the only external origin allowed for images, frames and fetches.
 * 'unsafe-inline' for scripts is needed by Next.js hydration without nonces; moving to a
 * nonce-based CSP in the proxy is a documented follow-up.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabaseUrl}`,
  `connect-src 'self' ${supabaseUrl}`,
  `frame-src 'self' ${supabaseUrl}`,
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
  // Cache Components is deliberately OFF: every page here is per-user and holds personal data, so
  // all rendering is dynamic and nothing user-specific can land in a shared cache.
  poweredByHeader: false,
  experimental: {
    // Bodies are buffered (and silently cut off) at 10 MB by default. An upload can hold three 5 MB
    // files; the route wrapper rejects anything over 16 MB.
    proxyClientMaxBodySize: "17mb",
  },
  serverExternalPackages: ["pino"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
