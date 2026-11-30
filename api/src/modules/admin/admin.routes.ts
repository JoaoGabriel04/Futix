import { Router, type IRouter, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { requireAuth } from "../../middlewares/auth.js";
import { requireAdmin } from "../../middlewares/admin.js";
import { requireSameOrigin } from "../../middlewares/sameOrigin.js";
import { listAdminCommunities, listAuditLog, setCommunityVerified } from "./admin.service.js";

function handle(fn: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

const router: IRouter = Router();
// Order matters: authenticate, then hide the whole area from non-admins, then (writes) the CSRF guard
const read = [requireAuth, requireAdmin] as const;
const write = [requireAuth, requireAdmin, requireSameOrigin] as const;

// 200 only for admins; the web app uses it to decide whether to show the admin link
router.get("/admin/me", ...read, (_req: Request, res: Response) => {
  res.json({ admin: true });
});

router.get(
  "/admin/communities",
  ...read,
  handle(async (req, res) => {
    const q = typeof req.query["q"] === "string" ? req.query["q"].slice(0, 80) : undefined;
    res.json(await listAdminCommunities(q));
  }),
);

router.put(
  "/admin/communities/:id/verify",
  ...write,
  handle(async (req, res) => {
    await setCommunityVerified(req.userId, String(req.params["id"]), true);
    res.status(204).end();
  }),
);

router.delete(
  "/admin/communities/:id/verify",
  ...write,
  handle(async (req, res) => {
    await setCommunityVerified(req.userId, String(req.params["id"]), false);
    res.status(204).end();
  }),
);

router.get(
  "/admin/audit",
  ...read,
  handle(async (_req, res) => {
    res.json(await listAuditLog());
  }),
);

export { router as adminRouter };
