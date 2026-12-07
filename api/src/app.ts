import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import passport from "passport";
import { env } from "./env.js";
import { errorHandler, notFoundHandler } from "./middlewares/error.js";
import { hideDeletedRoom } from "./middlewares/deletedRoom.js";
import { allowedWebOrigins, rejectForeignOrigin } from "./middlewares/sameOrigin.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { usersRouter } from "./modules/users/users.routes.js";
import { membersRouter } from "./modules/members/members.routes.js";
import { roomsRouter } from "./modules/rooms/rooms.routes.js";
import { invitesRouter } from "./modules/invites/invites.routes.js";
import { drawsRouter } from "./modules/draws/draws.routes.js";
import { weightsRouter } from "./modules/weights/weights.routes.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { communitiesRouter } from "./modules/communities/communities.routes.js";
import { roomMatchesRouter, matchesRouter } from "./modules/matches/matches.routes.js";

export function createApp(): Express {
  const app = express();

  // Rate limits are keyed by req.ip, so this must point at the real client:
  // web (Vercel) forwards the client IP in x-forwarded-for and Render appends its own hop.
  app.set("trust proxy", env.TRUST_PROXY_HOPS ?? (env.NODE_ENV === "production" ? 2 : 1));

  app.use(helmet());
  app.use(
    cors({
      origin: allowedWebOrigins(),
      credentials: true,
    }),
  );
  // CSRF: refuse state-changing requests that come from another origin (see sameOrigin.ts)
  app.use(rejectForeignOrigin);
  app.use(express.json());
  app.use(cookieParser());
  app.use(passport.initialize());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", env: env.NODE_ENV });
  });

  app.use(authRouter);
  app.use(usersRouter);
  app.use("/rooms/:id", hideDeletedRoom);
  app.use(roomsRouter);
  app.use(communitiesRouter);
  app.use(adminRouter);
  app.use("/rooms", membersRouter);
  app.use(invitesRouter);
  app.use(drawsRouter);
  app.use(weightsRouter);
  app.use("/rooms", roomMatchesRouter);
  app.use("/matches", matchesRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
