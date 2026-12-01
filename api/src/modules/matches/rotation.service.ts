import { randomInt } from "crypto";
import { WEIGHT_VALUE } from "@fut/shared";

// ── public interfaces ──────────────────────────────────────────────────────────

export interface DrawTeamSnapshot {
  id: string;
  playerIds: string[];
  queuePosition: number | null; // null = on court
  consecutiveWins: number;
}

export interface WeightMap {
  [userId: string]: "REGULAR" | "GOOD" | "STAR";
}

export interface ComputeRotationParams {
  winnerTeamId: string | null;
  winnerRule: "ALWAYS" | "MAX_2_WINS";
  maxStarsPerTeam: number;
  teams: DrawTeamSnapshot[]; // all teams from the latest Draw
  weights: WeightMap; // userId → level (missing = GOOD)
  /** Players per team. When omitted it is the size of the biggest team. */
  teamSize?: number;
  /**
   * What happens to the players when every team is complete (set by the organizer). AUTO swaps `count`
   * (1 or 2) players; MANUAL and NONE swap nobody here. Incomplete teams ignore this. Default: AUTO / 2.
   */
  redistribution?: { mode: "AUTO" | "MANUAL" | "NONE"; count: number };
}

export interface SwapRecord {
  teamId: string;
  withTeamId: string;
  outPlayerIds: string[];
  inPlayerIds: string[];
}

export interface RotationResult {
  kind: "WIN" | "DRAW" | "WIN_LIMIT" | "NONE";
  swaps: SwapRecord[];
  courtAfter: string[]; // team IDs on court
  queueAfter: string[]; // team IDs in queue, index 0 = position 1
  consecutiveWinsAfter: Record<string, number>; // teamId → consecutiveWins
}

// ── internal helpers ──────────────────────────────────────────────────────────

type MutableTeam = {
  id: string;
  playerIds: string[];
  consecutiveWins: number;
  queuePosition: number | null;
};

/**
 * R35 — swap `count` players (1 or 2) of outTeam with the closest-level players of partnerTeam.
 * Mutates outTeam.playerIds and partnerTeam.playerIds in-place. Returns the SwapRecord (null when a
 * team has nobody to swap).
 */
function r35Swap(
  outTeam: MutableTeam,
  partnerTeam: MutableTeam,
  weights: WeightMap,
  maxStarsPerTeam: number,
  count = 2,
): SwapRecord | null {
  const n = Math.min(count, outTeam.playerIds.length, partnerTeam.playerIds.length);
  if (n <= 0) return null;
  const MAX_ATTEMPTS = 20;
  const stars = (ids: string[]) => ids.filter((p) => (weights[p] ?? "GOOD") === "STAR").length;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const outPool = outTeam.playerIds.slice();
    const outChosen: string[] = [];
    for (let i = 0; i < n; i++) outChosen.push(outPool.splice(randomInt(outPool.length), 1)[0]!);

    // closest-level partner for each outgoing player, never the same partner twice
    let partnerPool = partnerTeam.playerIds.slice();
    const inChosen: string[] = [];
    for (const o of outChosen) {
      const p = pickClosestPartner(weights[o] ?? "GOOD", partnerPool, weights);
      if (p === null) break;
      inChosen.push(p);
      partnerPool = partnerPool.filter((x) => x !== p);
    }
    if (inChosen.length < n) continue;

    const isRelaxed = attempt === MAX_ATTEMPTS - 1;
    const newOut = outTeam.playerIds.filter((p) => !outChosen.includes(p)).concat(inChosen);
    const newPartner = partnerTeam.playerIds.filter((p) => !inChosen.includes(p)).concat(outChosen);
    if (!isRelaxed && (stars(newOut) > maxStarsPerTeam || stars(newPartner) > maxStarsPerTeam)) continue;

    outTeam.playerIds = newOut;
    partnerTeam.playerIds = newPartner;
    return { teamId: outTeam.id, withTeamId: partnerTeam.id, outPlayerIds: outChosen, inPlayerIds: inChosen };
  }

  // fallback: accept any swap without the stars constraint
  const outChosen = outTeam.playerIds.slice(0, n);
  const inChosen = partnerTeam.playerIds.slice(0, n);
  outTeam.playerIds = outTeam.playerIds.filter((p) => !outChosen.includes(p)).concat(inChosen);
  partnerTeam.playerIds = partnerTeam.playerIds.filter((p) => !inChosen.includes(p)).concat(outChosen);
  return { teamId: outTeam.id, withTeamId: partnerTeam.id, outPlayerIds: outChosen, inPlayerIds: inChosen };
}

