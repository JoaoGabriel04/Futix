import { describe, it, expect, vi, beforeEach } from "vitest";

// ── mock prisma ────────────────────────────────────────────────────────────────

const { prismaMock } = vi.hoisted(() => {
  const prismaMock = {
    invite: { findUnique: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
    room: { findUnique: vi.fn() },
    roomMember: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), count: vi.fn(), aggregate: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  };
  return { prismaMock };
});

vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

import { createInvite, useInvite } from "./invites.service.js";

// ── fixtures ───────────────────────────────────────────────────────────────────

const FUTURE = new Date(Date.now() + 60 * 60 * 1000);

const validInvite = (overrides: Record<string, unknown> = {}) => ({
  id: "invite-1",
  roomId: "room-1",
  createdById: "org-1",
  expiresAt: FUTURE,
  usedAt: null,
  ...overrides,
});

const openRoom = (overrides: Record<string, unknown> = {}) => ({
  status: "OPEN",
  requireApproval: true,
  lineSlots: 4,
  goalkeeperSlots: 1,
  ...overrides,
});

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) =>
    fn(prismaMock),
  );
  prismaMock.invite.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.roomMember.findFirst.mockResolvedValue(null);
  prismaMock.roomMember.create.mockResolvedValue({});
});

// ══════════════════════════════════════════════════════════════════════════════

describe("useInvite — single use is enforced atomically", () => {
  it("returns the room and the resulting status (the screen routes by it)", async () => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite());
    prismaMock.room.findUnique.mockResolvedValue(openRoom({ requireApproval: true }));
    prismaMock.roomMember.create.mockResolvedValue({ id: "m", playRole: "LINE", status: "PENDING" });

    await expect(useInvite("token", "user-1")).resolves.toEqual({ roomId: "room-1", status: "PENDING" });
  });

  it("claims the invite with a conditional update (usedAt must still be NULL)", async () => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite());
    prismaMock.room.findUnique.mockResolvedValue(openRoom());

    await useInvite("token", "user-1");

    expect(prismaMock.invite.updateMany).toHaveBeenCalledWith({
      where: { id: "invite-1", usedAt: null },
      data: expect.objectContaining({ usedById: "user-1" }),
    });
  });

  it("rejects with INVITE_USED (410) when another request claimed it first (race)", async () => {
    // Both requests read usedAt = null; only one UPDATE ... WHERE usedAt IS NULL wins.
    prismaMock.invite.findUnique.mockResolvedValue(validInvite());
    prismaMock.invite.updateMany.mockResolvedValue({ count: 0 });

    await expect(useInvite("token", "user-1")).rejects.toMatchObject({
      code: "INVITE_USED",
      status: 410,
    });
    expect(prismaMock.roomMember.create).not.toHaveBeenCalled();
  });

  it("rejects an already used invite (410) without touching the room", async () => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite({ usedAt: new Date() }));

    await expect(useInvite("token", "user-1")).rejects.toMatchObject({ code: "INVITE_USED" });
    expect(prismaMock.invite.updateMany).not.toHaveBeenCalled();
  });

  it("rejects an expired invite (410)", async () => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite({ expiresAt: new Date(Date.now() - 1000) }));

    await expect(useInvite("token", "user-1")).rejects.toMatchObject({ code: "INVITE_EXPIRED", status: 410 });
  });

  it("locks the room row before deciding anything", async () => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite());
    prismaMock.room.findUnique.mockResolvedValue(openRoom());

    await useInvite("token", "user-1");

    const sql = (prismaMock.$executeRaw.mock.calls[0]![0] as TemplateStringsArray).join("?");
    expect(sql).toContain('"Room"');
    expect(sql).toContain("FOR UPDATE");
  });
});

