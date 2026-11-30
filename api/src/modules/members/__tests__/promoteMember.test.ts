import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promoteMember } from "../members.service.js";
import { prisma } from "../../../lib/prisma.js";
import type { Room, RoomMember, User } from "@prisma/client";

// Mock Socket.IO so tests don't attempt a real connection.
vi.mock("../../../socket.js", () => ({
  getIo: () => ({ to: () => ({ emit: vi.fn() }) }),
}));

// ── helpers ────────────────────────────────────────────────────────────────────

async function createUser(suffix: string): Promise<User> {
  return prisma.user.create({
    data: { name: `User ${suffix}`, email: `${suffix}@test.com`, passwordHash: "x" },
  });
}

async function createRoom(ownerId: string, lineSlots = 4, goalkeeperSlots = 2): Promise<Room> {
  return prisma.room.create({
    data: {
      title: "Test Room",
      location: "Test",
      startsAt: new Date(Date.now() + 3_600_000),
      lineSlots,
      goalkeeperSlots,
      ownerId,
      status: "OPEN",
    },
  });
}

async function createMember(
  userId: string,
  roomId: string,
  status: RoomMember["status"],
  playRole: RoomMember["playRole"],
  waitlistPosition?: number,
): Promise<RoomMember> {
  return prisma.roomMember.create({
    // exactOptionalPropertyTypes: an absent position must be null, not `undefined`
    data: { userId, roomId, role: "PLAYER", status, playRole, waitlistPosition: waitlistPosition ?? null },
  });
}

// ── fixtures ──────────────────────────────────────────────────────────────────

let organizer: User;
let roomId: string;

beforeEach(async () => {
  organizer = await createUser("org");
  const room = await createRoom(organizer.id, 4, 2);
  roomId = room.id;
  await prisma.roomMember.create({
    data: { userId: organizer.id, roomId, role: "ORGANIZER", status: "CONFIRMED", playRole: "LINE" },
  });
});

afterEach(async () => {
  await prisma.memberAuditLog.deleteMany();
  await prisma.roomMember.deleteMany();
  await prisma.room.deleteMany();
  await prisma.user.deleteMany();
});

// ── tests ─────────────────────────────────────────────────────────────────────

