import type { NextFunction, Request, Response } from "express";
import { getTwoFactorState } from "../modules/admin/adminSecurity.js";

/**
 * Two-factor authentication is mandatory for the administrator: until it is enrolled, every admin
 * route except /admin/me and the enrolment routes answers 403 TWO_FACTOR_REQUIRED, and the panel shows
 * only the enrolment screen. Put after requireAdmin.
 */
export async function requireAdminTwoFactor(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    if (await getTwoFactorState(req.userId)) {
      next();
      return;
    }
    const error = new Error("Ative a verificação em duas etapas para usar o painel.") as Error & { status: number; code: string };
    error.status = 403;
    error.code = "TWO_FACTOR_REQUIRED";
    next(error);
  } catch (err) {
    next(err);
  }
}