describe("useInvite — joins respect room rules", () => {
  it("with approval: member starts PENDING as the chosen role", async () => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite());
    prismaMock.room.findUnique.mockResolvedValue(openRoom({ requireApproval: true }));

    await useInvite("token", "user-1", "GOALKEEPER");

    expect(prismaMock.roomMember.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "PENDING", playRole: "GOALKEEPER", invitedById: "org-1" }),
    });
  });

  it("without approval and a free slot: member is CONFIRMED", async () => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite());
    prismaMock.room.findUnique.mockResolvedValue(openRoom({ requireApproval: false }));
    prismaMock.roomMember.count.mockResolvedValue(3); // 3 < 4

    await useInvite("token", "user-1");

    expect(prismaMock.roomMember.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "CONFIRMED", waitlistPosition: null }),
    });
  });

  it("without approval and a FULL role: goes to the waitlist instead of overbooking", async () => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite());
    prismaMock.room.findUnique.mockResolvedValue(openRoom({ requireApproval: false }));
    prismaMock.roomMember.count.mockResolvedValue(4); // 4 === 4 slots
    prismaMock.roomMember.aggregate.mockResolvedValue({ _max: { waitlistPosition: 1 } });

    await useInvite("token", "user-1");

    expect(prismaMock.roomMember.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "WAITLIST", waitlistPosition: 2 }),
    });
  });

  it("rejects when the room is no longer OPEN", async () => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite());
    prismaMock.room.findUnique.mockResolvedValue(openRoom({ status: "LOCKED" }));

    await expect(useInvite("token", "user-1")).rejects.toMatchObject({ code: "ROOM_NOT_OPEN", status: 400 });
    expect(prismaMock.roomMember.create).not.toHaveBeenCalled();
  });

  it("someone who LEFT or was REJECTED can use a new invite: their old row is reused (no unique violation)", async () => {
    for (const status of ["LEFT", "REJECTED"]) {
      prismaMock.invite.findUnique.mockResolvedValue(validInvite());
      prismaMock.room.findUnique.mockResolvedValue(openRoom({ requireApproval: true }));
      prismaMock.roomMember.findFirst.mockResolvedValue({ id: "old", status });
      prismaMock.roomMember.update.mockResolvedValue({ id: "old", playRole: "LINE", status: "PENDING" });
      await expect(useInvite("token", "user-1")).resolves.toEqual({ roomId: "room-1", status: "PENDING" });
      expect(prismaMock.roomMember.update.mock.calls.at(-1)![0]).toMatchObject({ where: { id: "old" } });
    }
    expect(prismaMock.roomMember.create).not.toHaveBeenCalled();
  });

  it("rejects ALREADY_MEMBER (409) and does not burn the invite for others", async () => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite());
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "existing" });

    await expect(useInvite("token", "user-1")).rejects.toMatchObject({ code: "ALREADY_MEMBER", status: 409 });
    // the claim happened inside the same transaction, so the thrown error rolls it back
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
  });
});

describe("individual invite after the draw (room DRAWN or LIVE)", () => {
  it.each(["DRAWN", "LIVE"])("a new person with an invite lands on the WAITLIST of the role they chose (%s room)", async (status) => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite());
    prismaMock.room.findUnique.mockResolvedValue(openRoom({ status, requireApproval: true }));
    prismaMock.roomMember.aggregate.mockResolvedValue({ _max: { waitlistPosition: 3 } });
    prismaMock.roomMember.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "m", ...data }));

    await expect(useInvite("token", "user-1", "GOALKEEPER")).resolves.toEqual({ roomId: "room-1", status: "WAITLIST" });

    expect(prismaMock.roomMember.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "WAITLIST", waitlistPosition: 4, playRole: "GOALKEEPER", invitedById: "org-1", role: "PLAYER" }),
    });
    // the waitlist is numbered per ROLE: a goalkeeper never takes a line player place or the other way round
    expect(prismaMock.roomMember.aggregate.mock.calls[0]![0].where).toMatchObject({ roomId: "room-1", playRole: "GOALKEEPER", status: "WAITLIST" });
  });

  it("the first one on an empty waitlist gets position 1", async () => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite());
    prismaMock.room.findUnique.mockResolvedValue(openRoom({ status: "DRAWN" }));
    prismaMock.roomMember.aggregate.mockResolvedValue({ _max: { waitlistPosition: null } });
    await useInvite("token", "user-1", "LINE");
    expect(prismaMock.roomMember.create.mock.calls[0]![0].data.waitlistPosition).toBe(1);
  });

  it("someone who left or was rejected earlier comes back through the same row, on the waitlist", async () => {
    prismaMock.invite.findUnique.mockResolvedValue(validInvite());
    prismaMock.room.findUnique.mockResolvedValue(openRoom({ status: "LIVE" }));
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "old", status: "LEFT" });
    prismaMock.roomMember.aggregate.mockResolvedValue({ _max: { waitlistPosition: 0 } });
    prismaMock.roomMember.update.mockResolvedValue({ id: "old", playRole: "LINE", status: "WAITLIST" });
    await expect(useInvite("token", "user-1")).resolves.toEqual({ roomId: "room-1", status: "WAITLIST" });
    expect(prismaMock.roomMember.create).not.toHaveBeenCalled();
  });

  it("a finished room, and a LOCKED one, still refuse the invite", async () => {
    for (const status of ["FINISHED", "LOCKED"]) {
      prismaMock.invite.findUnique.mockResolvedValue(validInvite());
      prismaMock.room.findUnique.mockResolvedValue(openRoom({ status }));
      await expect(useInvite("token", "user-1")).rejects.toMatchObject({ code: "ROOM_NOT_OPEN", status: 400 });
    }
  });
});

describe("createInvite statuses", () => {
  const asOrganizer = () => prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m", role: "ORGANIZER", status: "CONFIRMED" });
  it.each(["OPEN", "LOCKED", "DRAWN", "LIVE"])("an organizer can create an invite for a %s room", async (status) => {
    asOrganizer();
    prismaMock.room.findUnique.mockResolvedValue({ id: "room-1", status });
    prismaMock.invite.create.mockResolvedValue({ id: "i", expiresAt: new Date() });
    await expect(createInvite("org-1", "room-1")).resolves.toMatchObject({ id: "i" });
  });
  it("not for a finished room", async () => {
    asOrganizer();
    prismaMock.room.findUnique.mockResolvedValue({ id: "room-1", status: "FINISHED" });
    await expect(createInvite("org-1", "room-1")).rejects.toMatchObject({ code: "ROOM_INVALID_STATUS" });
  });
});
