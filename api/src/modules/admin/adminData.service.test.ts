import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { count: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
    community: { count: vi.fn() },
    room: { count: vi.fn(), groupBy: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
    match: { count: vi.fn(), findMany: vi.fn() },
    matchEvent: { count: vi.fn() },
  },
}));
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

import { getOverview, listAdminUsers, getAdminUser, listAdminRooms, getAdminRoom, listAdminMatches } from "./adminData.service.js";
import { parsePage, maskPhone, textParam } from "./pagination.js";

beforeEach(() => vi.resetAllMocks());

describe("pagination helpers", () => {
  it("parsePage clamps nonsense: page >= 1, 1..100 per page, defaults 1 and 25", () => {
    expect(parsePage({})).toEqual({ page: 1, pageSize: 25 });
    expect(parsePage({ page: "0", pageSize: "-5" })).toEqual({ page: 1, pageSize: 25 });
    expect(parsePage({ page: "abc", pageSize: "9999" })).toEqual({ page: 1, pageSize: 100 });
    expect(parsePage({ page: "3", pageSize: "10" })).toEqual({ page: 3, pageSize: 10 });
  });
  it("maskPhone shows only the last 4 digits", () => {
    expect(maskPhone("(11) 98765-4321")).toBe("••••••4321");
    expect(maskPhone(null)).toBeNull();
    expect(maskPhone("12")).toBe("••••");
  });
  it("textParam trims, caps and drops empty values and arrays", () => {
    expect(textParam({ q: "  oi " }, "q")).toBe("oi");
    expect(textParam({ q: "   " }, "q")).toBeUndefined();
    expect(textParam({ q: ["a", "b"] }, "q")).toBeUndefined();
    expect(textParam({ q: "x".repeat(200) }, "q")).toHaveLength(80);
  });
});

describe("getOverview", () => {
  it("returns totals for users, communities, rooms (by status) and matches", async () => {
    prismaMock.user.count.mockResolvedValueOnce(10).mockResolvedValueOnce(3).mockResolvedValueOnce(7);
    prismaMock.community.count.mockResolvedValueOnce(4).mockResolvedValueOnce(1).mockResolvedValueOnce(2).mockResolvedValueOnce(3);
    prismaMock.room.groupBy.mockResolvedValue([{ status: "OPEN", _count: { _all: 2 } }, { status: "FINISHED", _count: { _all: 5 } }]);
    prismaMock.match.count.mockResolvedValue(9);
    prismaMock.matchEvent.count.mockResolvedValue(31);
    const o = await getOverview();
    expect(o.users).toEqual({ total: 10, last7d: 3, last30d: 7 });
    expect(o.communities).toMatchObject({ total: 4, verified: 1 });
    expect(o.rooms.total).toBe(7);
    expect(o.rooms.byStatus).toMatchObject({ OPEN: 2, FINISHED: 5 });
    expect(o.matches).toEqual({ total: 9, goals: 31 });
  });
});

describe("listAdminUsers", () => {
  const row = (o: Record<string, unknown> = {}) => ({
    id: "u1", name: "Ana", nickname: null, email: "ana@x.com", phone: "(11) 98765-4321", avatarUrl: null,
    createdAt: new Date("2026-01-01"), isAdmin: false, passwordHash: "h",
    authIdentities: [{ provider: "GOOGLE" }], _count: { members: 3, communityMemberships: 1 }, ...o,
  });

  it("masks the phone, derives sign-in methods and counts, and paginates", async () => {
    prismaMock.user.findMany.mockResolvedValue([row()]);
    prismaMock.user.count.mockResolvedValue(41);
    const page = await listAdminUsers({ q: "ana", page: 2, pageSize: 20 });
    expect(page.total).toBe(41);
    expect(page.page).toBe(2);
    expect(page.items[0]).toMatchObject({ id: "u1", phone: "••••••4321", providers: ["senha", "GOOGLE"], rooms: 3, communities: 1 });
    expect(page.items[0]).not.toHaveProperty("passwordHash");
    const arg = prismaMock.user.findMany.mock.calls[0]![0];
    expect(arg.skip).toBe(20);
    expect(arg.take).toBe(20);
    expect(arg.where.OR).toHaveLength(3); // name, nickname, email
  });

  it("never returns the password hash or the raw phone", async () => {
    prismaMock.user.findMany.mockResolvedValue([row({ passwordHash: null })]);
    prismaMock.user.count.mockResolvedValue(1);
    const json = JSON.stringify(await listAdminUsers({ page: 1, pageSize: 25 }));
    expect(json).not.toContain("98765");
    expect(json).not.toContain("passwordHash");
  });
});

