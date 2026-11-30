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

const MOBILE_UA = /Mobi|Android|iPhone|iPad|iPod|Windows Phone|BlackBerry|Opera Mini|IEMobile|Silk|Kindle/i;

/**
 * Best-effort "is this a computer?". The device type cannot be proven from the server: the web app
 * forwards the browser's user agent and its mobile client hint, and a phone asking for the desktop
 * site can still slip through. It keeps the admin panel to computers in normal use; the real
 * protection of the account is its password.
 */
export function isDesktopClient(headers: Record<string, string | string[] | undefined>): boolean {
  const pick = (name: string): string => {
    const v = headers[name];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  // The web app's server calls the API, so the browser's own agent arrives in x-client-user-agent
  const ua = pick("x-client-user-agent") || pick("user-agent");
  if (!ua) return false;
  if (pick("x-client-mobile") === "?1") return false;
  return !MOBILE_UA.test(ua);
}

/** Admin routes are for computers only (see isDesktopClient). Put after requireAdmin so non-admins still get 404. */
export function requireDesktop(req: Request, _res: Response, next: NextFunction): void {
  if (isDesktopClient(req.headers)) {
    next();
    return;
  }
  const error = new Error("O painel do admin só funciona em computador.") as Error & { status: number; code: string };
  error.status = 403;
  error.code = "DESKTOP_ONLY";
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
