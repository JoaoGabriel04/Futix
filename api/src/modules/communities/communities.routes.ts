import { Router, type IRouter } from "express";
import { requireAuth } from "../../middlewares/auth.js";
import { blockAdminAccount } from "../../middlewares/admin.js";
import { requireSameOrigin } from "../../middlewares/sameOrigin.js";
import {
  addCoordinatorHandler,
  approveRequestHandler,
  archiveCommunityHandler,
  communityStatsHandler,
  createCommunityHandler,
  getCommunityHandler,
  joinCommunityHandler,
  leaveCommunityHandler,
  listMyCommunitiesHandler,
  listRequestsHandler,
  rejectRequestHandler,
  removeCoordinatorHandler,
  removeMemberHandler,
  transferHandler,
  updateCommunityHandler,
} from "./communities.controller.js";

const router: IRouter = Router();
const write = [requireAuth, requireSameOrigin] as const;

router.post("/communities", ...write, blockAdminAccount, createCommunityHandler);
router.get("/communities", requireAuth, listMyCommunitiesHandler);
router.get("/communities/:slug", requireAuth, getCommunityHandler);
router.patch("/communities/:slug", ...write, updateCommunityHandler);
router.delete("/communities/:slug", ...write, archiveCommunityHandler);

router.get("/communities/:slug/stats", requireAuth, communityStatsHandler);
router.post("/communities/:slug/join", ...write, blockAdminAccount, joinCommunityHandler);
router.post("/communities/:slug/leave", ...write, leaveCommunityHandler);
router.get("/communities/:slug/requests", requireAuth, listRequestsHandler);
router.post("/communities/:slug/requests/:userId/approve", ...write, approveRequestHandler);
router.post("/communities/:slug/requests/:userId/reject", ...write, rejectRequestHandler);
router.delete("/communities/:slug/members/:userId", ...write, removeMemberHandler);
router.put("/communities/:slug/coordinators/:userId", ...write, addCoordinatorHandler);
router.delete("/communities/:slug/coordinators/:userId", ...write, removeCoordinatorHandler);
router.post("/communities/:slug/transfer", ...write, transferHandler);

export { router as communitiesRouter };
