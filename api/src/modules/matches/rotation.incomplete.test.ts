import { describe, it, expect } from "vitest";
import { computeRotation } from "./rotation.service.js";
import type { DrawTeamSnapshot } from "./rotation.service.js";

// An incomplete team in the queue (players left over by the draw, or by a tie) is completed with
// players of the team(s) that just left the court, instead of swapping players between full teams.

function makeTeam(id: string, playerIds: string[], queuePosition: number | null, consecutiveWins = 0): DrawTeamSnapshot {
  return { id, playerIds, queuePosition, consecutiveWins };
}
const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

/** Rebuild the teams after a rotation (players moved by the swap/transfer records, new court/queue) */
function applyLocally(teams: DrawTeamSnapshot[], result: ReturnType<typeof computeRotation>): DrawTeamSnapshot[] {
  const pid = new Map<string, string[]>(teams.map((t) => [t.id, t.playerIds.slice()]));
  for (const s of result.swaps) {
    const out = pid.get(s.teamId)!;
    const partner = pid.get(s.withTeamId)!;
    pid.set(s.teamId, out.filter((p) => !s.outPlayerIds.includes(p)).concat(s.inPlayerIds));
    pid.set(s.withTeamId, partner.filter((p) => !s.inPlayerIds.includes(p)).concat(s.outPlayerIds));
  }
  return teams.map((t) => {
    const court = result.courtAfter.indexOf(t.id);
    const queue = result.queueAfter.indexOf(t.id);
    return {
      id: t.id,
      playerIds: pid.get(t.id)!,
      queuePosition: court !== -1 ? null : queue + 1,
      consecutiveWins: result.consecutiveWinsAfter[t.id] ?? t.consecutiveWins,
    };
  });
}
const sizeOf = (r: ReturnType<typeof computeRotation>, teams: DrawTeamSnapshot[], teamId: string) =>
  applyLocally(teams, r).find((t) => t.id === teamId)!.playerIds.length;
const everyone = (teams: DrawTeamSnapshot[]) => teams.flatMap((t) => t.playerIds);

describe("incomplete last barrier, WIN (the example from the test)", () => {
  const teams = [
    makeTeam("W", ids("w", 4), null, 0),
    makeTeam("L", ids("l", 4), null, 0),
    makeTeam("Q1", ids("a", 4), 1),
    makeTeam("Q2", ids("b", 4), 2),
    makeTeam("Q3", ids("c", 2), 3),
  ];
  const run = () => computeRotation({ winnerTeamId: "W", winnerRule: "ALWAYS", maxStarsPerTeam: 3, teams, weights: {}, teamSize: 4 });

  it("the loser gives the missing players to the incomplete last barrier (a transfer, not a swap)", () => {
    const r = run();
    expect(r.swaps).toHaveLength(1);
    expect(r.swaps[0]).toMatchObject({ teamId: "L", withTeamId: "Q3", inPlayerIds: [] });
    expect(r.swaps[0]!.outPlayerIds).toHaveLength(2);
    expect(sizeOf(r, teams, "Q3")).toBe(4);
    expect(sizeOf(r, teams, "L")).toBe(2);
  });

  it("order: winner stays, Q1 enters, the completed team moves up one barrier, the loser (now with 2) is the new last barrier", () => {
    const r = run();
    expect(r.courtAfter).toEqual(["W", "Q1"]);
    expect(r.queueAfter).toEqual(["Q2", "Q3", "L"]);
  });

  it("nobody is lost or duplicated", () => {
    const after = applyLocally(teams, run());
    expect(new Set(everyone(after))).toEqual(new Set(everyone(teams)));
    expect(everyone(after)).toHaveLength(18);
  });
});

