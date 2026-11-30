import crypto from "node:crypto";
import type { Request } from "express";
import { env } from "../env.js";

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/**
 * The address rate limits are keyed by.
 *
 * `x-forwarded-for` is client-controlled: anybody who can reach the API directly can send a
 * made-up value and get a fresh bucket on every request, which makes the brute-force limits
 * (login 5/15min, join, invite, register) meaningless. So when WEB_PROXY_SECRET is configured:
 *  - the web app, which knows the secret, sends the real client address in `x-client-ip`
 *    together with `x-web-proxy-secret`, and that value is used;
 *  - everything else (direct calls, forged headers) is keyed by the TCP peer address and never
 *    by anything the caller wrote.
 * Without the secret (local development) the previous behaviour applies: Express' `req.ip`.
 */
export function clientIp(req: Request): string {
  const secret = env.WEB_PROXY_SECRET;
  if (!secret) return req.ip ?? "unknown";

  const provided = req.headers["x-web-proxy-secret"];
  const forwarded = req.headers["x-client-ip"];
  if (
    typeof provided === "string" &&
    safeEqual(provided, secret) &&
    typeof forwarded === "string" &&
    forwarded.length > 0 &&
    forwarded.length <= 64
  ) {
    return forwarded;
  }

  return req.socket.remoteAddress ?? "unknown";
}
