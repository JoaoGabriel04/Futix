import type { NextFunction, Request, Response } from "express";
import { env } from "../env.js";

/** Futix administrators: user ids in ADMIN_USER_IDS (comma separated). Changing the list takes a deploy. */
function adminIds(): Set<string> {
  return new Set(
    (env.ADMIN_USER_IDS ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

export function isAdminUser(userId: string | undefined): boolean {
  return !!userId && adminIds().has(userId);
}

/**
 * Gate for every /admin route (use after requireAuth). Anyone else gets the same 404 as an unknown
 * route, so the area is not even confirmed to exist. Admins are identified by user id, never by
 * e-mail: an e-mail from a password sign-up is not verified and could be claimed by anybody.
 */
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (isAdminUser(req.userId)) {
    next();
    return;
  }
  const error = new Error(`Rota não encontrada: ${req.method} ${req.path}`) as Error & { status: number; code: string };
  error.status = 404;
  error.code = "NOT_FOUND";
  next(error);
}
