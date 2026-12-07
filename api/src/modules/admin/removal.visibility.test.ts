import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    community: { findUnique: vi.fn() },
    invite: { findUnique: vi.fn() },
    user: { findMany: vi.fn() },
    communityMember: { findMany: vi.fn(), findUnique: vi.fn() },
    room: { findMany: vi.fn() },
    match: { findMany: vi.fn() },
    roomMember: { findFirst: vi.fn(), groupBy: vi.fn() },
  },
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../../socket.js", () => ({ getIo: () => ({ to: () => ({ emit: vi.fn() }) }) }));

import { findCommunityOrThrow } from "../communities/helpers.js";
import { listMyCommunities } from "../communities/communities.service.js";
import { getCommunityStats } from "../communities/communityStats.service.js";
import { getInvitePreview } from "../invites/invites.service.js";
import { listRooms } from "../rooms/rooms.service.js";
import { getMatchesForRoom } from "../matches/matches.service.js";

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.user.findMany.mockResolvedValue([]);
  prismaMock.room.findMany.mockResolvedValue([]);
  prismaMock.match.findMany.mockResolvedValue([]);
  prismaMock.communityMember.findMany.mockResolvedValue([]);
  prismaMock.roomMember.groupBy.mockResolvedValue([]);
});

describe("what an admin removed is gone from the app", () => {
  it("a removed community answers 404", async () => {
    prismaMock.community.findUnique.mockResolvedValue({ id: "c1", removedByAdminAt: new Date() });
    await expect(findCommunityOrThrow("fut")).rejects.toMatchObject({ status: 404, code: "COMMUNITY_NOT_FOUND" });
  });

  it("and is not listed among my communities", async () => {
    await listMyCommunities("u1");
    expect(prismaMock.communityMember.findMany.mock.calls[0]![0].where.community).toMatchObject({ removedByAdminAt: null });
  });

  it("a removed room, or a room of a removed community, is not listed", async () => {
    await listRooms("u1");
    const where = prismaMock.room.findMany.mock.calls[0]![0].where;
    expect(where.removedByAdminAt).toBeNull();
    expect(where.AND).toEqual([{ OR: [{ communityId: null }, { community: { removedByAdminAt: null } }] }]);
  });

  it("community statistics skip removed rooms and removed matches", async () => {
    prismaMock.community.findUnique.mockResolvedValue({ id: "c1", visibility: "PUBLIC", removedByAdminAt: null });
    prismaMock.room.findMany.mockResolvedValue([{ id: "r1", title: "A", startsAt: new Date(), deletedAt: null }]);
    await getCommunityStats("fut", "u1");
    expect(prismaMock.room.findMany.mock.calls[0]![0].where).toMatchObject({ removedByAdminAt: null });
    expect(prismaMock.match.findMany.mock.calls[0]![0].where).toMatchObject({ removedByAdminAt: null });
  });

  it("a removed match is not in the room's history", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m" });
    await getMatchesForRoom("u1", "r1");
    expect(prismaMock.match.findMany.mock.calls[0]![0].where).toEqual({ roomId: "r1", removedByAdminAt: null });
  });

  it.each([
    { removedByAdminAt: new Date(), community: null },
    { removedByAdminAt: null, community: { removedByAdminAt: new Date() } },
  ])("an old invite link to a removed room answers as not found (%j)", async (room) => {
    prismaMock.invite.findUnique.mockResolvedValue({ roomId: "r1", expiresAt: new Date(Date.now() + 60_000), usedAt: null, room });
    await expect(getInvitePreview("token")).rejects.toMatchObject({ status: 404, code: "INVITE_NOT_FOUND" });
  });
});
