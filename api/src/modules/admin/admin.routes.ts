import { Router, type IRouter, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { requireAuth } from "../../middlewares/auth.js";
import { requireAdmin, requireDesktop } from "../../middlewares/admin.js";
import { requireSameOrigin } from "../../middlewares/sameOrigin.js";
import { getAdminCommunity, listAdminCommunities, listAuditLog, setCommunityVerified } from "./admin.service.js";
import { getAdminRoom, getAdminUser, getOverview, listAdminMatches, listAdminRooms, listAdminUsers } from "./adminData.service.js";
import { parsePage, textParam } from "./pagination.js";

function handle(fn: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

const idOf = (req: Request): string => String(req.params["id"]);
const q = (req: Request): Record<string, unknown> => req.query as Record<string, unknown>;

const router: IRouter = Router();
// Order matters: authenticate, hide the whole area from non-admins (404), then computers only, then
// (writes) the CSRF guard. Every future admin action is a `write` route that records an audit entry.
const read = [requireAuth, requireAdmin, requireDesktop] as const;
const write = [requireAuth, requireAdmin, requireDesktop, requireSameOrigin] as const;

// 200 only for the admin (any device): the web app uses it to decide what to show
router.get("/admin/me", requireAuth, requireAdmin, (_req: Request, res: Response) => {
  res.json({ admin: true });
});

router.get("/admin/overview", ...read, handle(async (_req, res) => { res.json(await getOverview()); }));

router.get("/admin/users", ...read, handle(async (req, res) => {
  const q_ = textParam(q(req), "q");
  res.json(await listAdminUsers({ ...parsePage(q(req)), ...(q_ ? { q: q_ } : {}) }));
}));
router.get("/admin/users/:id", ...read, handle(async (req, res) => { res.json(await getAdminUser(idOf(req))); }));

router.get("/admin/rooms", ...read, handle(async (req, res) => {
  const search = textParam(q(req), "q");
  const status = textParam(q(req), "status", 20);
  res.json(await listAdminRooms({ ...parsePage(q(req)), ...(search ? { q: search } : {}), ...(status ? { status } : {}) }));
}));
router.get("/admin/rooms/:id", ...read, handle(async (req, res) => { res.json(await getAdminRoom(idOf(req))); }));

router.get("/admin/matches", ...read, handle(async (req, res) => {
  const status = textParam(q(req), "status", 20);
  res.json(await listAdminMatches({ ...parsePage(q(req)), ...(status ? { status } : {}) }));
}));

router.get("/admin/communities", ...read, handle(async (req, res) => {
  const search = textParam(q(req), "q");
  const verified = q(req)["verified"] === "true" ? true : q(req)["verified"] === "false" ? false : undefined;
  const visibility = q(req)["visibility"] === "PUBLIC" || q(req)["visibility"] === "PRIVATE" ? (q(req)["visibility"] as "PUBLIC" | "PRIVATE") : undefined;
  res.json(
    await listAdminCommunities({
      ...parsePage(q(req)),
      ...(search ? { q: search } : {}),
      ...(verified !== undefined ? { verified } : {}),
      ...(visibility ? { visibility } : {}),
    }),
  );
}));
router.get("/admin/communities/:id", ...read, handle(async (req, res) => { res.json(await getAdminCommunity(idOf(req))); }));

router.put("/admin/communities/:id/verify", ...write, handle(async (req, res) => {
  await setCommunityVerified(req.userId, idOf(req), true);
  res.status(204).end();
}));
router.delete("/admin/communities/:id/verify", ...write, handle(async (req, res) => {
  await setCommunityVerified(req.userId, idOf(req), false);
  res.status(204).end();
}));

router.get("/admin/audit", ...read, handle(async (req, res) => { res.json(await listAuditLog(parsePage(q(req)))); }));

export { router as adminRouter };
