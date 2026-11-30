import type { NextRequest } from "next/server";

/**
 * The browser never talks to the API directly: every call goes through a Next route
 * handler, so the API only ever sees the web server as the caller. Without help, all
 * users would share one IP and therefore one rate-limit bucket (5 logins / 10 join
 * requests per 15 min for the *whole app*).
 *
 * This resolves the real client IP so the route handlers can forward it in
 * `x-forwarded-for`; the API then keys its rate limits by it (see `trust proxy` in
 * api/src/app.ts).
 *
 * On Vercel, `x-vercel-forwarded-for` / `x-real-ip` are set by the platform and cannot
 * be spoofed by the client, so they win. The plain `x-forwarded-for` fallback only
 * matters in local development.
 */
export function getClientIp(request: NextRequest): string | null {
  const trusted =
    request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-real-ip");
  if (trusted) return trusted.split(",")[0]?.trim() || null;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || null;

  return null;
}

/** Header fragment to spread into the `fetch` headers of a route handler. */
export function forwardedForHeader(request: NextRequest): Record<string, string> {
  const ip = getClientIp(request);
  return ip ? { "x-forwarded-for": ip } : {};
}
