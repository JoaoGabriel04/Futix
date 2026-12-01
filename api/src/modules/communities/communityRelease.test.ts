import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => {
  const prismaMock = {
    room: { findMany: vi.fn(), findUnique: vi.fn() },
    communityMember: { findUnique: vi.fn() },
    roomMember: { findFirst: vi.fn(), findMany: vi.fn(), delete: vi.fn(), update: vi.fn(), count: vi.fn() },
    memberAuditLog: { create: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  };
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
  return { prismaMock };
});
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../../socket.js", () => ({ getIo: () => ({ to: () => ({ emit: vi.fn() }) }), evictFromRoomChannel: vi.fn() }));

import { releaseCommunityRooms } from "../members/members.service.js";

const room = (communityEntry: "MEMBERS_ONLY" | "APPROVAL", id = "r1") => ({ id, communityEntry });
const row = (status: string, playRole = "LINE") => ({ id: "m1", status, playRole, role: "PLAYER" });

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
  prismaMock.roomMember.findMany.mockResolvedValue([]);
  prismaMock.communityMember.findUnique.mockResolvedValue({ status: "LEFT" });
  prismaMock.room.findUnique.mockResolvedValue({ status: "OPEN", autoPromote: false, lineSlots: 8, goalkeeperSlots: 2 });
});

describe("releaseCommunityRooms (someone leaves or is removed from a community)", () => {
  it("looks only at rooms of THAT community that have not started, where the person is a plain player", async () => {
    prismaMock.room.findMany.mockResolvedValue([]);
    await releaseCommunityRooms("c1", "u1", "actor");
    const where = prismaMock.room.findMany.mock.calls[0]![0].where;
    expect(where).toMatchObject({ communityId: "c1", status: { in: ["OPEN", "LOCKED"] } });
    expect(where.members.some).toMatchObject({ userId: "u1", role: "PLAYER", status: { in: ["CONFIRMED", "WAITLIST", "PENDING"] } });
  });

  it("MEMBERS_ONLY room, confirmed: the place is freed (LEFT) under the room lock", async () => {
    prismaMock.room.findMany.mockResolvedValue([room("MEMBERS_ONLY")]);
    prismaMock.roomMember.findFirst.mockResolvedValue(row("CONFIRMED"));
    await releaseCommunityRooms("c1", "u1", "actor");
    expect(prismaMock.roomMember.update.mock.calls[0]![0]).toMatchObject({ where: { id: "m1" }, data: { status: "LEFT" } });
    expect((prismaMock.$executeRaw.mock.calls[0]![0] as TemplateStringsArray).join("?")).toContain("FOR UPDATE");
  });

  it("MEMBERS_ONLY room, waitlisted: the row is deleted and the waitlist renumbered", async () => {
    prismaMock.room.findMany.mockResolvedValue([room("MEMBERS_ONLY")]);
    prismaMock.roomMember.findFirst.mockResolvedValue(row("WAITLIST"));
    await releaseCommunityRooms("c1", "u1", "actor");
    expect(prismaMock.roomMember.delete).toHaveBeenCalledWith({ where: { id: "m1" } });
    expect(prismaMock.roomMember.findMany).toHaveBeenCalled(); // renumberWaitlist
  });

  it("a pending request (approval room) is withdrawn: it can no longer be approved", async () => {
    prismaMock.room.findMany.mockResolvedValue([room("APPROVAL")]);
    prismaMock.roomMember.findFirst.mockResolvedValue(row("PENDING"));
    await releaseCommunityRooms("c1", "u1", "actor");
    expect(prismaMock.roomMember.delete).toHaveBeenCalledWith({ where: { id: "m1" } });
  });

  it("APPROVAL room, already confirmed or waitlisted by an organizer: stays as it is", async () => {
    prismaMock.room.findMany.mockResolvedValue([room("APPROVAL")]);
    prismaMock.roomMember.findFirst.mockResolvedValue(row("CONFIRMED"));
    await releaseCommunityRooms("c1", "u1", "actor");
    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
    expect(prismaMock.roomMember.delete).not.toHaveBeenCalled();
  });

  it("goes through every affected room, and a row that disappeared meanwhile is skipped without error", async () => {
    prismaMock.room.findMany.mockResolvedValue([room("MEMBERS_ONLY", "r1"), room("MEMBERS_ONLY", "r2")]);
    prismaMock.roomMember.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(row("CONFIRMED"));
    await expect(releaseCommunityRooms("c1", "u1", "actor")).resolves.toBeUndefined();
    expect(prismaMock.roomMember.update).toHaveBeenCalledTimes(1);
  });
});

describe("releaseCommunityRooms re-checks under the room lock that the person really is out", () => {
  it("someone who is an ACTIVE member of the community again (re-joined, or became president meanwhile) keeps their places", async () => {
    prismaMock.room.findMany.mockResolvedValue([room("MEMBERS_ONLY")]);
    prismaMock.roomMember.findFirst.mockResolvedValue(row("CONFIRMED"));
    prismaMock.communityMember.findUnique.mockResolvedValue({ status: "ACTIVE" });
    await releaseCommunityRooms("c1", "u1", "actor");
    expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
    expect(prismaMock.roomMember.delete).not.toHaveBeenCalled();
  });
});