describe("getAdminUser", () => {
  it("404 when the user does not exist", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    await expect(getAdminUser("x")).rejects.toMatchObject({ status: 404, code: "USER_NOT_FOUND" });
  });
  it("returns the user with rooms and communities, phone masked", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: "u1", name: "Ana", nickname: null, email: "a@x.com", phone: "11987654321", avatarUrl: null, preferredPosition: "Meia",
      createdAt: new Date(), isAdmin: false, passwordHash: null, authIdentities: [{ provider: "DISCORD" }],
      members: [{ role: "PLAYER", status: "CONFIRMED", room: { id: "r1", title: "Terça", status: "OPEN", startsAt: new Date() } }],
      communityMemberships: [{ role: "MEMBER", status: "ACTIVE", community: { id: "c1", name: "Fut", slug: "fut", verified: true } }],
    });
    const u = await getAdminUser("u1");
    expect(u.phone).toBe("••••••4321");
    expect(u.rooms[0]).toMatchObject({ roomId: "r1", title: "Terça", myRole: "PLAYER" });
    expect(u.communities[0]).toMatchObject({ slug: "fut", role: "MEMBER", verified: true });
  });
});

describe("listAdminRooms", () => {
  it("filters by status and by title/location search", async () => {
    prismaMock.room.findMany.mockResolvedValue([]);
    prismaMock.room.count.mockResolvedValue(0);
    await listAdminRooms({ q: "terça", status: "FINISHED", page: 1, pageSize: 25 });
    const where = prismaMock.room.findMany.mock.calls[0]![0].where;
    expect(where.status).toBe("FINISHED");
    expect(where.OR).toEqual([
      { title: { contains: "terça", mode: "insensitive" } },
      { location: { contains: "terça", mode: "insensitive" } },
    ]);
  });
  it("ignores an unknown status instead of passing it to the database", async () => {
    prismaMock.room.findMany.mockResolvedValue([]);
    prismaMock.room.count.mockResolvedValue(0);
    await listAdminRooms({ status: "HACKED", page: 1, pageSize: 25 });
    expect(prismaMock.room.findMany.mock.calls[0]![0].where.status).toBeUndefined();
  });
  it("maps owner, community and counts", async () => {
    prismaMock.room.count.mockResolvedValue(1);
    prismaMock.room.findMany.mockResolvedValue([{
      id: "r1", title: "T", location: "Q", startsAt: new Date(), status: "OPEN", lineSlots: 8, goalkeeperSlots: 2, createdAt: new Date(),
      owner: { name: "Org" }, community: { name: "Fut", slug: "fut" }, _count: { members: 5, matches: 2 },
    }]);
    const p = await listAdminRooms({ page: 1, pageSize: 25 });
    expect(p.items[0]).toMatchObject({ ownerName: "Org", communityName: "Fut", confirmed: 5, matches: 2, slots: 10 });
  });
});

describe("getAdminRoom", () => {
  it("404 when missing; otherwise members (no phones) and matches", async () => {
    prismaMock.room.findUnique.mockResolvedValueOnce(null);
    await expect(getAdminRoom("x")).rejects.toMatchObject({ status: 404, code: "ROOM_NOT_FOUND" });
    prismaMock.room.findUnique.mockResolvedValueOnce({
      id: "r1", title: "T", location: "Q", startsAt: new Date(), status: "FINISHED", lineSlots: 8, goalkeeperSlots: 2,
      teamSize: 4, requireApproval: true, communityEntry: null, createdAt: new Date(),
      owner: { id: "o", name: "Org" }, community: null,
      members: [{ role: "ORGANIZER", playRole: "LINE", status: "CONFIRMED", user: { id: "o", name: "Org", nickname: null } }],
      matches: [{ id: "m1", number: 1, scoreA: 2, scoreB: 1, status: "FINISHED", elapsedSeconds: 600, endReason: "TIME" }],
    });
    const r = await getAdminRoom("r1");
    expect(r.members[0]).toMatchObject({ name: "Org", role: "ORGANIZER" });
    expect(JSON.stringify(r)).not.toContain("phone");
    expect(r.matches[0]).toMatchObject({ number: 1, scoreA: 2 });
  });
});

describe("listAdminMatches", () => {
  it("filters by status and returns the room title with each match", async () => {
    prismaMock.match.count.mockResolvedValue(1);
    prismaMock.match.findMany.mockResolvedValue([{
      id: "m1", roomId: "r1", number: 2, scoreA: 1, scoreB: 0, status: "FINISHED", startedAt: new Date(), elapsedSeconds: 600,
      endReason: "GOALS", room: { title: "Terça", community: { name: "Fut" } },
    }]);
    const p = await listAdminMatches({ status: "FINISHED", page: 1, pageSize: 25 });
    expect(prismaMock.match.findMany.mock.calls[0]![0].where.status).toBe("FINISHED");
    expect(p.items[0]).toMatchObject({ roomTitle: "Terça", communityName: "Fut", number: 2 });
  });
});
