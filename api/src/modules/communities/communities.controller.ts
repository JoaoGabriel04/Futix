import type { NextFunction, Request, RequestHandler, Response } from "express";
import { createCommunitySchema, transferPresidencySchema, updateCommunitySchema } from "@fut/shared";
import {
  archiveCommunity,
  createCommunity,
  getCommunity,
  listMyCommunities,
  updateCommunity,
} from "./communities.service.js";
import {
  decideRequest,
  joinCommunity,
  leaveCommunity,
  listRequests,
  removeCommunityMember,
  setCoordinator,
  transferPresidency,
} from "./communityMembers.service.js";
import { getCommunityStats } from "./communityStats.service.js";

function param(req: Request, name: string): string {
  const value = req.params[name];
  return typeof value === "string" ? value : "";
}

/** Wraps an async handler so any thrown error reaches the error middleware. */
function handle(fn: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

function invalid(res: Response, details: unknown): void {
  res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Dados inválidos.", details } });
}

export const createCommunityHandler: RequestHandler = handle(async (req, res) => {
  const parsed = createCommunitySchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  res.status(201).json(await createCommunity(req.userId, parsed.data));
});

export const listMyCommunitiesHandler: RequestHandler = handle(async (req, res) => {
  res.json(await listMyCommunities(req.userId));
});

export const getCommunityHandler: RequestHandler = handle(async (req, res) => {
  res.json(await getCommunity(param(req, "slug"), req.userId));
});

export const updateCommunityHandler: RequestHandler = handle(async (req, res) => {
  const parsed = updateCommunitySchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  res.json(await updateCommunity(req.userId, param(req, "slug"), parsed.data));
});

export const archiveCommunityHandler: RequestHandler = handle(async (req, res) => {
  await archiveCommunity(req.userId, param(req, "slug"));
  res.status(204).end();
});

export const communityStatsHandler: RequestHandler = handle(async (req, res) => {
  res.json(await getCommunityStats(param(req, "slug"), req.userId));
});

export const joinCommunityHandler: RequestHandler = handle(async (req, res) => {
  res.json(await joinCommunity(req.userId, param(req, "slug")));
});

export const leaveCommunityHandler: RequestHandler = handle(async (req, res) => {
  await leaveCommunity(req.userId, param(req, "slug"));
  res.status(204).end();
});

export const listRequestsHandler: RequestHandler = handle(async (req, res) => {
  res.json(await listRequests(req.userId, param(req, "slug")));
});

export const approveRequestHandler: RequestHandler = handle(async (req, res) => {
  await decideRequest(req.userId, param(req, "slug"), param(req, "userId"), "APPROVE");
  res.status(204).end();
});

export const rejectRequestHandler: RequestHandler = handle(async (req, res) => {
  await decideRequest(req.userId, param(req, "slug"), param(req, "userId"), "REJECT");
  res.status(204).end();
});

export const removeMemberHandler: RequestHandler = handle(async (req, res) => {
  await removeCommunityMember(req.userId, param(req, "slug"), param(req, "userId"));
  res.status(204).end();
});

export const addCoordinatorHandler: RequestHandler = handle(async (req, res) => {
  await setCoordinator(req.userId, param(req, "slug"), param(req, "userId"), true);
  res.status(204).end();
});

export const removeCoordinatorHandler: RequestHandler = handle(async (req, res) => {
  await setCoordinator(req.userId, param(req, "slug"), param(req, "userId"), false);
  res.status(204).end();
});

export const transferHandler: RequestHandler = handle(async (req, res) => {
  const parsed = transferPresidencySchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.flatten());
  await transferPresidency(req.userId, param(req, "slug"), parsed.data.userId);
  res.status(204).end();
});