/**
 * Moves `count` random players from `donor` to `recipient` (completes an incomplete team).
 * Tries to keep the recipient within maxStarsPerTeam; after 20 attempts takes whatever is left.
 * Mutates both teams. Recorded as a swap with no players coming back (inPlayerIds = []).
 */
function transferPlayers(
  donor: MutableTeam,
  recipient: MutableTeam,
  count: number,
  weights: WeightMap,
  maxStarsPerTeam: number,
): SwapRecord {
  const stars = (ids: string[]) => ids.filter((p) => (weights[p] ?? "GOOD") === "STAR").length;
  let chosen: string[] = [];
  for (let attempt = 0; attempt < 20; attempt++) {
    const pool = donor.playerIds.slice();
    chosen = [];
    for (let i = 0; i < count; i++) chosen.push(pool.splice(randomInt(pool.length), 1)[0]!);
    if (stars(recipient.playerIds.concat(chosen)) <= maxStarsPerTeam) break;
  }
  donor.playerIds = donor.playerIds.filter((p) => !chosen.includes(p));
  recipient.playerIds = recipient.playerIds.concat(chosen);
  return { teamId: donor.id, withTeamId: recipient.id, outPlayerIds: chosen, inPlayerIds: [] };
}

/**
 * Pick the player from candidates whose weight level is closest to targetLevel.
 * On tie, pick at random. Returns null if candidates is empty.
 */
function pickClosestPartner(
  targetLevel: "REGULAR" | "GOOD" | "STAR",
  candidates: string[],
  weights: WeightMap,
): string | null {
  if (candidates.length === 0) return null;

  const targetVal = WEIGHT_VALUE[targetLevel];

  let minDist = Infinity;
  for (const c of candidates) {
    const level: "REGULAR" | "GOOD" | "STAR" = weights[c] ?? "GOOD";
    const dist = Math.abs(WEIGHT_VALUE[level] - targetVal);
    if (dist < minDist) minDist = dist;
  }

  const tied = candidates.filter((c) => {
    const level: "REGULAR" | "GOOD" | "STAR" = weights[c] ?? "GOOD";
    return Math.abs(WEIGHT_VALUE[level] - targetVal) === minDist;
  });

  return tied[randomInt(tied.length)]!;
}

// ── main pure function ────────────────────────────────────────────────────────

