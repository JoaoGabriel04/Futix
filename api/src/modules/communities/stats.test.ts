import { describe, it, expect } from "vitest";
import { aggregateCommunityStats, type StatMatch } from "./stats.js";

const match = (o: Partial<StatMatch> = {}): StatMatch => ({
  roomId: "r1",
  teamAId: "tA",
  teamBId: "tB",
  teamAPlayerIds: ["u1", "u2"],
  teamBPlayerIds: ["u3", "u4"],
  winnerTeamId: "tA",
  elapsedSeconds: 600,
  events: [],
  ...o,
});

const by = (r: ReturnType<typeof aggregateCommunityStats>, id: string) => r.players.find((p) => p.userId === id)!;

describe("aggregateCommunityStats", () => {
  it("counts matches, play time and distinct players in the totals", () => {
    const r = aggregateCommunityStats([match(), match({ roomId: "r2", teamAPlayerIds: ["u1", "u5"] })], {});
    expect(r.totals).toMatchObject({ matches: 2, playSeconds: 1200, players: 5, rooms: 2 });
  });

  it("credits goals and assists, but not own goals (which still count in the total)", () => {
    const r = aggregateCommunityStats(
      [match({ events: [
        { type: "GOAL", scorerId: "u1", assistId: "u2" },
        { type: "GOAL", scorerId: "u1", assistId: null },
        { type: "OWN_GOAL", scorerId: "u3", assistId: null },
      ] })],
      {},
    );
    expect(by(r, "u1").goals).toBe(2);
    expect(by(r, "u2").assists).toBe(1);
    expect(by(r, "u3").goals).toBe(0);
    expect(r.totals.goals).toBe(3);
  });

  it("gives a win to every player of the winning team, and none on a draw", () => {
    const r = aggregateCommunityStats([match(), match({ winnerTeamId: null })], {});
    expect(by(r, "u1").wins).toBe(1);
    expect(by(r, "u3").wins).toBe(0);
    expect(by(r, "u1").matches).toBe(2);
  });

  it("counts the distinct rooms a player played in", () => {
    const r = aggregateCommunityStats([match(), match(), match({ roomId: "r2" })], {});
    expect(by(r, "u1").rooms).toBe(2);
  });

  it("includes no-shows, even for someone who never played", () => {
    const r = aggregateCommunityStats([match()], { u1: 2, ghost: 1 });
    expect(by(r, "u1").noShows).toBe(2);
    expect(by(r, "ghost")).toMatchObject({ matches: 0, noShows: 1 });
  });

  it("returns a stable order: most goals first, ties by matches then id", () => {
    const r = aggregateCommunityStats([match({ events: [{ type: "GOAL", scorerId: "u2", assistId: null }] })], {});
    expect(r.players[0]!.userId).toBe("u2");
  });

  it("handles an empty community without dividing by zero", () => {
    const r = aggregateCommunityStats([], {});
    expect(r.totals).toEqual({ matches: 0, goals: 0, playSeconds: 0, players: 0, rooms: 0 });
    expect(r.players).toEqual([]);
  });
});