describe("incomplete last barrier, DRAW (one from each team completes it, then they wait)", () => {
  const teams = [
    makeTeam("A", ids("a", 4), null, 1),
    makeTeam("B", ids("b", 4), null, 0),
    makeTeam("Q1", ids("c", 4), 1),
    makeTeam("Q2", ids("d", 4), 2),
    makeTeam("Q3", ids("e", 2), 3),
  ];
  const run = (t = teams) => computeRotation({ winnerTeamId: null, winnerRule: "ALWAYS", maxStarsPerTeam: 3, teams: t, weights: {}, teamSize: 4 });

  it("takes 1 player from each exiting team (the team was missing 2)", () => {
    const r = run();
    expect(r.swaps).toHaveLength(2);
    expect(r.swaps.map((s) => s.withTeamId)).toEqual(["Q3", "Q3"]);
    expect(r.swaps.map((s) => s.teamId).sort()).toEqual(["A", "B"]);
    expect(r.swaps.every((s) => s.outPlayerIds.length === 1 && s.inPlayerIds.length === 0)).toBe(true);
    expect(sizeOf(r, teams, "Q3")).toBe(4);
    expect(sizeOf(r, teams, "A")).toBe(3);
    expect(sizeOf(r, teams, "B")).toBe(3);
  });

  it("Q1 and Q2 enter the court; the completed team moves up; the two incomplete teams go to the end", () => {
    const r = run();
    expect(r.courtAfter).toEqual(["Q1", "Q2"]);
    expect(r.queueAfter[0]).toBe("Q3");
    expect([...r.queueAfter.slice(1)].sort()).toEqual(["A", "B"]);
  });

  it("which of the two incomplete teams waits first is drawn (like par ou ímpar), not always the same", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) seen.add(run().queueAfter.slice(1).join(","));
    expect(seen.size).toBe(2);
  });

  it("when the missing number is odd (3 of 4), the split is 2 and 1", () => {
    const t3 = [...teams.slice(0, 3), makeTeam("Q3", ids("e", 1), 3)].map((t) => (t.id === "Q3" ? t : t));
    const r = run([teams[0]!, teams[1]!, teams[2]!, makeTeam("Q3", ids("e", 1), 2)]);
    expect(r.swaps.map((s) => s.outPlayerIds.length).sort()).toEqual([1, 2]);
    expect(t3.length).toBe(4);
  });
});

describe("an incomplete team that would ENTER the court is completed first (the court is always complete)", () => {
  it("n=1: the only queued team is incomplete: the loser completes it and it enters the court", () => {
    const teams = [makeTeam("W", ids("w", 4), null, 0), makeTeam("L", ids("l", 4), null, 0), makeTeam("Q1", ids("c", 3), 1)];
    const r = computeRotation({ winnerTeamId: "W", winnerRule: "ALWAYS", maxStarsPerTeam: 3, teams, weights: {}, teamSize: 4 });
    expect(r.courtAfter).toEqual(["W", "Q1"]);
    expect(sizeOf(r, teams, "Q1")).toBe(4);
    expect(r.queueAfter).toEqual(["L"]);
    expect(sizeOf(r, teams, "L")).toBe(3);
  });

  it("n=1 and a draw: one exiting team completes Q1, the other stays on court", () => {
    const teams = [makeTeam("A", ids("a", 4), null, 0), makeTeam("B", ids("b", 4), null, 0), makeTeam("Q1", ids("c", 2), 1)];
    const r = computeRotation({ winnerTeamId: null, winnerRule: "ALWAYS", maxStarsPerTeam: 3, teams, weights: {}, teamSize: 4 });
    expect(sizeOf(r, teams, "Q1")).toBe(4);
    const staying = r.courtAfter.find((id) => id !== "Q1")!;
    expect(sizeOf(r, teams, staying)).toBe(4);
    expect(r.queueAfter).toHaveLength(1);
  });

  it("two incomplete teams in a 2-team queue: both are completed", () => {
    const teams = [makeTeam("W", ids("w", 4), null, 0), makeTeam("L", ids("l", 4), null, 0), makeTeam("Q1", ids("a", 3), 1), makeTeam("Q2", ids("b", 3), 2)];
    const r = computeRotation({ winnerTeamId: "W", winnerRule: "ALWAYS", maxStarsPerTeam: 3, teams, weights: {}, teamSize: 4 });
    expect(r.courtAfter).toEqual(["W", "Q1"]);
    expect(sizeOf(r, teams, "Q1")).toBe(4);
    expect(sizeOf(r, teams, "Q2")).toBe(4);
    expect(sizeOf(r, teams, "L")).toBe(2);
  });
});

