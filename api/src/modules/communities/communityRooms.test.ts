import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => {
  const prismaMock = {
    room: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    roomMember: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), count: vi.fn(), aggregate: vi.fn(), findMany: vi.fn() },
    community: { findUnique: vi.fn() },
    communityMember: { findUnique: vi.fn() },
    memberAuditLog: { create: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  };
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
  return { prismaMock };
});
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../../socket.js", () => ({
  getIo: () => ({ to: () => ({ emit: vi.fn() }) }),
  evictFromRoomChannel: vi.fn(),
}));

import { createRoom, getRoom } from "../rooms/rooms.service.js";
import { joinRoom } from "../members/members.service.js";

const FUTURE = new Date(Date.now() + 3600_000).toISOString();
const INPUT = {
  title: "Terça", location: "Quadra", startsAt: FUTURE, lineSlots: 8, teamSize: 4,
  goalkeeperSlots: 2, requireApproval: true, playRole: "LINE" as const,
};
const community = (o: Record<string, unknown> = {}) => ({ id: "c1", archivedAt: null, ...o });

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
  prismaMock.room.create.mockResolvedValue({ id: "r1" });
  prismaMock.community.findUnique.mockResolvedValue(community());
});

describe("createRoom inside a community", () => {
  it("a plain member cannot create an official room (403)", async () => {
    prismaMock.communityMember.findUnique.mockResolvedValue({ role: "MEMBER", status: "ACTIVE" });
    await expect(createRoom("u1", { ...INPUT, communityId: "c1" })).rejects.toMatchObject({
      code: "NOT_COMMUNITY_STAFF", status: 403,
    });
    expect(prismaMock.room.create).not.toHaveBeenCalled();
  });

  it("someone who is not even in the community cannot either", async () => {
    prismaMock.communityMember.findUnique.mockResolvedValue(null);
    await expect(createRoom("u1", { ...INPUT, communityId: "c1" })).rejects.toMatchObject({ status: 403 });
  });

  it("a coordinator creates it; MEMBERS_ONLY means no approval step", async () => {
    prismaMock.communityMember.findUnique.mockResolvedValue({ role: "COORDINATOR", status: "ACTIVE" });
    await createRoom("u1", { ...INPUT, communityId: "c1", communityEntry: "MEMBERS_ONLY" });
    expect(prismaMock.room.create.mock.calls[0]![0].data).toMatchObject({
      communityId: "c1", communityEntry: "MEMBERS_ONLY", requireApproval: false,
    });
  });

  it("defaults to APPROVAL (requireApproval true) when no entry is given", async () => {
    prismaMock.communityMember.findUnique.mockResolvedValue({ role: "PRESIDENT", status: "ACTIVE" });
    await createRoom("u1", { ...INPUT, requireApproval: false, communityId: "c1" });
    expect(prismaMock.room.create.mock.calls[0]![0].data).toMatchObject({
      communityEntry: "APPROVAL", requireApproval: true,
    });
  });

  it("an archived community accepts no new rooms", async () => {
    prismaMock.community.findUnique.mockResolvedValue(community({ archivedAt: new Date() }));
    prismaMock.communityMember.findUnique.mockResolvedValue({ role: "PRESIDENT", status: "ACTIVE" });
    await expect(createRoom("u1", { ...INPUT, communityId: "c1" })).rejects.toMatchObject({ code: "COMMUNITY_ARCHIVED" });
  });

  it("communityEntry without communityId is rejected", async () => {
    await expect(createRoom("u1", { ...INPUT, communityEntry: "MEMBERS_ONLY" })).rejects.toMatchObject({
      code: "INVALID_COMMUNITY_ENTRY",
    });
  });

  it("a standalone room is created exactly as before (no community fields)", async () => {
    await createRoom("u1", INPUT);
    const data = prismaMock.room.create.mock.calls[0]![0].data;
    expect(data.communityId).toBeUndefined();
    expect(data.requireApproval).toBe(true);
  });
});

describe("joinRoom in a community room", () => {
  const room = (o: Record<string, unknown> = {}) => ({
    id: "r1", status: "OPEN", requireApproval: false, communityId: "c1", lineSlots: 8, goalkeeperSlots: 2, ...o,
  });

  beforeEach(() => {
    prismaMock.roomMember.findFirst.mockResolvedValue(null);
    prismaMock.roomMember.count.mockResolvedValue(0);
    prismaMock.roomMember.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "m1", ...data }));
  });

  it("a non-member is refused with COMMUNITY_MEMBERS_ONLY (403)", async () => {
    prismaMock.room.findUnique.mockResolvedValue(room());
    prismaMock.communityMember.findUnique.mockResolvedValue(null);
    await expect(joinRoom("u1", "r1", { playRole: "LINE" })).rejects.toMatchObject({
      code: "COMMUNITY_MEMBERS_ONLY", status: 403,
    });
    expect(prismaMock.roomMember.create).not.toHaveBeenCalled();
  });

  it("someone REMOVED or who LEFT the community is refused too", async () => {
    prismaMock.room.findUnique.mockResolvedValue(room());
    for (const status of ["REMOVED", "LEFT", "PENDING"]) {
      prismaMock.communityMember.findUnique.mockResolvedValue({ status });
      await expect(joinRoom("u1", "r1", { playRole: "LINE" })).rejects.toMatchObject({ code: "COMMUNITY_MEMBERS_ONLY" });
    }
  });

  it("an active member enters directly in a MEMBERS_ONLY room", async () => {
    prismaMock.room.findUnique.mockResolvedValue(room());
    prismaMock.communityMember.findUnique.mockResolvedValue({ status: "ACTIVE" });
    const m = await joinRoom("u1", "r1", { playRole: "LINE" });
    expect(m.status).toBe("CONFIRMED");
  });

  it("an active member of an APPROVAL room becomes PENDING", async () => {
    prismaMock.room.findUnique.mockResolvedValue(room({ requireApproval: true }));
    prismaMock.communityMember.findUnique.mockResolvedValue({ status: "ACTIVE" });
    const m = await joinRoom("u1", "r1", { playRole: "LINE" });
    expect(m.status).toBe("PENDING");
  });

  it("a standalone room never looks at the community", async () => {
    prismaMock.room.findUnique.mockResolvedValue(room({ communityId: null, requireApproval: true }));
    await joinRoom("u1", "r1", { playRole: "LINE" });
    expect(prismaMock.communityMember.findUnique).not.toHaveBeenCalled();
  });
});

