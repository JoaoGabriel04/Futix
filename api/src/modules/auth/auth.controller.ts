import type { Request, Response } from "express";
import { env } from "../../env.js";
import { signAccess, signLink, signRefresh, verifyToken } from "../../lib/jwt.js";
import { registerSchema, loginSchema } from "./auth.schema.js";
import { registerWithEmail } from "./auth.service.js";
import { loginWithSecondFactor } from "../admin/adminLogin.js";
import { prisma } from "../../lib/prisma.js";

export async function handleRegister(req: Request, res: Response): Promise<void> {
  const body = registerSchema.parse(req.body);
  const user = await registerWithEmail(body.name, body.email, body.password);
  const accessToken = signAccess(user.id, user.sessionVersion);
  const refreshToken = signRefresh(user.id, user.sessionVersion);
  res.status(201).json({ user, accessToken, refreshToken });
}

export async function handleLogin(req: Request, res: Response): Promise<void> {
  const body = loginSchema.parse(req.body);
  const user = await loginWithSecondFactor(body.email, body.password, body.totp);
  const accessToken = signAccess(user.id, user.sessionVersion);
  const refreshToken = signRefresh(user.id, user.sessionVersion);
  res.json({ user, accessToken, refreshToken });
}

export function handleOAuthCallback(req: Request, res: Response): void {
  const passportUser = req.user as
    | { user: { id: string }; isNew: boolean; linked?: boolean; provider?: string }
    | { errorCode: string }
    | undefined;

  if (!passportUser) {
    res.redirect(`${env.WEB_URL}/entrar`);
    return;
  }

  // EMAIL_IN_USE_OTHER_METHOD — email belongs to an existing account
  if ("errorCode" in passportUser) {
    res.redirect(`${env.WEB_URL}/entrar?error=${passportUser.errorCode}`);
    return;
  }

  // Link mode — provider was connected to an existing account
  if (passportUser.linked === true) {
    const providerName = (passportUser.provider ?? "").toLowerCase();
    res.redirect(`${env.WEB_URL}/perfil?linked=${providerName}`);
    return;
  }

  const { user, isNew } = passportUser;
  const linkToken = signLink(user.id, isNew);
  res.redirect(`${env.WEB_URL}/auth/callback?t=${linkToken}`);
}

export function handleRefresh(req: Request, res: Response): void {
  const refreshToken: unknown = req.cookies["refresh_token"];

  if (typeof refreshToken !== "string" || refreshToken.length === 0) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Sessão expirada." } });
    return;
  }

  let userId: string;
  let tokenVersion: number | undefined;
  try {
    ({ userId, sessionVersion: tokenVersion } = verifyToken(refreshToken, "refresh"));
  } catch {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Sessão expirada." } });
    return;
  }

  prisma.user
    .findUnique({ where: { id: userId }, select: { sessionVersion: true } })
    .then((user) => {
      if (user === null) {
        res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Sessão expirada." } });
        return;
      }
      // A refresh token issued before the last password change carries an older session
      // version: refuse it, otherwise a stolen refresh token would outlive the password change.
      if (tokenVersion !== user.sessionVersion) {
        res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Sessão expirada." } });
        return;
      }
      const accessToken = signAccess(userId, user.sessionVersion);
      const newRefreshToken = signRefresh(userId, user.sessionVersion);
      res.json({ accessToken, refreshToken: newRefreshToken });
    })
    .catch(() => {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Sessão expirada." } });
    });
}

// userId of a still-valid session token of the given type, or null (never throws).
function sessionUserId(token: unknown, type: "access" | "refresh"): string | null {
  if (typeof token !== "string" || token.length === 0) return null;
  try {
    return verifyToken(token, type).userId;
  } catch {
    return null;
  }
}

/**
 * Logout revokes the session on the SERVER: bumping the user's sessionVersion invalidates every
 * access and refresh token issued so far (they all carry the old version). Cleaning the cookies
 * alone left a stolen refresh token valid for 30 days. The user is identified by the access
 * token or, when that already expired, by the refresh token; with neither there is nothing to
 * revoke and the call still succeeds (logging out twice is harmless).
 */
export async function handleLogout(req: Request, res: Response): Promise<void> {
  const userId =
    sessionUserId(req.cookies["access_token"], "access") ??
    sessionUserId(req.cookies["refresh_token"], "refresh");

  if (userId) {
    await prisma.user
      .update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } })
      .catch(() => undefined); // user gone: nothing left to revoke
  }

  res.status(204).end();
}
