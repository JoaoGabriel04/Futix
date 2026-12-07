import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => {
  const model = () => ({ findUnique: vi.fn(), update: vi.fn() });
  const prismaMock = {
    room: model(),
    match: model(),
    community: model(),
    adminAuditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  };
  return { prismaMock };
});
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

import { setCommunityRemoved, setMatchRemoved, setRoomRemoved } from "./removal.service.js";

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.$transaction.mockImplementation(async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock));
});

const audit = () => prismaMock.adminAuditLog.create.mock.calls[0]![0].data;

describe("setRoomRemoved", () => {
  it("marks the room as removed and records who did it", async () => {
    prismaMock.room.findUnique.mockResolvedValue({ id: "r1", title: "Fut de sexta", removedByAdminAt: null });
    await setRoomRemoved("adm", "r1", true);
    expect(prismaMock.room.update.mock.calls[0]![0].data.removedByAdminAt).toBeInstanceOf(Date);
    expect(audit()).toMatchObject({ adminId: "adm", action: "REMOVE_ROOM", targetType: "ROOM", targetId: "r1", targetLabel: "Fut de sexta" });
  });

  it("restores: clears the mark and records it", async () => {
    prismaMock.room.findUnique.mockResolvedValue({ id: "r1", title: "X", removedByAdminAt: new Date() });
    await setRoomRemoved("adm", "r1", false);
    expect(prismaMock.room.update.mock.calls[0]![0].data).toEqual({ removedByAdminAt: null });
    expect(audit().action).toBe("RESTORE_ROOM");
  });

  it("repeating the same action changes and logs nothing", async () => {
    prismaMock.room.findUnique.mockResolvedValue({ id: "r1", title: "X", removedByAdminAt: new Date() });
    await setRoomRemoved("adm", "r1", true);
    expect(prismaMock.room.update).not.toHaveBeenCalled();
    expect(prismaMock.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it("404 when the room does not exist", async () => {
    prismaMock.room.findUnique.mockResolvedValue(null);
    await expect(setRoomRemoved("adm", "x", true)).rejects.toMatchObject({ status: 404, code: "ROOM_NOT_FOUND" });
  });
});

describe("setMatchRemoved", () => {
  const match = { id: "m1", number: 3, status: "FINISHED", removedByAdminAt: null, room: { title: "Fut de sexta" } };

  it("removes a finished match and names it in the history", async () => {
    prismaMock.match.findUnique.mockResolvedValue(match);
    await setMatchRemoved("adm", "m1", true);
    expect(prismaMock.match.update.mock.calls[0]![0].data.removedByAdminAt).toBeInstanceOf(Date);
    expect(audit()).toMatchObject({ action: "REMOVE_MATCH", targetType: "MATCH", targetLabel: "Partida 3 · Fut de sexta" });
  });

  it.each(["LIVE", "PAUSED"])("refuses a match that is still being played (%s)", async (status) => {
    prismaMock.match.findUnique.mockResolvedValue({ ...match, status });
    await expect(setMatchRemoved("adm", "m1", true)).rejects.toMatchObject({ status: 409, code: "MATCH_IN_PROGRESS" });
    expect(prismaMock.match.update).not.toHaveBeenCalled();
  });

  it("restores a removed match", async () => {
    prismaMock.match.findUnique.mockResolvedValue({ ...match, removedByAdminAt: new Date() });
    await setMatchRemoved("adm", "m1", false);
    expect(prismaMock.match.update.mock.calls[0]![0].data).toEqual({ removedByAdminAt: null });
    expect(audit().action).toBe("RESTORE_MATCH");
  });

  it("404 when the match does not exist", async () => {
    prismaMock.match.findUnique.mockResolvedValue(null);
    await expect(setMatchRemoved("adm", "x", true)).rejects.toMatchObject({ status: 404, code: "MATCH_NOT_FOUND" });
  });
});

describe("setCommunityRemoved", () => {
  it("removes without touching the rooms, so restoring brings everything back as it was", async () => {
    prismaMock.community.findUnique.mockResolvedValue({ id: "c1", name: "Fut Catedral", removedByAdminAt: null });
    await setCommunityRemoved("adm", "c1", true);
    expect(prismaMock.community.update.mock.calls[0]![0].data.removedByAdminAt).toBeInstanceOf(Date);
    expect(prismaMock.room.update).not.toHaveBeenCalled();
    expect(audit()).toMatchObject({ action: "REMOVE_COMMUNITY", targetType: "COMMUNITY", targetLabel: "Fut Catedral" });
  });

  it("404 when the community does not exist", async () => {
    prismaMock.community.findUnique.mockResolvedValue(null);
    await expect(setCommunityRemoved("adm", "x", true)).rejects.toMatchObject({ status: 404, code: "COMMUNITY_NOT_FOUND" });
  });
});