describe("getRoom exposes the community", () => {
  it("returns { id, name, slug, verified } for a community room and null otherwise", async () => {
    const base = { id: "r1", ownerId: "o", members: [], status: "OPEN" };
    prismaMock.room.findUnique.mockResolvedValueOnce({
      ...base, community: { id: "c1", name: "Fut da Igreja", slug: "fut-da-igreja", verified: false },
    });
    const withC = await getRoom("r1", "u1");
    expect(withC.community).toEqual({ id: "c1", name: "Fut da Igreja", slug: "fut-da-igreja", verified: false });
    prismaMock.room.findUnique.mockResolvedValueOnce({ ...base, community: null });
    expect((await getRoom("r1", "u1")).community).toBeNull();
  });
});

describe("getRoom keeps the roster of a private community room private", () => {
  const privateRoom = (members: unknown[] = []) => ({
    id: "r1", ownerId: "o", status: "OPEN", members,
    community: { id: "c1", name: "Fut", slug: "fut", verified: false, visibility: "PRIVATE" },
  });
  const confirmed = { id: "m1", userId: "o", role: "ORGANIZER", playRole: "LINE", status: "CONFIRMED", user: { id: "o", name: "Org", nickname: null, avatarUrl: null, preferredPosition: null, phone: "11999990000" } };

  it("a stranger (not in the room, not in the community) gets the room without its roster", async () => {
    prismaMock.room.findUnique.mockResolvedValue(privateRoom([confirmed]));
    prismaMock.communityMember.findUnique.mockResolvedValue(null);
    const r = await getRoom("r1", "stranger");
    expect(r.members).toEqual([]);
    expect(r.title ?? "x").toBeDefined();
  });

  it("somebody whose room row is LEFT or REJECTED is not in the room: still no roster", async () => {
    for (const status of ["LEFT", "REJECTED"]) {
      const old = { ...confirmed, id: "m9", userId: "gone", role: "PLAYER", status, user: { ...confirmed.user, id: "gone" } };
      prismaMock.room.findUnique.mockResolvedValue(privateRoom([confirmed, old]));
      prismaMock.communityMember.findUnique.mockResolvedValue(null);
      const r = await getRoom("r1", "gone");
      expect(r.members.filter((m) => m.userId !== "gone")).toEqual([]);
    }
  });

  it("an active member of the community sees the roster", async () => {
    prismaMock.room.findUnique.mockResolvedValue(privateRoom([confirmed]));
    prismaMock.communityMember.findUnique.mockResolvedValue({ status: "ACTIVE" });
    expect((await getRoom("r1", "member")).members).toHaveLength(1);
  });

  it("somebody who is in the room (even only asking) sees it, without a community lookup", async () => {
    const mine = { ...confirmed, id: "m2", userId: "me", role: "PLAYER", status: "PENDING", user: { ...confirmed.user, id: "me" } };
    prismaMock.room.findUnique.mockResolvedValue(privateRoom([confirmed, mine]));
    const r = await getRoom("r1", "me");
    expect(r.members.length).toBeGreaterThan(0);
    expect(prismaMock.communityMember.findUnique).not.toHaveBeenCalled();
  });

  it("a public community room is not affected", async () => {
    const pub = { ...privateRoom([confirmed]), community: { id: "c1", name: "Fut", slug: "fut", verified: false, visibility: "PUBLIC" } };
    prismaMock.room.findUnique.mockResolvedValue(pub);
    expect((await getRoom("r1", "stranger")).members).toHaveLength(1);
    expect(prismaMock.communityMember.findUnique).not.toHaveBeenCalled();
  });

  it("never leaks the community visibility field in the response", async () => {
    prismaMock.room.findUnique.mockResolvedValue(privateRoom([]));
    prismaMock.communityMember.findUnique.mockResolvedValue({ status: "ACTIVE" });
    const r = await getRoom("r1", "member");
    expect(r.community).toEqual({ id: "c1", name: "Fut", slug: "fut", verified: false });
  });
});
