import { Router, type IRouter, type RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import { clientIp } from "../../lib/clientIp.js";
import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import DiscordStrategy from "passport-discord";
import { env } from "../../env.js";
import { requireAuth } from "../../middlewares/auth.js";
import { signAccess, signRefresh, verifyLink, signOAuthState, verifyOAuthState, verifyToken, signLinkInit, verifyLinkInit, signSocketToken } from "../../lib/jwt.js";
import { upsertUser, linkOAuthIdentity, EmailInUseOtherMethodError } from "./auth.service.js";
import { handleLogin, handleLogout, handleOAuthCallback, handleRefresh, handleRegister } from "./auth.controller.js";
import { prisma } from "../../lib/prisma.js";

// ── Passport strategies ──────────────────────────────────────────────────────

passport.use(
  new GoogleStrategy(
    {
      clientID: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      callbackURL: `${env.API_URL}/auth/google/callback`,
      passReqToCallback: true,
    },
    (req, _accessToken, _refreshToken, profile, done) => {
      const email = profile.emails?.[0]?.value;
      const avatarUrl = profile.photos?.[0]?.value;

      // Link mode: attach provider identity to an existing authenticated user
      if (req.linkUserId !== undefined) {
        linkOAuthIdentity(req.linkUserId, "GOOGLE", profile.id, {
          name: profile.displayName,
          ...(email !== undefined && { email }),
          ...(avatarUrl !== undefined && { avatarUrl }),
        })
          .then(() => done(null, { user: { id: req.linkUserId as string } as import("@prisma/client").User, isNew: false, linked: true, provider: "GOOGLE" } as unknown as Express.User))
          .catch((err: unknown) => {
            if (err instanceof EmailInUseOtherMethodError) {
              done(null, { errorCode: err.code } as unknown as Express.User);
              return;
            }
            done(err as Error);
          });
        return;
      }

      upsertUser("GOOGLE", profile.id, {
        name: profile.displayName,
        ...(email !== undefined && { email }),
        ...(avatarUrl !== undefined && { avatarUrl }),
      })
        .then((result) => done(null, result))
        .catch((err: unknown) => {
          if (err instanceof EmailInUseOtherMethodError) {
            done(null, { errorCode: err.code } as unknown as Express.User);
            return;
          }
          done(err as Error);
        });
    },
  ),
);

passport.use(
  new DiscordStrategy(
    {
      clientID: env.DISCORD_CLIENT_ID,
      clientSecret: env.DISCORD_CLIENT_SECRET,
      callbackURL: `${env.API_URL}/auth/discord/callback`,
      scope: ["identify", "email"],
      passReqToCallback: true,
    },
    (req, _accessToken, _refreshToken, profile, done) => {
      const avatar = profile.avatar;
      const avatarUrl =
        avatar !== null && avatar !== undefined && avatar.length > 0
          ? `https://cdn.discordapp.com/avatars/${profile.id}/${avatar}.png`
          : undefined;

      const email = profile.email ?? undefined;

      // Link mode: attach provider identity to an existing authenticated user
      if (req.linkUserId !== undefined) {
        linkOAuthIdentity(req.linkUserId, "DISCORD", profile.id, {
          name: profile.username,
          ...(email !== undefined && { email }),
          ...(avatarUrl !== undefined && { avatarUrl }),
        })
          .then(() => done(null, { user: { id: req.linkUserId as string } as import("@prisma/client").User, isNew: false, linked: true, provider: "DISCORD" } as unknown as Express.User))
          .catch((err: unknown) => {
            if (err instanceof EmailInUseOtherMethodError) {
              done(null, { errorCode: err.code } as unknown as Express.User);
              return;
            }
            done(err as Error);
          });
        return;
      }

      upsertUser("DISCORD", profile.id, {
        name: profile.username,
        ...(email !== undefined && { email }),
        ...(avatarUrl !== undefined && { avatarUrl }),
      })
        .then((result) => done(null, result))
        .catch((err: unknown) => {
          if (err instanceof EmailInUseOtherMethodError) {
            done(null, { errorCode: err.code } as unknown as Express.User);
            return;
          }
          done(err as Error);
        });
    },
  ),
);

// ── Rate limiter ─────────────────────────────────────────────────────────────
// Only applied to OAuth initiation routes — prevents bot-triggered auth loops.
// /auth/refresh and /auth/logout are excluded: refresh is called automatically
// by the client on token expiry, so rate-limiting it would break normal usage.

const oauthInitLimiter = rateLimit({
  keyGenerator: (req) => clientIp(req),
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Muitas tentativas. Aguarde e tente novamente." } },
});

// Rate limiter specific to POST /auth/login.
// Key is IP + normalised email to prevent credential stuffing.
const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => {
    // body.email is attacker-controlled: an array/object here used to crash the limiter (500)
    const rawEmail: unknown = req.body?.email;
    const email = typeof rawEmail === "string" ? rawEmail.toLowerCase().trim() : "";
    const ip = clientIp(req);
    return `${ip}:${email}`;
  },
  handler: (_req, res) => {
    res
      .status(429)
      .json({ error: "RATE_LIMIT_EXCEEDED", message: "Muitas tentativas. Tente novamente em 15 minutos" });
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// ── Link pre-middleware ───────────────────────────────────────────────────────
// Decodes the OAuth state JWT (set during initiation in link mode) and attaches
// req.linkUserId so the passport strategy callback can route accordingly.

const decodeLinkState: RequestHandler = (req, _res, next) => {
  const stateRaw = req.query["state"];
  if (typeof stateRaw === "string" && stateRaw.length > 0) {
    try {
      const { userId } = verifyOAuthState(stateRaw);
      req.linkUserId = userId;
    } catch {
      // Invalid / expired state — treat as a normal (non-link) callback
    }
  }
  next();
};

// ── Router ───────────────────────────────────────────────────────────────────

const router: IRouter = Router();

// ── Email + password routes ──────────────────────────────────────────────────

// Registration answers "e-mail already in use" (409), which lets a script probe which e-mails
// have an account. Hiding it is not possible while sign-up logs straight in (no e-mail
// confirmation step), so the probing speed is capped instead. The limit is per IP and sized so a
// whole team signing up from the same Wi-Fi does not hit it.
const registerRateLimiter = rateLimit({
  keyGenerator: (req) => clientIp(req),
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Muitas tentativas. Aguarde e tente novamente." } },
});

router.post("/auth/register", registerRateLimiter, (req, res, next) => {
  handleRegister(req, res).catch(next);
});

router.post("/auth/login", loginRateLimiter, (req, res, next) => {
  handleLogin(req, res).catch(next);
});

// ── OAuth routes ─────────────────────────────────────────────────────────────

router.get("/auth/google", oauthInitLimiter, (req, res, next) => {
  const isLink = req.query["link"] === "1";
  if (isLink) {
    const t = req.query["t"];
    if (typeof t !== "string" || t.length === 0) {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Não autenticado." } });
      return;
    }
    let userId: string;
    try {
      ({ userId } = verifyLinkInit(t));
    } catch {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Token inválido ou expirado." } });
      return;
    }
    const state = signOAuthState(userId, "google");
    passport.authenticate("google", { session: false, scope: ["profile", "email"], state })(req, res, next);
    return;
  }
  passport.authenticate("google", { session: false, scope: ["profile", "email"] })(req, res, next);
});

router.get(
  "/auth/google/callback",
  oauthInitLimiter,
  decodeLinkState,
  passport.authenticate("google", {
    session: false,
    failureRedirect: `${env.WEB_URL}/entrar`,
  }),
  handleOAuthCallback,
);

router.get("/auth/discord", oauthInitLimiter, (req, res, next) => {
  const isLink = req.query["link"] === "1";
  if (isLink) {
    const t = req.query["t"];
    if (typeof t !== "string" || t.length === 0) {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Não autenticado." } });
      return;
    }
    let userId: string;
    try {
      ({ userId } = verifyLinkInit(t));
    } catch {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Token inválido ou expirado." } });
      return;
    }
    const state = signOAuthState(userId, "discord");
    passport.authenticate("discord", { session: false, state })(req, res, next);
    return;
  }
  passport.authenticate("discord", { session: false })(req, res, next);
});

router.get(
  "/auth/discord/callback",
  oauthInitLimiter,
  decodeLinkState,
  passport.authenticate("discord", {
    session: false,
    failureRedirect: `${env.WEB_URL}/entrar`,
  }),
  handleOAuthCallback,
);

router.get("/auth/exchange", (req, res) => {
  const t = req.query["t"];
  if (typeof t !== "string" || t.length === 0) {
    res.status(400).json({ error: { code: "BAD_REQUEST", message: "Token ausente." } });
    return;
  }
  let userId: string;
  let isNew: boolean;
  try {
    ({ userId, isNew } = verifyLink(t));
  } catch {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Link inválido ou expirado." } });
    return;
  }
  prisma.user
    .findUnique({ where: { id: userId }, select: { sessionVersion: true } })
    .then((user) => {
      if (user === null) {
        res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Link inválido ou expirado." } });
        return;
      }
      const accessToken = signAccess(userId, user.sessionVersion);
      const refreshToken = signRefresh(userId, user.sessionVersion);
      res.json({ accessToken, refreshToken, isNew });
    })
    .catch(() => {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Link inválido ou expirado." } });
    });
});

// Emite um token link-init de curta duração (5 min) para que o front-end
// possa iniciar o fluxo OAuth de vínculo sem expor o access_token na URL.
router.get("/auth/link-token", requireAuth, (req, res) => {
  const linkToken = signLinkInit(req.userId);
  res.json({ linkToken });
});

router.get("/auth/socket-token", requireAuth, (req, res) => {
  const socketToken = signSocketToken(req.userId);
  res.json({ token: socketToken });
});

router.post("/auth/refresh", handleRefresh);
// No requireAuth: an expired access token must not stop someone from logging out (the
// handler identifies the user by the access OR refresh cookie and revokes the session).
router.post("/auth/logout", (req, res, next) => {
  handleLogout(req, res).catch(next);
});

export { router as authRouter };
