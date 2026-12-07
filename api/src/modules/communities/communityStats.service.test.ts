import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    community: { findUnique: vi.fn() },
    communityMember: { findUnique: vi.fn() },
    room: { findMany: vi.fn() },
    match: { findMany: vi.fn() },
    roomMember: { groupBy: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

import { getCommunityStats } from "./communityStats.service.js";

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.community.findUnique.mockResolvedValue({ id: "c1", slug: "fut", visibility: "PUBLIC" });
  prismaMock.room.findMany.mockResolvedValue([{ id: "r1", title: "Terça", startsAt: new Date("2026-12-01") }]);
  prismaMock.roomMember.groupBy.mockResolvedValue([{ userId: "u3", _count: { _all: 1 } }]);
  prismaMock.user.findMany.mockResolvedValue([{ id: "u1", name: "Ana", nickname: null, avatarUrl: null }]);
  prismaMock.match.findMany.mockResolvedValue([
    {
      roomId: "r1", teamAId: "a", teamBId: "b", teamAPlayerIds: ["u1"], teamBPlayerIds: ["u2"],
      winnerTeamId: "a", elapsedSeconds: 300, events: [{ type: "GOAL", scorerId: "u1", assistId: null }],
    },
  ]);
});

describe("getCommunityStats", () => {
  it("only reads FINISHED rooms and FINISHED matches (and ignores undone events)", async () => {
    await getCommunityStats("fut", "anyone");
    expect(prismaMock.room.findMany.mock.calls[0]![0].where).toMatchObject({ communityId: "c1", status: "FINISHED" });
    const mq = prismaMock.match.findMany.mock.calls[0]![0];
    expect(mq.where).toMatchObject({ status: "FINISHED" });
    expect(mq.select.events.where).toEqual({ undoneAt: null });
  });

  it("returns totals, players with names, and recent rooms", async () => {
    const v = await getCommunityStats("fut", "anyone");
    expect(v.totals).toMatchObject({ matches: 1, goals: 1, rooms: 1 });
    expect(v.players[0]).toMatchObject({ userId: "u1", name: "Ana", goals: 1, wins: 1 });
    expect(v.recentRooms[0]).toMatchObject({ id: "r1", matches: 1, goals: 1 });
  });

  it("a deleted room still counts in the numbers but is not listed", async () => {
    prismaMock.room.findMany.mockResolvedValue([{ id: "r1", title: "Terça", startsAt: new Date("2026-12-01"), deletedAt: new Date() }]);
    const v = await getCommunityStats("fut", "anyone");
    expect(v.totals).toMatchObject({ matches: 1, goals: 1 });
    expect(v.recentRooms).toEqual([]);
  });

  it("a community with no finished room returns zeros and never queries matches", async () => {
    prismaMock.room.findMany.mockResolvedValue([]);
    const v = await getCommunityStats("fut", "anyone");
    expect(v.totals.matches).toBe(0);
    expect(prismaMock.match.findMany).not.toHaveBeenCalled();
  });

  it("a private community refuses non-members and pending/removed people (403)", async () => {
    prismaMock.community.findUnique.mockResolvedValue({ id: "c1", slug: "fut", visibility: "PRIVATE" });
    for (const m of [null, { status: "PENDING" }, { status: "REMOVED" }]) {
      prismaMock.communityMember.findUnique.mockResolvedValue(m);
      await expect(getCommunityStats("fut", "x")).rejects.toMatchObject({ code: "COMMUNITY_PRIVATE", status: 403 });
    }
    prismaMock.communityMember.findUnique.mockResolvedValue({ status: "ACTIVE" });
    await expect(getCommunityStats("fut", "x")).resolves.toBeDefined();
  });
});