describe("promoteMember — R54", () => {
  it("calls a LINE player from waitlist when a natural vacancy exists", async () => {
    const u = await createUser("line1");
    const waitlisted = await createMember(u.id, roomId, "WAITLIST", "LINE", 1);

    const result = await promoteMember(organizer.id, roomId, waitlisted.id);

    expect(result.status).toBe("CONFIRMED");
    expect(result.waitlistPosition).toBeNull();

    const log = await prisma.memberAuditLog.findFirst({ where: { memberId: waitlisted.id } });
    expect(log?.action).toBe("CALLED");
  });

  it("calls a GOALKEEPER player from waitlist when a natural vacancy exists", async () => {
    const u = await createUser("gk1");
    const waitlisted = await createMember(u.id, roomId, "WAITLIST", "GOALKEEPER", 1);

    const result = await promoteMember(organizer.id, roomId, waitlisted.id);

    expect(result.status).toBe("CONFIRMED");
    expect(result.waitlistPosition).toBeNull();

    const log = await prisma.memberAuditLog.findFirst({ where: { memberId: waitlisted.id } });
    expect(log?.action).toBe("CALLED");
  });

  it("calls a LINE player atomically when presenceAbsentId is provided (presence-check scenario)", async () => {
    // Fill all LINE slots (organizer already takes 1, so add 3 more = 4 total = lineSlots).
    const lineUsers = await Promise.all([1, 2, 3].map((n) => createUser(`line${n}`)));
    const confirmed = await Promise.all(
      lineUsers.map((u) => createMember(u.id, roomId, "CONFIRMED", "LINE")),
    );

    // Add a waitlist LINE player.
    const wUser = await createUser("waitlisted");
    const waitlisted = await createMember(wUser.id, roomId, "WAITLIST", "LINE", 1);

    // Atomically absent one confirmed + promote waitlisted.
    const result = await promoteMember(
      organizer.id,
      roomId,
      waitlisted.id,
      confirmed[0]!.id,
    );

    expect(result.status).toBe("CONFIRMED");

    const absentMember = await prisma.roomMember.findUnique({ where: { id: confirmed[0]!.id } });
    expect(absentMember?.status).toBe("NO_SHOW");

    const logs = await prisma.memberAuditLog.findMany({ where: { roomId } });
    const actions = logs.map((l) => l.action).sort();
    expect(actions).toContain("CALLED");
    expect(actions).toContain("NO_SHOW");
  });

  it("rejects when there is no vacancy and no presenceAbsentId", async () => {
    // Fill all LINE slots.
    const users = await Promise.all([1, 2, 3, 4].map((n) => createUser(`full${n}`)));
    await Promise.all(users.map((u) => createMember(u.id, roomId, "CONFIRMED", "LINE")));

    const wu = await createUser("waitlist");
    const waitlisted = await createMember(wu.id, roomId, "WAITLIST", "LINE", 1);

    await expect(promoteMember(organizer.id, roomId, waitlisted.id)).rejects.toMatchObject({
      code: "NO_VACANCY",
    });
  });

  it("rejects when room status is DRAWN (must use substitution flow)", async () => {
    await prisma.room.update({ where: { id: roomId }, data: { status: "DRAWN" } });

    const u = await createUser("drawnwait");
    const waitlisted = await createMember(u.id, roomId, "WAITLIST", "LINE", 1);

    await expect(promoteMember(organizer.id, roomId, waitlisted.id)).rejects.toMatchObject({
      code: "INVALID_ROOM_STATUS",
    });
  });

  it("rejects when room status is LIVE (must use substitution flow)", async () => {
    await prisma.room.update({ where: { id: roomId }, data: { status: "LIVE" } });

    const u = await createUser("livewait");
    const waitlisted = await createMember(u.id, roomId, "WAITLIST", "LINE", 1);

    await expect(promoteMember(organizer.id, roomId, waitlisted.id)).rejects.toMatchObject({
      code: "INVALID_ROOM_STATUS",
    });
  });

  it("rejects when the member is not on WAITLIST", async () => {
    const u = await createUser("already");
    const confirmed = await createMember(u.id, roomId, "CONFIRMED", "LINE");

    await expect(promoteMember(organizer.id, roomId, confirmed.id)).rejects.toMatchObject({
      code: "INVALID_STATUS",
    });
  });

  it("renumbers waitlist positions after promotion", async () => {
    const u1 = await createUser("w1");
    const u2 = await createUser("w2");
    const u3 = await createUser("w3");

    const w1 = await createMember(u1.id, roomId, "WAITLIST", "LINE", 1);
    const w2 = await createMember(u2.id, roomId, "WAITLIST", "LINE", 2);
    const w3 = await createMember(u3.id, roomId, "WAITLIST", "LINE", 3);

    // Promote the middle one (position 2).
    await promoteMember(organizer.id, roomId, w2.id);

    const remaining1 = await prisma.roomMember.findUnique({ where: { id: w1.id } });
    const remaining3 = await prisma.roomMember.findUnique({ where: { id: w3.id } });

    expect(remaining1?.waitlistPosition).toBe(1);
    expect(remaining3?.waitlistPosition).toBe(2);
  });

  it("rejects when presenceAbsentId member has ROLE_MISMATCH", async () => {
    const lineUser = await createUser("linemismatch");
    const confirmedLine = await createMember(lineUser.id, roomId, "CONFIRMED", "LINE");

    const gkUser = await createUser("gkwait");
    const waitlistedGk = await createMember(gkUser.id, roomId, "WAITLIST", "GOALKEEPER", 1);

    await expect(
      promoteMember(organizer.id, roomId, waitlistedGk.id, confirmedLine.id),
    ).rejects.toMatchObject({ code: "ROLE_MISMATCH" });
  });

  it("second concurrent call for same player fails with INVALID_STATUS (not double-promoted)", async () => {
    const u = await createUser("concurrent");
    const waitlisted = await createMember(u.id, roomId, "WAITLIST", "LINE", 1);

    // Sequential simulation: first promote succeeds, second sees CONFIRMED status.
    await promoteMember(organizer.id, roomId, waitlisted.id);

    await expect(promoteMember(organizer.id, roomId, waitlisted.id)).rejects.toMatchObject({
      code: "INVALID_STATUS",
    });
  });

  it("two players competing for last slot: one gets NO_VACANCY", async () => {
    // Organizer occupies 1 LINE slot; fill 2 more → 3 total confirmed of 4 slots → 1 vacancy.
    const fillUsers = await Promise.all([1, 2].map((n) => createUser(`fill${n}`)));
    await Promise.all(fillUsers.map((u) => createMember(u.id, roomId, "CONFIRMED", "LINE")));

    const wa = await createUser("wA");
    const wb = await createUser("wB");
    const waitA = await createMember(wa.id, roomId, "WAITLIST", "LINE", 1);
    const waitB = await createMember(wb.id, roomId, "WAITLIST", "LINE", 2);

    // Run both promotions concurrently.
    const results = await Promise.allSettled([
      promoteMember(organizer.id, roomId, waitA.id),
      promoteMember(organizer.id, roomId, waitB.id),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "NO_VACANCY",
    });
  });
});
