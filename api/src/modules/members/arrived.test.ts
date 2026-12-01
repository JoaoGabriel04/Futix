import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => {
  const prismaMock = {
    room: { findUnique: vi.fn() },
    roomMember: { findFirst: vi.fn(), update: vi.fn(), count: vi.fn(), aggregate: vi.fn() },
    draw: { findFirst: vi.fn() },
    match: { findFirst: vi.fn() },
    memberAuditLog: { create: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  };
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
  return { prismaMock };
});
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../../socket.js", () => ({ getIo: () => ({ to: () => ({ emit: vi.fn() }) }), evictFromRoomChannel: vi.fn() }));

import { markArrived } from "./members.service.js";

const member = (o: Record<string, unknown> = {}) => ({
  id: "m1", userId: "u1", role: "PLAYER", playRole: "LINE", status: "NO_SHOW", room: { status: "OPEN" }, ...o,
});
const room = (o: Record<string, unknown> = {}) => ({ status: "OPEN", lineSlots: 4, goalkeeperSlots: 1, ...o });

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
  prismaMock.roomMember.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "m1", ...data }));
  prismaMock.match.findFirst.mockResolvedValue(null);
});

describe("markArrived (\"Chegou\": undo an absence)", () => {
  it("only somebody marked as absent can be marked as arrived", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(member({ status: "CONFIRMED" }));
    await expect(markArrived("org", "r1", "m1")).rejects.toMatchObject({ status: 400, code: "INVALID_STATUS" });
    prismaMock.roomMember.findFirst.mockResolvedValue(null);
    await expect(markArrived("org", "r1", "m1")).rejects.toMatchObject({ status: 404 });
  });

  it("not allowed once the room is finished", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(member({ room: { status: "FINISHED" } }));
    await expect(markArrived("org", "r1", "m1")).rejects.toMatchObject({ code: "INVALID_ROOM_STATUS" });
  });

  describe("before the draw (OPEN / LOCKED)", () => {
    beforeEach(() => {
      prismaMock.roomMember.findFirst.mockResolvedValue(member());
      prismaMock.room.findUnique.mockResolvedValue(room());
    });

    it("the place is still free: back to CONFIRMED", async () => {
      prismaMock.roomMember.count.mockResolvedValue(3); // 3 of 4 line places taken
      const r = await markArrived("org", "r1", "m1");
      expect(r.status).toBe("CONFIRMED");
      expect(prismaMock.roomMember.update.mock.calls[0]![0].data).toMatchObject({ status: "CONFIRMED", waitlistPosition: null });
    });

    it("somebody took the place meanwhile (full): goes to the END of the waitlist of the SAME role", async () => {
      prismaMock.roomMember.count.mockResolvedValue(4);
      prismaMock.roomMember.aggregate.mockResolvedValue({ _max: { waitlistPosition: 2 } });
      const r = await markArrived("org", "r1", "m1");
      expect(r.status).toBe("WAITLIST");
      expect(prismaMock.roomMember.update.mock.calls[0]![0].data).toMatchObject({ status: "WAITLIST", waitlistPosition: 3 });
      expect(prismaMock.roomMember.count.mock.calls[0]![0].where).toMatchObject({ playRole: "LINE", status: "CONFIRMED" });
    });

    it("a goalkeeper is counted against the goalkeeper places, never the line ones", async () => {
      prismaMock.roomMember.findFirst.mockResolvedValue(member({ playRole: "GOALKEEPER" }));
      prismaMock.roomMember.count.mockResolvedValue(0);
      await markArrived("org", "r1", "m1");
      expect(prismaMock.roomMember.count.mock.calls[0]![0].where).toMatchObject({ playRole: "GOALKEEPER" });
    });
  });

  describe("after the draw (DRAWN / LIVE)", () => {
    beforeEach(() => {
      prismaMock.roomMember.findFirst.mockResolvedValue(member({ room: { status: "DRAWN" } }));
      prismaMock.room.findUnique.mockResolvedValue(room({ status: "DRAWN" }));
    });

    it("still in a team (nobody replaced them): back to CONFIRMED, in that team", async () => {
      prismaMock.draw.findFirst.mockResolvedValue({ teams: [{ id: "t1", playerIds: ["u1", "u2"] }, { id: "t2", playerIds: ["u3"] }] });
      const r = await markArrived("org", "r1", "m1");
      expect(r.status).toBe("CONFIRMED");
    });

    it("they were left out of the draw or already replaced: they WAIT (end of their role's waitlist) and the organizer substitutes", async () => {
      prismaMock.draw.findFirst.mockResolvedValue({ teams: [{ id: "t1", playerIds: ["u2"] }] });
      prismaMock.roomMember.aggregate.mockResolvedValue({ _max: { waitlistPosition: null } });
      const r = await markArrived("org", "r1", "m1");
      expect(r.status).toBe("WAITLIST");
      expect(prismaMock.roomMember.update.mock.calls[0]![0].data).toMatchObject({ status: "WAITLIST", waitlistPosition: 1 });
    });

    it("never while a match is running (the roster is a snapshot)", async () => {
      prismaMock.match.findFirst.mockResolvedValue({ id: "live" });
      await expect(markArrived("org", "r1", "m1")).rejects.toMatchObject({ status: 409 });
      expect(prismaMock.roomMember.update).not.toHaveBeenCalled();
    });
  });

  it("is recorded in the member audit log and runs under the room lock", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(member());
    prismaMock.room.findUnique.mockResolvedValue(room());
    prismaMock.roomMember.count.mockResolvedValue(0);
    await markArrived("org", "r1", "m1");
    expect(prismaMock.memberAuditLog.create.mock.calls[0]![0].data).toMatchObject({ roomId: "r1", memberId: "m1", actorId: "org", action: "ARRIVED" });
    expect((prismaMock.$executeRaw.mock.calls[0]![0] as TemplateStringsArray).join("?")).toContain("FOR UPDATE");
  });
});
