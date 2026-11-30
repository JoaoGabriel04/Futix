import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

// Origins the browser itself talks to besides this app: the API (for OAuth/links) and the
// Socket.IO server, over http(s) for polling and ws(s) for the websocket.
function backendOrigins(): string[] {
  const origins = new Set<string>();
  for (const raw of [process.env.NEXT_PUBLIC_API_URL, process.env.NEXT_PUBLIC_SOCKET_URL]) {
    if (!raw) continue;
    try {
      const { origin } = new URL(raw);
      origins.add(origin);
      origins.add(origin.replace(/^http/, "ws"));
    } catch {
      /* not a URL: ignore */
    }
  }
  return [...origins];
}

// Content-Security-Policy. Next.js injects inline bootstrap scripts, so `script-src` keeps
// 'unsafe-inline' (a nonce-based policy needs per-request rendering); the rest is locked down:
// no plugins, no framing by other sites, no <base> hijacking, forms only post to ourselves, and
// network calls only to this app and the backend. Dev also needs eval and the HMR websocket.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:", // avatars come from Cloudinary/Google/Discord
  "font-src 'self' data:",
  `connect-src 'self' ${backendOrigins().join(" ")}${isProd ? "" : " ws://localhost:* http://localhost:*"}`.trim(),
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  // HSTS only makes sense (and is only honoured) over HTTPS, i.e. in production
  ...(isProd
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  transpilePackages: ["@fut/shared"],
  // Do not advertise the framework in every response
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
