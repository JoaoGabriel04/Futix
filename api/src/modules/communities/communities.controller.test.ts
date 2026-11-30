import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

const { createMock } = vi.hoisted(() => ({ createMock: vi.fn() }));
vi.mock("./communities.service.js", () => ({
  createCommunity: createMock,
  getCommunity: vi.fn(),
  listMyCommunities: vi.fn(),
  updateCommunity: vi.fn(),
  archiveCommunity: vi.fn(),
}));
vi.mock("./communityMembers.service.js", () => ({
  joinCommunity: vi.fn(), leaveCommunity: vi.fn(), decideRequest: vi.fn(), listRequests: vi.fn(),
  removeCommunityMember: vi.fn(), setCoordinator: vi.fn(), transferPresidency: vi.fn(),
}));

vi.mock("./communityStats.service.js", () => ({ getCommunityStats: vi.fn() }));
import { createCommunityHandler } from "./communities.controller.js";

function call(body: unknown) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), end: vi.fn() } as unknown as Response;
  const next = vi.fn();
  const done = new Promise<void>((resolve) => {
    (res.json as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => { resolve(); return res; });
    next.mockImplementation(() => resolve());
  });
  createCommunityHandler({ body, userId: "u1", params: {} } as unknown as Request, res, next);
  return { res, next, done };
}

beforeEach(() => vi.resetAllMocks());

describe("POST /communities handler", () => {
  it("400 VALIDATION_ERROR for a name that is too short", async () => {
    const { res, done } = call({ name: "ab" });
    await done;
    expect(res.status).toHaveBeenCalledWith(400);
    expect(createMock).not.toHaveBeenCalled();
  });

  it("201 with the created community", async () => {
    createMock.mockResolvedValue({ id: "c1", slug: "fut-da-igreja" });
    const { res, done } = call({ name: "Fut da Igreja", visibility: "PRIVATE" });
    await done;
    expect(createMock).toHaveBeenCalledWith("u1", { name: "Fut da Igreja", visibility: "PRIVATE" });
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("a service error goes to next()", async () => {
    createMock.mockRejectedValue(Object.assign(new Error("limite"), { status: 400, code: "COMMUNITY_LIMIT" }));
    const { next, done } = call({ name: "Outra" });
    await done;
    expect(next).toHaveBeenCalled();
  });
});
