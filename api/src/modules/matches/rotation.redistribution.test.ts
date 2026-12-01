import { describe, it, expect } from "vitest";
import { computeRotation } from "./rotation.service.js";
import type { DrawTeamSnapshot } from "./rotation.service.js";

// With every team complete, the organizer's room setting decides what happens to the players:
// AUTO swaps `count` (1 or 2) players, MANUAL / NONE swap nobody (the order of the queue still runs).

const mk = (id: string, pre: string, queuePosition: number | null): DrawTeamSnapshot => ({
  id,
  playerIds: Array.from({ length: 4 }, (_, i) => `${pre}${i + 1}`),
  queuePosition,
  consecutiveWins: 0,
});
const teams = () => [mk("W", "w", null), mk("L", "l", null), mk("Q1", "a", 1), mk("Q2", "b", 2), mk("Q3", "c", 3)];
const base = { maxStarsPerTeam: 3, weights: {}, teamSize: 4, winnerRule: "ALWAYS" as const };

describe("redistribution with all teams complete", () => {
  it("AUTO with 1 player: the loser swaps exactly 1 with the last barrier", () => {
    const r = computeRotation({ ...base, winnerTeamId: "W", teams: teams(), redistribution: { mode: "AUTO", count: 1 } });
    expect(r.swaps).toHaveLength(1);
    expect(r.swaps[0]).toMatchObject({ teamId: "L", withTeamId: "Q3" });
    expect(r.swaps[0]!.outPlayerIds).toHaveLength(1);
    expect(r.swaps[0]!.inPlayerIds).toHaveLength(1);
  });

  it("AUTO with 2 players: as before", () => {
    const r = computeRotation({ ...base, winnerTeamId: "W", teams: teams(), redistribution: { mode: "AUTO", count: 2 } });
    expect(r.swaps[0]!.outPlayerIds).toHaveLength(2);
    expect(r.swaps[0]!.inPlayerIds).toHaveLength(2);
  });

  it("default (no setting) behaves like AUTO with 2", () => {
    const r = computeRotation({ ...base, winnerTeamId: "W", teams: teams() });
    expect(r.swaps[0]!.outPlayerIds).toHaveLength(2);
  });

  it.each(["MANUAL", "NONE"] as const)("%s: no swaps, but the queue still rotates", (mode) => {
    const r = computeRotation({ ...base, winnerTeamId: "W", teams: teams(), redistribution: { mode, count: 2 } });
    expect(r.swaps).toEqual([]);
    expect(r.courtAfter).toEqual(["W", "Q1"]);
    expect(r.queueAfter).toEqual(["Q2", "Q3", "L"]);
  });

  it("AUTO on a draw with 1 player: each leaving team swaps 1", () => {
    const r = computeRotation({ ...base, winnerTeamId: null, teams: teams(), redistribution: { mode: "AUTO", count: 1 } });
    expect(r.swaps).toHaveLength(2);
    for (const s of r.swaps) expect(s.outPlayerIds).toHaveLength(1);
  });

  it("NONE on a draw: both leave, nobody swaps", () => {
    const r = computeRotation({ ...base, winnerTeamId: null, teams: teams(), redistribution: { mode: "NONE", count: 2 } });
    expect(r.swaps).toEqual([]);
    expect(r.courtAfter).toEqual(["Q1", "Q2"]);
    expect(r.queueAfter.slice(0, 1)).toEqual(["Q3"]);
  });

  it("an incomplete team ignores the setting: the system transfers players anyway", () => {
    const t = teams();
    t[4] = { ...t[4]!, playerIds: ["c1", "c2"] };
    const r = computeRotation({ ...base, winnerTeamId: "W", teams: t, redistribution: { mode: "NONE", count: 1 } });
    expect(r.swaps).toHaveLength(1);
    expect(r.swaps[0]).toMatchObject({ teamId: "L", withTeamId: "Q3", inPlayerIds: [] });
    expect(r.swaps[0]!.outPlayerIds).toHaveLength(2);
  });
});