export function computeRotation(params: ComputeRotationParams): RotationResult {
  const { winnerTeamId, winnerRule, maxStarsPerTeam, teams, weights } = params;
  const redistribution = params.redistribution ?? { mode: "AUTO" as const, count: 2 };
  const redistribute = (out: MutableTeam, partner: MutableTeam): SwapRecord[] => {
    if (redistribution.mode !== "AUTO") return [];
    const swap = r35Swap(out, partner, weights, maxStarsPerTeam, redistribution.count);
    return swap ? [swap] : [];
  };

  // Deep-clone teams so the function is pure (no input mutation)
  const mutableTeams: MutableTeam[] = teams.map((t) => ({
    id: t.id,
    playerIds: t.playerIds.slice(),
    consecutiveWins: t.consecutiveWins,
    queuePosition: t.queuePosition,
  }));

  const courtTeams = mutableTeams.filter((t) => t.queuePosition === null);
  const queueTeams = mutableTeams
    .filter((t) => t.queuePosition !== null)
    .sort((a, b) => (a.queuePosition as number) - (b.queuePosition as number));

  const n = queueTeams.length;

  // ── Case: no queue ──────────────────────────────────────────────────────────
  if (n === 0) {
    const consecutiveWinsAfter: Record<string, number> = {};
    for (const t of mutableTeams) {
      consecutiveWinsAfter[t.id] = t.consecutiveWins;
    }
    return {
      kind: "NONE",
      swaps: [],
      courtAfter: courtTeams.map((t) => t.id),
      queueAfter: [],
      consecutiveWinsAfter,
    };
  }

  // ── Determine rotation kind ─────────────────────────────────────────────────

  const winner = winnerTeamId ? mutableTeams.find((t) => t.id === winnerTeamId) ?? null : null;
  const loser = winnerTeamId ? courtTeams.find((t) => t.id !== winnerTeamId) ?? null : null;

  let kind: RotationResult["kind"];

  if (winner !== null && loser !== null) {
    // There is a winner
    const winsAfterThisMatch = winner.consecutiveWins + 1;
    if (winnerRule === "MAX_2_WINS" && winsAfterThisMatch >= 2) {
      kind = "WIN_LIMIT";
    } else {
      kind = "WIN";
    }
  } else {
    kind = "DRAW";
  }

  // ── Incomplete team in the queue: complete it with players of the team(s) leaving the court ──
  // (players left over by the draw, or by an earlier tie). Instead of swapping players between full
  // teams, the team that just lost (or both, on a tie) gives the missing players to the incomplete
  // team; the donors become the incomplete ones and wait. Court teams are always complete.
  const teamSize = params.teamSize ?? Math.max(...mutableTeams.map((t) => t.playerIds.length));
  const isIncomplete = (t: MutableTeam) => t.playerIds.length < teamSize;
  const bothExit = kind !== "WIN";
  // n=1 and both would exit: only one court team leaves (random), the other stays
  const leavingIdx = bothExit && n === 1 ? randomInt(2) : -1;
  const exiting: MutableTeam[] =
    kind === "WIN" ? [loser!] : n === 1 ? [courtTeams[leavingIdx]!] : [courtTeams[0]!, courtTeams[1]!];
  const entering: MutableTeam[] = kind === "WIN" || n === 1 ? [queueTeams[0]!] : [queueTeams[0]!, queueTeams[1]!];
  // who needs players: first the teams about to ENTER the court, then every other incomplete team of the
  // queue from the last barrier backwards. The missing players in total are always fewer than a team, so
  // the leaving team(s) can complete them all at once.
  const recipients: MutableTeam[] = [
    ...entering.filter(isIncomplete),
    ...queueTeams.filter((t) => !entering.includes(t) && isIncomplete(t)).reverse(),
  ];

  if (recipients.length > 0) {
    const swaps: SwapRecord[] = [];
    let extraToFirst = randomInt(2) === 0; // who gives the odd player (the "par ou ímpar")
    for (const r of recipients) {
      let need = teamSize - r.playerIds.length;
      if (exiting.length === 1) {
        const give = Math.min(need, exiting[0]!.playerIds.length - 1);
        if (give > 0) swaps.push(transferPlayers(exiting[0]!, r, give, weights, maxStarsPerTeam));
        continue;
      }
      const [first, second] = exiting as [MutableTeam, MutableTeam];
      const half = Math.floor(need / 2);
      let firstGives = half + (need % 2 === 1 && extraToFirst ? 1 : 0);
      let secondGives = need - firstGives;
      if (need % 2 === 1) extraToFirst = !extraToFirst;
      // a donor never gives its last player
      const capFirst = first.playerIds.length - 1;
      const capSecond = second.playerIds.length - 1;
      if (firstGives > capFirst) { secondGives += firstGives - capFirst; firstGives = capFirst; }
      if (secondGives > capSecond) { firstGives += secondGives - capSecond; secondGives = capSecond; }
      firstGives = Math.min(firstGives, capFirst);
      need = firstGives + secondGives;
      if (firstGives > 0) swaps.push(transferPlayers(first, r, firstGives, weights, maxStarsPerTeam));
      if (secondGives > 0) swaps.push(transferPlayers(second, r, secondGives, weights, maxStarsPerTeam));
    }

    if (kind === "WIN") {
      winner!.consecutiveWins = winner!.consecutiveWins + 1;
      loser!.consecutiveWins = 0;
    } else {
      for (const t of courtTeams) t.consecutiveWins = 0;
    }

    let courtAfter: string[];
    let queueAfter: string[];
    if (kind === "WIN") {
      courtAfter = [winner!.id, queueTeams[0]!.id];
      queueAfter = [...queueTeams.slice(1).map((t) => t.id), loser!.id];
    } else if (n === 1) {
      const staying = courtTeams[1 - leavingIdx]!;
      courtAfter = [staying.id, queueTeams[0]!.id];
      queueAfter = [exiting[0]!.id];
    } else {
      // both leave: the draw decides which one waits first
      const order = randomInt(2) === 0 ? [exiting[0]!, exiting[1]!] : [exiting[1]!, exiting[0]!];
      courtAfter = [queueTeams[0]!.id, queueTeams[1]!.id];
      queueAfter = [...queueTeams.slice(2).map((t) => t.id), order[0]!.id, order[1]!.id];
    }

    const consecutiveWinsAfter: Record<string, number> = {};
    for (const t of mutableTeams) consecutiveWinsAfter[t.id] = t.consecutiveWins;
    return { kind, swaps, courtAfter, queueAfter, consecutiveWinsAfter };
  }

  // ── WIN case (R32) ──────────────────────────────────────────────────────────
  if (kind === "WIN" && winner !== null && loser !== null) {
    winner.consecutiveWins = winner.consecutiveWins + 1;
    loser.consecutiveWins = 0;

    const qn = queueTeams[n - 1]!; // last barrier
    const q1 = queueTeams[0]!;     // first in queue (enters court)

    // R35: loser swaps with Q_n
    const swaps = redistribute(loser, qn);

    // Q_1 enters court. Loser goes to end of queue.
    // Q_1 leaves queue; Q_2..Q_n shift up; loser appended.
    const queueAfter: string[] = [
      ...queueTeams.slice(1).map((t) => t.id), // Q_2..Q_n
      loser.id,
    ];

    const consecutiveWinsAfter: Record<string, number> = {};
    for (const t of mutableTeams) {
      consecutiveWinsAfter[t.id] = t.consecutiveWins;
    }

    return {
      kind: "WIN",
      swaps,
      courtAfter: [winner.id, q1.id],
      queueAfter,
      consecutiveWinsAfter,
    };
  }

  // ── WIN_LIMIT and DRAW cases ────────────────────────────────────────────────
  // Both court teams exit. Reset consecutiveWins to 0.

  for (const t of courtTeams) {
    t.consecutiveWins = 0;
  }

  if (n === 1) {
    // Special case: n=1 — only one team in queue
    // Randomly pick which court team swaps with Q_1
    const q1 = queueTeams[0]!;
    const leavingIdx = randomInt(2); // 0 or 1
    const leaving = courtTeams[leavingIdx]!;
    const staying = courtTeams[1 - leavingIdx]!;

    const swaps = redistribute(leaving, q1);

    const consecutiveWinsAfter: Record<string, number> = {};
    for (const t of mutableTeams) {
      consecutiveWinsAfter[t.id] = t.consecutiveWins;
    }

    return {
      kind,
      swaps,
      courtAfter: [staying.id, q1.id],
      queueAfter: [leaving.id],
      consecutiveWinsAfter,
    };
  }

  // n >= 2: both court teams exit
  // Last two in queue: Q_{n-1} and Q_n (barriers for player swaps)
  const qnMinus1 = queueTeams[n - 2]!; // Q_{n-1}
  const qn = queueTeams[n - 1]!;        // Q_n

  // Randomly assign: one court team swaps with Q_{n-1}, the other with Q_n
  const pairChoice = randomInt(2); // 0 or 1
  const [exitA, exitB] = pairChoice === 0
    ? [courtTeams[0]!, courtTeams[1]!]
    : [courtTeams[1]!, courtTeams[0]!];

  const swapsA = redistribute(exitA, qnMinus1);
  const swapsB = redistribute(exitB, qn);

  // Q_1 and Q_2 enter court
  const q1 = queueTeams[0]!;
  const q2 = queueTeams[1]!;

  // Remaining queue: Q_3..Q_n (all except Q_1 and Q_2), then exiting court teams
  const remainingQueue = queueTeams.slice(2); // Q_3, Q_4, ..., Q_n

  // Randomize order of exiting teams at end of queue
  const exitOrder = randomInt(2) === 0 ? [exitA, exitB] : [exitB, exitA];

  const queueAfter: string[] = [
    ...remainingQueue.map((t) => t.id),
    exitOrder[0]!.id,
    exitOrder[1]!.id,
  ];

  const consecutiveWinsAfter: Record<string, number> = {};
  for (const t of mutableTeams) {
    consecutiveWinsAfter[t.id] = t.consecutiveWins;
  }

  return {
    kind,
    swaps: [...swapsA, ...swapsB],
    courtAfter: [q1.id, q2.id],
    queueAfter,
    consecutiveWinsAfter,
  };
}

