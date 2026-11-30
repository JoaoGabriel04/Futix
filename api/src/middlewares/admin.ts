import type { NextFunction, Request, Response } from "express";

/**
 * Gate for every /admin route (use after requireAuth, which reads `isAdmin` from the database on every
 * request, so revoking the account takes effect at once). Anyone else gets the same 404 as an unknown
 * route: the area is not even confirmed to exist.
 */
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (req.isAdmin === true) {
    next();
    return;
  }
  const error = new Error(`Rota não encontrada: ${req.method} ${req.path}`) as Error & { status: number; code: string };
  error.status = 404;
  error.code = "NOT_FOUND";
  next(error);
}

/**
 * The administrator account is not a player: it must not create or join rooms and communities.
 * Put this on routes meant for players (after requireAuth).
 */
export function blockAdminAccount(req: Request, _res: Response, next: NextFunction): void {
  if (req.isAdmin === true) {
    const error = new Error("A conta de administrador não participa de salas nem de comunidades.") as Error & {
      status: number;
      code: string;
    };
    error.status = 403;
    error.code = "ADMIN_ACCOUNT_RESTRICTED";
    next(error);
    return;
  }
  next();
}
