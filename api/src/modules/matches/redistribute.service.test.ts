import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => {
  const prismaMock = {
    roomMember: { findFirst: vi.fn() },
    match: { findFirst: vi.fn() },
    draw: { findFirst: vi.fn() },
    drawTeam: { update: vi.fn() },
    rotation: { findUnique: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  };
  return { prismaMock };
});
vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../../socket.js", () => ({ getIo: () => ({ to: () => ({ emit: vi.fn() }) }) }));

import { swapTeamPlayers } from "./redistribute.service.js";

const draw = () => ({
  id: "d1",
  teams: [
    { id: "T1", name: "Time 1", playerIds: ["a1", "a2", "a3", "a4"] },
    { id: "T2", name: "Time 2", playerIds: ["b1", "b2", "b3", "b4"] },
    { id: "T3", name: "Time 3", playerIds: ["c1", "c2", "c3", "c4"] },
  ],
});

let updates: Array<{ where: { id: string }; data: { playerIds: string[] } }>;
beforeEach(() => {
  vi.clearAllMocks();
  updates = [];
  prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m" });
  // active-match lookup (has a status filter with "in") returns none; last-finished lookup returns a match
  prismaMock.match.findFirst.mockImplementation(({ where }: { where: { status?: unknown } }) =>
    Promise.resolve(typeof where.status === "object" ? null : { id: "last", rotation: { id: "rot", swaps: [] } }),
  );
  prismaMock.draw.findFirst.mockResolvedValue(draw());
  prismaMock.drawTeam.update.mockImplementation((arg: (typeof updates)[number]) => {
    updates.push(arg);
    return Promise.resolve({});
  });
  prismaMock.rotation.update.mockResolvedValue({});
  prismaMock.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb(prismaMock));
});

describe("swapTeamPlayers (manual redistribution)", () => {
  it("swaps two players between two teams, keeping both sizes", async () => {
    await swapTeamPlayers("org", "room", [{ playerId: "a1", withPlayerId: "b2" }]);
    const t1 = updates.find((u) => u.where.id === "T1")!.data.playerIds;
    const t2 = updates.find((u) => u.where.id === "T2")!.data.playerIds;
    expect(t1).toHaveLength(4);
    expect(t2).toHaveLength(4);
    expect(t1).toContain("b2");
    expect(t1).not.toContain("a1");
    expect(t2).toContain("a1");
    expect(t2).not.toContain("b2");
  });

  it("applies several swaps in order (a player can move twice)", async () => {
    await swapTeamPlayers("org", "room", [
      { playerId: "a1", withPlayerId: "b1" },
      { playerId: "a1", withPlayerId: "c1" },
    ]);
    const final = (id: string) => updates.filter((u) => u.where.id === id).at(-1)!.data.playerIds;
    expect(final("T3")).toContain("a1");
    expect(final("T2")).toContain("c1");
    expect(final("T1")).toContain("b1");
  });

  it("records the swaps in the last match rotation so the team-changes card shows them", async () => {
    await swapTeamPlayers("org", "room", [{ playerId: "a1", withPlayerId: "b2" }]);
    const arg = prismaMock.rotation.update.mock.calls[0]![0] as { data: { swaps: unknown[] } };
    expect(arg.data.swaps).toContainEqual({ teamId: "T1", withTeamId: "T2", outPlayerIds: ["a1"], inPlayerIds: ["b2"] });
  });

  it("refuses two players of the same team", async () => {
    await expect(swapTeamPlayers("org", "room", [{ playerId: "a1", withPlayerId: "a2" }])).rejects.toMatchObject({ code: "SAME_TEAM" });
  });

  it("refuses a player that is in no team", async () => {
    await expect(swapTeamPlayers("org", "room", [{ playerId: "a1", withPlayerId: "zz" }])).rejects.toMatchObject({ code: "PLAYER_NOT_IN_TEAM" });
  });

  it("refuses while a match is in progress", async () => {
    prismaMock.match.findFirst.mockResolvedValueOnce({ id: "live" });
    await expect(swapTeamPlayers("org", "room", [{ playerId: "a1", withPlayerId: "b1" }])).rejects.toMatchObject({ code: "MATCH_IN_PROGRESS" });
  });

  it("refuses a non-organizer", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(null);
    await expect(swapTeamPlayers("u", "room", [{ playerId: "a1", withPlayerId: "b1" }])).rejects.toMatchObject({ code: "NOT_ORGANIZER" });
  });

  it("refuses an empty list", async () => {
    await expect(swapTeamPlayers("org", "room", [])).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});