// ── applyRotation ─────────────────────────────────────────────────────────────

export type PrismaTx = {
  drawTeam: {
    update: (args: {
      where: { id: string };
      data: { playerIds?: string[]; consecutiveWins?: number; queuePosition?: number | null };
    }) => Promise<unknown>;
  };
};

/**
 * Apply a RotationResult to the DB.
 * Must be called inside a Prisma transaction.
 */
export async function applyRotation(
  teams: DrawTeamSnapshot[],
  result: RotationResult,
  tx: PrismaTx,
): Promise<void> {
  // Build updated playerIds from swaps
  const playerIdsMap = new Map<string, string[]>(teams.map((t) => [t.id, t.playerIds.slice()]));

  for (const swap of result.swaps) {
    const outTeamIds = playerIdsMap.get(swap.teamId);
    const partnerIds = playerIdsMap.get(swap.withTeamId);
    if (outTeamIds && partnerIds) {
      const newOut = outTeamIds.filter((p) => !swap.outPlayerIds.includes(p)).concat(swap.inPlayerIds);
      const newPartner = partnerIds.filter((p) => !swap.inPlayerIds.includes(p)).concat(swap.outPlayerIds);
      playerIdsMap.set(swap.teamId, newOut);
      playerIdsMap.set(swap.withTeamId, newPartner);
    }
  }

  // Update each team
  for (const team of teams) {
    const newPlayerIds = playerIdsMap.get(team.id) ?? team.playerIds;
    const courtIdx = result.courtAfter.indexOf(team.id);
    const queueIdx = result.queueAfter.indexOf(team.id);

    let newQueuePosition: number | null;
    if (courtIdx !== -1) {
      newQueuePosition = null;
    } else if (queueIdx !== -1) {
      newQueuePosition = queueIdx + 1;
    } else {
      // team not in result (shouldn't happen) — keep original
      newQueuePosition = team.queuePosition;
    }

    const newConsecutiveWins = result.consecutiveWinsAfter[team.id] ?? team.consecutiveWins;

    await tx.drawTeam.update({
      where: { id: team.id },
      data: {
        playerIds: newPlayerIds,
        consecutiveWins: newConsecutiveWins,
        queuePosition: newQueuePosition,
      },
    });
  }
}