describe("all teams complete: the swap between teams still applies", () => {
  it("a WIN swaps 2 players between the loser and the last barrier", () => {
    const teams = [makeTeam("W", ids("w", 4), null, 0), makeTeam("L", ids("l", 4), null, 0), makeTeam("Q1", ids("a", 4), 1), makeTeam("Q2", ids("b", 4), 2)];
    const r = computeRotation({ winnerTeamId: "W", winnerRule: "ALWAYS", maxStarsPerTeam: 3, teams, weights: {}, teamSize: 4 });
    expect(r.swaps).toHaveLength(1);
    expect(r.swaps[0]!.inPlayerIds).toHaveLength(2);
    expect(r.swaps[0]!.outPlayerIds).toHaveLength(2);
  });

  it("teamSize is inferred from the teams when it is not given (older callers)", () => {
    const teams = [makeTeam("W", ids("w", 4), null, 0), makeTeam("L", ids("l", 4), null, 0), makeTeam("Q1", ids("a", 4), 1), makeTeam("Q2", ids("b", 2), 2)];
    const r = computeRotation({ winnerTeamId: "W", winnerRule: "ALWAYS", maxStarsPerTeam: 3, teams, weights: {} });
    expect(r.swaps[0]!.inPlayerIds).toEqual([]);
  });
});

describe("simulation: any sequence of results keeps every player exactly once and the court complete", () => {
  it("300 random rooms x 25 matches", () => {
    for (let room = 0; room < 300; room++) {
      const teamSize = 2 + Math.floor(Math.random() * 4); // 2..5
      const completeTeams = 3 + Math.floor(Math.random() * 3); // 3..5 complete teams
      const leftover = Math.floor(Math.random() * teamSize); // 0..teamSize-1
      let teams: DrawTeamSnapshot[] = [];
      let p = 0;
      for (let t = 0; t < completeTeams; t++) {
        teams.push(makeTeam(`T${t}`, Array.from({ length: teamSize }, () => `p${p++}`), t < 2 ? null : t - 1));
      }
      if (leftover > 0) teams.push(makeTeam("TL", Array.from({ length: leftover }, () => `p${p++}`), completeTeams - 1));
      const total = p;
      for (let m = 0; m < 25; m++) {
        const court = teams.filter((t) => t.queuePosition === null).map((t) => t.id);
        const roll = Math.random();
        const winner = roll < 0.25 ? null : court[roll < 0.62 ? 0 : 1]!;
        const r = computeRotation({
          winnerTeamId: winner,
          winnerRule: Math.random() < 0.5 ? "ALWAYS" : "MAX_2_WINS",
          maxStarsPerTeam: 3,
          teams,
          weights: {},
          teamSize,
        });
        teams = applyLocally(teams, r);
        const flat = everyone(teams);
        expect(flat.length).toBe(total);
        expect(new Set(flat).size).toBe(total);
        for (const id of r.courtAfter) expect(teams.find((t) => t.id === id)!.playerIds.length).toBe(teamSize);
        for (const t of teams) expect(t.playerIds.length).toBeGreaterThanOrEqual(1);
        const qp = teams.filter((t) => t.queuePosition !== null).map((t) => t.queuePosition as number).sort((a, b) => a - b);
        expect(qp).toEqual(qp.map((_, i) => i + 1));
      }
    }
  });
});
