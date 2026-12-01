import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock, lineupMock } = vi.hoisted(() => {
  const prismaMock = {
    roomMember: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    memberAuditLog: { create: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  };
  return { prismaMock, lineupMock: vi.fn() };
});
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../../socket.js", () => ({ getIo: () => ({ to: () => ({ emit: vi.fn() }) }), evictFromRoomChannel: vi.fn() }));
vi.mock("./lineup.js", () => ({ addLinePlayerToRotation: lineupMock }));

import { promoteMember } from "./members.service.js";

const waiting = (o: Record<string, unknown> = {}, roomStatus = "LIVE") => ({
  id: "w1", userId: "uw", roomId: "r1", status: "WAITLIST", playRole: "LINE", waitlistPosition: 1,
  room: { status: roomStatus, lineSlots: 16, goalkeeperSlots: 4 }, ...o,
});

beforeEach(() => {
  vi.resetAllMocks();
  lineupMock.mockResolvedValue({ teamId: "t", created: false });
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
  prismaMock.roomMember.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "w1", ...data }));
  prismaMock.roomMember.updateMany.mockResolvedValue({ count: 0 });
});

describe("promoteMember in a room that already started (DRAWN / LIVE)", () => {
  it.each(["DRAWN", "LIVE"])("%s room with a free place: the waiting LINE player is confirmed and joins the rotation", async (status) => {
    prismaMock.roomMember.findFirst.mockResolvedValue(waiting({}, status));
    prismaMock.roomMember.count.mockResolvedValue(14); // 14 of 16
    const r = await promoteMember("org", "r1", "w1");
    expect(r.status).toBe("CONFIRMED");
    expect(lineupMock).toHaveBeenCalledWith(expect.anything(), "r1", "uw");
  });

  it("no free place: refused with NO_VACANCY, and the message points to the substitution", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(waiting());
    prismaMock.roomMember.count.mockResolvedValue(16);
    await expect(promoteMember("org", "r1", "w1")).rejects.toMatchObject({ status: 409, code: "NO_VACANCY" });
    expect(lineupMock).not.toHaveBeenCalled();
  });

  it("a waiting GOALKEEPER is counted against the goalkeeper places and is not put in a team", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(waiting({ playRole: "GOALKEEPER" }));
    prismaMock.roomMember.count.mockResolvedValue(3); // 3 of 4
    const r = await promoteMember("org", "r1", "w1");
    expect(r.status).toBe("CONFIRMED");
    expect(prismaMock.roomMember.count.mock.calls[0]![0].where).toMatchObject({ playRole: "GOALKEEPER", status: "CONFIRMED" });
    expect(lineupMock).not.toHaveBeenCalled();
  });

  it("the presence swap (absent id) only exists BEFORE the start: with a started room it is refused", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(waiting());
    await expect(promoteMember("org", "r1", "w1", "someone")).rejects.toMatchObject({ code: "INVALID_ROOM_STATUS" });
  });

  it("a finished room still refuses", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(waiting({}, "FINISHED"));
    await expect(promoteMember("org", "r1", "w1")).rejects.toMatchObject({ code: "INVALID_ROOM_STATUS" });
  });

  it("before the draw it works as always and does not touch the rotation", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(waiting({}, "OPEN"));
    prismaMock.roomMember.count.mockResolvedValue(10);
    await promoteMember("org", "r1", "w1");
    expect(lineupMock).not.toHaveBeenCalled();
  });
});
