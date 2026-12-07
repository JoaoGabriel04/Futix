import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { count: vi.fn() },
    community: { findMany: vi.fn(), count: vi.fn() },
    room: { findMany: vi.fn(), count: vi.fn(), groupBy: vi.fn() },
    match: { findMany: vi.fn(), count: vi.fn() },
    matchEvent: { count: vi.fn() },
  },
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

import { listAdminCommunities } from "./admin.service.js";
import { getOverview, listAdminMatches, listAdminRooms } from "./adminData.service.js";

const page = { page: 1, pageSize: 25 };

beforeEach(() => vi.resetAllMocks());

describe("the panel still shows what was removed, flagged", () => {
  it("communities", async () => {
    prismaMock.community.findMany.mockResolvedValue([
      { id: "c1", removedByAdminAt: new Date(), archivedAt: null, members: [], _count: { members: 0, rooms: 0 } },
    ]);
    const { items } = await listAdminCommunities(page);
    expect(items[0]).toMatchObject({ removed: true });
  });

  it("rooms", async () => {
    prismaMock.room.findMany.mockResolvedValue([
      { id: "r1", removedByAdminAt: new Date(), owner: { name: "A" }, community: null, lineSlots: 0, goalkeeperSlots: 0, _count: { members: 0, matches: 0 } },
    ]);
    const { items } = await listAdminRooms(page);
    expect(items[0]).toMatchObject({ removed: true });
  });

  it("matches, saying also when it is the room that was removed", async () => {
    prismaMock.match.findMany.mockResolvedValue([
      { id: "m1", removedByAdminAt: null, room: { title: "S", removedByAdminAt: new Date(), community: null } },
    ]);
    const { items } = await listAdminMatches(page);
    expect(items[0]).toMatchObject({ removed: false, roomRemoved: true });
  });
});

describe("rooms and matches of a removed community", () => {
  const community = { name: "C", slug: "c", removedByAdminAt: new Date() };

  it("are flagged in the rooms list", async () => {
    prismaMock.room.findMany.mockResolvedValue([
      { id: "r1", removedByAdminAt: null, owner: { name: "A" }, community, lineSlots: 0, goalkeeperSlots: 0, _count: { members: 0, matches: 0 } },
    ]);
    const { items } = await listAdminRooms(page);
    expect(items[0]).toMatchObject({ removed: false, communityRemoved: true });
  });

  it("are flagged in the matches list", async () => {
    prismaMock.match.findMany.mockResolvedValue([{ id: "m1", removedByAdminAt: null, room: { title: "S", removedByAdminAt: null, community } }]);
    const { items } = await listAdminMatches(page);
    expect(items[0]).toMatchObject({ communityRemoved: true });
  });
});

describe("overview totals", () => {
  it("do not count what was removed", async () => {
    prismaMock.room.groupBy.mockResolvedValue([]);
    await getOverview();
    expect(prismaMock.community.count.mock.calls[0]![0]).toEqual({ where: { removedByAdminAt: null } });
    expect(prismaMock.room.groupBy.mock.calls[0]![0].where).toMatchObject({ removedByAdminAt: null });
    expect(prismaMock.match.count.mock.calls[0]![0].where).toMatchObject({ removedByAdminAt: null });
    expect(prismaMock.matchEvent.count.mock.calls[0]![0].where).toMatchObject({ undoneAt: null, match: { removedByAdminAt: null } });
  });
});
