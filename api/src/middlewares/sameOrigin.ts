import type { NextFunction, Request, Response } from "express";
import { env } from "../env.js";

export function requireSameOrigin(req: Request, _res: Response, next: NextFunction): void {
  const origin = req.headers["origin"];
  const referer = req.headers["referer"];

  const isDev = env.NODE_ENV !== "production";

  const originMatch = origin === env.WEB_URL;
  const refererMatch = isDev && typeof referer === "string" && referer.startsWith(env.WEB_URL);

  if (originMatch || refererMatch) {
    next();
    return;
  }

  const error = new Error("Acesso negado.") as Error & { status: number; code: string };
  error.status = 403;
  error.code = "FORBIDDEN";
  next(error);
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Global CSRF guard for every request that changes data.
 *
 * The session cookies are SameSite=None (web and API live on different domains), so the browser
 * attaches them to cross-site requests too. Browsers always send an `Origin` header on cross-site
 * POST/PUT/PATCH/DELETE, so any state-changing request that declares an origin other than our
 * web app is refused here, before reaching a route (previously only a handful of routes checked).
 * A request WITHOUT an Origin cannot come from a cross-site browser page (server-to-server calls
 * from the web app, scripts) and is let through: it has no ambient cookie authority to abuse.
 */
export function rejectForeignOrigin(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = req.headers["origin"];
  if (origin === undefined || origin === env.WEB_URL) {
    next();
    return;
  }

  const error = new Error("Origem não permitida.") as Error & { status: number; code: string };
  error.status = 403;
  error.code = "FORBIDDEN_ORIGIN";
  next(error);
}
