// Where to send somebody after they log in. A visitor who opens a link (a shared room, an invite)
// is bounced to the login page by the middleware; without remembering the destination they ended
// up on /inicio and lost the link. The destination travels in a short-lived cookie so it works
// for e-mail login, sign-up and the Google/Discord redirect alike.

export const NEXT_COOKIE = "futix_next";
const NEXT_COOKIE_MAX_AGE_S = 10 * 60;

// Pages that make no sense as a destination (they would loop or leak the auth flow)
const BLOCKED_PREFIXES = ["/entrar", "/cadastro", "/api", "/auth", "/_next"];

/**
 * Accepts only a same-site relative path. Anything else (absolute URLs, `//evil.com`,
 * backslashes, control characters, auth pages) is rejected, so the cookie can never turn the login
 * into an open redirect.
 */
export function safeNextPath(value: string | null | undefined): string | null {
  // `value` is the plain path (already decoded: Next's cookie API and consumeNextPath decode once)
  if (!value) return null;
  if (value.length > 300) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  if (value.includes("\\") || /[\u0000-\u001f]/.test(value)) return null;
  if (value === "/" || value === "/inicio") return null; // nothing to remember
  if (BLOCKED_PREFIXES.some((p) => value === p || value.startsWith(`${p}/`) || value.startsWith(`${p}?`))) {
    return null;
  }
  return value;
}

export function nextCookieAttributes(): { maxAge: number; path: string; sameSite: "lax" } {
  return { maxAge: NEXT_COOKIE_MAX_AGE_S, path: "/", sameSite: "lax" };
}

/** Browser side: the remembered destination, removed so it is used once. */
export function consumeNextPath(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${NEXT_COOKIE}=`));
  if (!match) return null;
  document.cookie = `${NEXT_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
  try {
    return safeNextPath(decodeURIComponent(match.slice(NEXT_COOKIE.length + 1)));
  } catch {
    return null;
  }
}
