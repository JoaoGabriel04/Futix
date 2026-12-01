import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";

// ── mock prisma ────────────────────────────────────────────────────────────────
// vi.hoisted() runs before module imports, ensuring the mock objects exist
// by the time vi.mock's factory is executed. This is required for ESM.

const { prismaMock } = vi.hoisted(() => {
  const prismaMock = {
    roomMember: { findFirst: vi.fn(), findMany: vi.fn() },
    room: { findUnique: vi.fn(), update: vi.fn() },
    draw: { findFirst: vi.fn() },
    match: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    matchEvent: {
      updateMany: vi.fn(),
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    rotation: { create: vi.fn() },
    playerWeight: { findMany: vi.fn() },
    drawTeam: { update: vi.fn() },
    $transaction: vi.fn(),
  };
  return { prismaMock };
});

vi.mock("../../lib/prisma.js", () => ({
  prisma: prismaMock,
}));

vi.mock("../../socket.js", () => ({
  getIo: () => ({ to: () => ({ emit: vi.fn() }) }),
}));

// Import service AFTER vi.mock declarations so the module receives the mocked prisma.
import {
  startMatch,
  pauseMatch,
  resumeMatch,
  restartMatch,
  addGoal,
  undoLastGoal,
  endMatch,
} from "./matches.service.js";
import { GOALS_TO_WIN } from "@fut/shared";

// ── fixtures ───────────────────────────────────────────────────────────────────

const ROOM_ID = "room-1";
const MATCH_ID = "match-1";
const USER_ORG = "user-org";
const TEAM_A_ID = "team-a";
const TEAM_B_ID = "team-b";
const PLAYER_A1 = "player-a1";
const PLAYER_A2 = "player-a2";
const PLAYER_B1 = "player-b1";
const PLAYER_B2 = "player-b2";

const FAKE_ROOM_DRAWN = {
  id: ROOM_ID,
  status: "DRAWN" as const,
  matchMinutes: 10,
};

const FAKE_ROOM_LIVE = {
  id: ROOM_ID,
  status: "LIVE" as const,
  matchMinutes: 10,
};

const FAKE_DRAW = {
  id: "draw-1",
  roomId: ROOM_ID,
  createdAt: new Date(),
  teams: [
    { id: TEAM_A_ID, queuePosition: null, playerIds: [PLAYER_A1, PLAYER_A2] },
    { id: TEAM_B_ID, queuePosition: null, playerIds: [PLAYER_B1, PLAYER_B2] },
  ],
};

function makeMatch(overrides: Partial<{
  id: string;
  status: "LIVE" | "PAUSED" | "FINISHED";
  scoreA: number;
  scoreB: number;
  elapsedSeconds: number;
  startedAt: Date;
  endReason: "GOALS" | "TIME" | "MANUAL" | null;
  winnerTeamId: string | null;
  endedAt: Date | null;
}> = {}) {
  return {
    id: overrides.id ?? MATCH_ID,
    roomId: ROOM_ID,
    number: 1,
    teamAId: TEAM_A_ID,
    teamBId: TEAM_B_ID,
    teamAPlayerIds: [PLAYER_A1, PLAYER_A2],
    teamBPlayerIds: [PLAYER_B1, PLAYER_B2],
    limitSeconds: 600,
    status: overrides.status ?? "LIVE",
    startedAt: overrides.startedAt ?? new Date(Date.now() - 30_000),
    elapsedSeconds: overrides.elapsedSeconds ?? 0,
    scoreA: overrides.scoreA ?? 0,
    scoreB: overrides.scoreB ?? 0,
    winnerTeamId: overrides.winnerTeamId ?? null,
    endReason: overrides.endReason ?? null,
    endedAt: overrides.endedAt ?? null,
    createdById: USER_ORG,
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// Tests
// ══════════════════════════════════════════════════════════════════════════════

describe("startMatch — R22", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // nobody marked absent / removed / gone, unless a test says otherwise
    prismaMock.roomMember.findMany.mockResolvedValue([]);
  });

  // QA: a NO_SHOW player kept coming back on court because the rosters were copied
  // straight from the DrawTeam rows.
  it("keeps absent, removed and departed players off the match rosters", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });
    prismaMock.roomMember.findMany.mockResolvedValue([{ userId: PLAYER_A2 }, { userId: PLAYER_B1 }]);
    prismaMock.room.findUnique.mockResolvedValue(FAKE_ROOM_DRAWN);
    prismaMock.match.findFirst.mockResolvedValue(null);
    prismaMock.draw.findFirst.mockResolvedValue(FAKE_DRAW);
    prismaMock.match.count.mockResolvedValue(0);

    const create = vi.fn().mockResolvedValue(makeMatch({ status: "LIVE" }));
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) =>
      cb({
        ...prismaMock,
        match: { ...prismaMock.match, create },
        room: { ...prismaMock.room, update: vi.fn() },
      } as unknown as typeof prismaMock),
    );

    await startMatch(USER_ORG, ROOM_ID);

    expect(prismaMock.roomMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: { in: ["NO_SHOW", "REMOVED", "LEFT"] } }),
      }),
    );
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        teamAPlayerIds: [PLAYER_A1],
        teamBPlayerIds: [PLAYER_B2],
      }),
    });
  });

  // Test 1: NOT_ORGANIZER
  it("throws NOT_ORGANIZER (403) when caller is not org/co-org", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue(null);

    await expect(startMatch("non-org", ROOM_ID)).rejects.toMatchObject({
      code: "NOT_ORGANIZER",
      status: 403,
    });
  });

  // Test 2: ROOM_NOT_STARTED when room is OPEN
  it("throws ROOM_NOT_STARTED (400) when room is OPEN", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });
    prismaMock.room.findUnique.mockResolvedValue({ ...FAKE_ROOM_DRAWN, status: "OPEN" });

    await expect(startMatch(USER_ORG, ROOM_ID)).rejects.toMatchObject({
      code: "ROOM_NOT_STARTED",
      status: 400,
    });
  });

  // Test 3: MATCH_IN_PROGRESS when a match is already LIVE
  it("throws MATCH_IN_PROGRESS (409) when a match is already LIVE", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });
    prismaMock.room.findUnique.mockResolvedValue(FAKE_ROOM_LIVE);
    prismaMock.match.findFirst.mockResolvedValue({ id: "existing-match" });

    await expect(startMatch(USER_ORG, ROOM_ID)).rejects.toMatchObject({
      code: "MATCH_IN_PROGRESS",
      status: 409,
    });
  });

  // Test 4: succeeds for DRAWN room — creates Match, room becomes LIVE
  it("succeeds for room DRAWN — creates Match, room status becomes LIVE in transaction", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });
    prismaMock.room.findUnique.mockResolvedValue(FAKE_ROOM_DRAWN);
    prismaMock.match.findFirst.mockResolvedValue(null);
    prismaMock.draw.findFirst.mockResolvedValue(FAKE_DRAW);
    prismaMock.match.count.mockResolvedValue(0);

    const createdMatch = makeMatch({ status: "LIVE" });

    // Simulate $transaction: executes the callback and updates room
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) => {
      const txMock = {
        ...prismaMock,
        match: { ...prismaMock.match, create: vi.fn().mockResolvedValue(createdMatch) },
        room: { ...prismaMock.room, update: vi.fn().mockResolvedValue({ ...FAKE_ROOM_DRAWN, status: "LIVE" }) },
      };
      return cb(txMock);
    });

    const result = await startMatch(USER_ORG, ROOM_ID);

    expect(result).toMatchObject({
      id: MATCH_ID,
      roomId: ROOM_ID,
      status: "LIVE",
      number: 1,
    });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
  });

  // Test 5: succeeds for LIVE room (re-entry after match finished) — room stays LIVE
  it("succeeds for room LIVE (re-entry after match finished) — room stays LIVE", async () => {
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });
    prismaMock.room.findUnique.mockResolvedValue(FAKE_ROOM_LIVE);
    prismaMock.match.findFirst.mockResolvedValue(null);
    prismaMock.draw.findFirst.mockResolvedValue(FAKE_DRAW);
    prismaMock.match.count.mockResolvedValue(2);

    const createdMatch = makeMatch({ status: "LIVE", id: "match-3" });

    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) => {
      const txMock = {
        ...prismaMock,
        match: { ...prismaMock.match, create: vi.fn().mockResolvedValue(createdMatch) },
        room: { ...prismaMock.room, update: vi.fn() },
      };
      const result = await cb(txMock);
      // Verify room.update was NOT called (room already LIVE)
      expect(txMock.room.update).not.toHaveBeenCalled();
      return result;
    });

    const result = await startMatch(USER_ORG, ROOM_ID);

    expect(result).toMatchObject({ status: "LIVE" });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
  });
});

describe("addGoal — R24/R25", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Test 6: MATCH_PAUSED
  it("throws MATCH_PAUSED (409) when match is paused", async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "PAUSED" }));

    await expect(addGoal(USER_ORG, MATCH_ID, { teamId: TEAM_A_ID, scorerId: PLAYER_A1 }))
      .rejects.toMatchObject({ code: "MATCH_PAUSED", status: 409 });
  });

  // Test 7: MATCH_FINISHED
  it("throws MATCH_FINISHED (409) when match is already finished", async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "FINISHED" }));

    await expect(addGoal(USER_ORG, MATCH_ID, { teamId: TEAM_A_ID, scorerId: PLAYER_A1 }))
      .rejects.toMatchObject({ code: "MATCH_FINISHED", status: 409 });
  });

  // Test 8: INVALID_SCORER
  it("throws INVALID_SCORER (422) when scorerId not in team's player ids", async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "LIVE" }));
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });

    await expect(
      addGoal(USER_ORG, MATCH_ID, { teamId: TEAM_A_ID, scorerId: "unknown-player" }),
    ).rejects.toMatchObject({ code: "INVALID_SCORER", status: 422 });
  });

  // Test 9: scores correctly and updates scoreA/scoreB
  it("scores correctly and updates scoreA/scoreB", async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "LIVE", scoreA: 0, scoreB: 0 }));
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });

    const updatedMatch = makeMatch({ status: "LIVE", scoreA: 1, scoreB: 0 });

    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) => {
      const txMock = {
        ...prismaMock,
        matchEvent: {
          ...prismaMock.matchEvent,
          create: vi.fn().mockResolvedValue({}),
          findMany: vi.fn().mockResolvedValue([
            { type: "GOAL", teamId: TEAM_A_ID },
          ]),
        },
        match: {
          ...prismaMock.match,
          update: vi.fn().mockResolvedValue(updatedMatch),
        },
      };
      return cb(txMock);
    });

    const result = await addGoal(USER_ORG, MATCH_ID, { teamId: TEAM_A_ID, scorerId: PLAYER_A1 });

    expect(result.scoreA).toBe(1);
    expect(result.scoreB).toBe(0);
    expect(result.status).toBe("LIVE");
  });

  // Test 10: when score reaches GOALS_TO_WIN (2), match is finished with endReason=GOALS
  it(`when score reaches GOALS_TO_WIN (${GOALS_TO_WIN}), match is finished with endReason=GOALS`, async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "LIVE", scoreA: GOALS_TO_WIN - 1, scoreB: 0 }));
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });
    prismaMock.rotation.create.mockResolvedValue({});

    const finishedMatch = makeMatch({
      status: "FINISHED",
      scoreA: GOALS_TO_WIN,
      scoreB: 0,
      endReason: "GOALS",
      winnerTeamId: TEAM_A_ID,
      endedAt: new Date(),
    });

    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) => {
      // Build the events list: GOALS_TO_WIN goals for team A
      const events = Array.from({ length: GOALS_TO_WIN }, () => ({ type: "GOAL", teamId: TEAM_A_ID }));
      const txMock = {
        ...prismaMock,
        matchEvent: {
          ...prismaMock.matchEvent,
          create: vi.fn().mockResolvedValue({}),
          findMany: vi.fn().mockResolvedValue(events),
        },
        match: {
          ...prismaMock.match,
          update: vi.fn().mockResolvedValue(finishedMatch),
        },
        room: {
          ...prismaMock.room,
          findUnique: vi.fn().mockResolvedValue({
            winnerRule: "MAX_2_WINS",
            maxStarsPerTeam: 3,
            ownerId: "owner-1",
          }),
        },
        draw: {
          ...prismaMock.draw,
          findFirst: vi.fn().mockResolvedValue({
            teams: [
              { id: TEAM_A_ID, playerIds: [PLAYER_A1, PLAYER_A2], queuePosition: null, consecutiveWins: 0 },
              { id: TEAM_B_ID, playerIds: [PLAYER_B1, PLAYER_B2], queuePosition: null, consecutiveWins: 0 },
            ],
          }),
        },
        playerWeight: {
          ...prismaMock.playerWeight,
          findMany: vi.fn().mockResolvedValue([]),
        },
        rotation: {
          ...prismaMock.rotation,
          create: vi.fn().mockResolvedValue({}),
        },
        drawTeam: {
          ...prismaMock.drawTeam,
          update: vi.fn().mockResolvedValue({}),
        },
      };
      return cb(txMock);
    });

    const result = await addGoal(USER_ORG, MATCH_ID, { teamId: TEAM_A_ID, scorerId: PLAYER_A1 });

    expect(result.status).toBe("FINISHED");
    expect(result.endReason).toBe("GOALS");
    expect(result.winnerTeamId).toBe(TEAM_A_ID);
    expect(result.scoreA).toBe(GOALS_TO_WIN);
  });

  // Test 11: Concurrency test — second addGoal on an already-FINISHED match is rejected
  it("(concurrency) second addGoal after match reaches GOALS_TO_WIN throws MATCH_FINISHED (409)", async () => {
    // First call: match is LIVE with score 1-0, adding a goal finishes it
    prismaMock.match.findUnique.mockResolvedValueOnce(
      makeMatch({ status: "LIVE", scoreA: 1, scoreB: 0 }),
    );
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });
    prismaMock.$transaction.mockResolvedValueOnce(
      makeMatch({ status: "FINISHED", scoreA: 2, scoreB: 0, endReason: "GOALS", winnerTeamId: TEAM_A_ID, endedAt: new Date() }),
    );
    prismaMock.rotation.create.mockResolvedValue({});
    await addGoal(USER_ORG, MATCH_ID, { teamId: TEAM_A_ID, scorerId: PLAYER_A1 });

    // Second call: match is now FINISHED — should throw
    prismaMock.match.findUnique.mockResolvedValueOnce(
      makeMatch({ status: "FINISHED", scoreA: 2, scoreB: 0, endReason: "GOALS", winnerTeamId: TEAM_A_ID, endedAt: new Date() }),
    );
    await expect(
      addGoal(USER_ORG, MATCH_ID, { teamId: TEAM_A_ID, scorerId: PLAYER_A1 }),
    ).rejects.toMatchObject({ code: "MATCH_FINISHED", status: 409 });
  });
});

describe("undoLastGoal — R31", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Test 12: marks most recent event as undone and decrements score
  it("marks most recent event as undone and decrements score", async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "LIVE", scoreA: 1, scoreB: 0 }));
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });

    const updatedMatch = makeMatch({ status: "LIVE", scoreA: 0, scoreB: 0 });

    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) => {
      const txMock = {
        ...prismaMock,
        matchEvent: {
          ...prismaMock.matchEvent,
          findFirst: vi.fn().mockResolvedValue({ id: "event-1" }),
          update: vi.fn().mockResolvedValue({}),
          findMany: vi.fn().mockResolvedValue([]), // after undo, no active events
        },
        match: {
          ...prismaMock.match,
          update: vi.fn().mockResolvedValue(updatedMatch),
        },
      };
      return cb(txMock);
    });

    const result = await undoLastGoal(USER_ORG, MATCH_ID);

    expect(result.scoreA).toBe(0);
    expect(result.scoreB).toBe(0);
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
  });

  // Test 13: throws MATCH_FINISHED (409) on a finished match
  it("throws MATCH_FINISHED (409) on a finished match", async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "FINISHED" }));

    await expect(undoLastGoal(USER_ORG, MATCH_ID)).rejects.toMatchObject({
      code: "MATCH_FINISHED",
      status: 409,
    });
  });
});

describe("pauseMatch — R30", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Test 14: transitions LIVE → PAUSED and accumulates elapsedSeconds
  it("transitions LIVE → PAUSED and accumulates elapsedSeconds", async () => {
    const startedAt = new Date(Date.now() - 60_000); // 60 seconds ago
    prismaMock.match.findUnique.mockResolvedValue(
      makeMatch({ status: "LIVE", startedAt, elapsedSeconds: 30 }),
    );
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });

    const updatedMatch = makeMatch({ status: "PAUSED", elapsedSeconds: 90 }); // 30 + 60

    let capturedData: { status: string; elapsedSeconds: number } | undefined;
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) => {
      const txMock = {
        ...prismaMock,
        match: {
          ...prismaMock.match,
          update: vi.fn().mockImplementation(({ data }: { data: { status: string; elapsedSeconds: number } }) => {
            capturedData = data;
            return Promise.resolve(updatedMatch);
          }),
        },
      };
      return cb(txMock);
    });

    const result = await pauseMatch(USER_ORG, MATCH_ID);

    expect(result.status).toBe("PAUSED");
    expect(result.elapsedSeconds).toBeGreaterThanOrEqual(80); // at least 30 + ~60s
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(capturedData?.status).toBe("PAUSED");
    expect(capturedData?.elapsedSeconds).toBeGreaterThanOrEqual(80);
  });
});

describe("resumeMatch — R30", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Test 15: transitions PAUSED → LIVE and resets startedAt
  it("transitions PAUSED → LIVE and resets startedAt", async () => {
    const oldStartedAt = new Date(Date.now() - 120_000);
    prismaMock.match.findUnique.mockResolvedValue(
      makeMatch({ status: "PAUSED", startedAt: oldStartedAt, elapsedSeconds: 120 }),
    );
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });

    const updatedMatch = makeMatch({ status: "LIVE", startedAt: new Date(), elapsedSeconds: 120 });

    let capturedData: { status: string; startedAt: Date } | undefined;
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) => {
      const txMock = {
        ...prismaMock,
        match: {
          ...prismaMock.match,
          update: vi.fn().mockImplementation(({ data }: { data: { status: string; startedAt: Date } }) => {
            capturedData = data;
            return Promise.resolve(updatedMatch);
          }),
        },
      };
      return cb(txMock);
    });

    const result = await resumeMatch(USER_ORG, MATCH_ID);

    expect(result.status).toBe("LIVE");
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(capturedData?.status).toBe("LIVE");
    // New startedAt should be recent (within 1 second of now)
    expect(Math.abs((capturedData?.startedAt?.getTime() ?? 0) - Date.now())).toBeLessThan(1000);
  });
});

describe("restartMatch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("zera placar, cronômetro e desfaz os gols de uma partida em andamento", async () => {
    prismaMock.match.findUnique.mockResolvedValue(
      makeMatch({ status: "LIVE", scoreA: 2, scoreB: 1, elapsedSeconds: 200 }),
    );
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });
    let data: Record<string, unknown> | undefined;
    const updateMany = vi.fn().mockResolvedValue({ count: 3 });
    prismaMock.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        ...prismaMock,
        matchEvent: { updateMany },
        match: {
          update: vi.fn().mockImplementation(({ data: d }: { data: Record<string, unknown> }) => {
            data = d;
            return Promise.resolve(makeMatch({ status: "LIVE", scoreA: 0, scoreB: 0, elapsedSeconds: 0 }));
          }),
        },
      }),
    );

    const result = await restartMatch(USER_ORG, MATCH_ID);

    expect(result.status).toBe("LIVE");
    expect(data).toMatchObject({ status: "LIVE", scoreA: 0, scoreB: 0, elapsedSeconds: 0 });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ matchId: MATCH_ID, undoneAt: null }) }),
    );
  });

  it("também reinicia uma partida pausada", async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "PAUSED", elapsedSeconds: 90 }));
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });
    prismaMock.$transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        ...prismaMock,
        matchEvent: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
        match: { update: vi.fn().mockResolvedValue(makeMatch({ status: "LIVE", elapsedSeconds: 0 })) },
      }),
    );
    const result = await restartMatch(USER_ORG, MATCH_ID);
    expect(result.status).toBe("LIVE");
  });

  it("recusa partida já encerrada", async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "FINISHED" }));
    await expect(restartMatch(USER_ORG, MATCH_ID)).rejects.toMatchObject({ code: "MATCH_FINISHED" });
  });

  it("recusa quem não é organizador", async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "LIVE" }));
    prismaMock.roomMember.findFirst.mockResolvedValue(null);
    await expect(restartMatch(USER_ORG, MATCH_ID)).rejects.toBeTruthy();
  });
});

describe("endMatch — R29", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Test 16: finishes match with MANUAL reason and correct winner
  it("finishes match with MANUAL reason and correct winner", async () => {
    prismaMock.match.findUnique.mockResolvedValue(
      makeMatch({ status: "LIVE", scoreA: 1, scoreB: 0 }),
    );
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });

    const finishedMatch = makeMatch({
      status: "FINISHED",
      scoreA: 1,
      scoreB: 0,
      endReason: "MANUAL",
      winnerTeamId: TEAM_A_ID,
      endedAt: new Date(),
    });

    let capturedData: { status: string; endReason: string; winnerTeamId: string | null } | undefined;
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) => {
      const txMock = {
        ...prismaMock,
        match: {
          ...prismaMock.match,
          update: vi.fn().mockImplementation(({ data }: { data: { status: string; endReason: string; winnerTeamId: string | null } }) => {
            capturedData = data;
            return Promise.resolve(finishedMatch);
          }),
        },
        rotation: {
          ...prismaMock.rotation,
          create: vi.fn().mockResolvedValue({}),
        },
        room: {
          ...prismaMock.room,
          findUnique: vi.fn().mockResolvedValue({
            winnerRule: "MAX_2_WINS",
            maxStarsPerTeam: 3,
            ownerId: "owner-1",
          }),
        },
        draw: {
          ...prismaMock.draw,
          findFirst: vi.fn().mockResolvedValue({
            teams: [
              { id: TEAM_A_ID, playerIds: [PLAYER_A1, PLAYER_A2], queuePosition: null, consecutiveWins: 0 },
              { id: TEAM_B_ID, playerIds: [PLAYER_B1, PLAYER_B2], queuePosition: null, consecutiveWins: 0 },
            ],
          }),
        },
        playerWeight: {
          ...prismaMock.playerWeight,
          findMany: vi.fn().mockResolvedValue([]),
        },
        drawTeam: {
          ...prismaMock.drawTeam,
          update: vi.fn().mockResolvedValue({}),
        },
      };
      return cb(txMock);
    });

    const result = await endMatch(USER_ORG, MATCH_ID);

    expect(result.status).toBe("FINISHED");
    expect(result.endReason).toBe("MANUAL");
    expect(result.winnerTeamId).toBe(TEAM_A_ID);
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(capturedData?.status).toBe("FINISHED");
    expect(capturedData?.endReason).toBe("MANUAL");
    expect(capturedData?.winnerTeamId).toBe(TEAM_A_ID);
  });

  // Players left over by the draw are now a real, incomplete team at the end of the queue. A draw made
  // before that change still has the old "Sem time" row (queuePosition -1): it is treated as the last team of
  // the queue, so ending a match neither fails (it used to answer 500) nor leaves those players out.
  it("an old 'Sem time' row (queuePosition -1) is treated as the last queued team: the match ends and the loser completes it", async () => {
    const LEFTOVER_ID = "team-leftover";
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "LIVE", scoreA: 1, scoreB: 0 }));
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });

    const rotationCreate = vi.fn().mockResolvedValue({});
    const drawTeamUpdate = vi.fn().mockResolvedValue({});
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) =>
      cb({
        ...prismaMock,
        match: {
          ...prismaMock.match,
          update: vi.fn().mockResolvedValue(
            makeMatch({ status: "FINISHED", scoreA: 1, scoreB: 0, endReason: "MANUAL", winnerTeamId: TEAM_A_ID, endedAt: new Date() }),
          ),
        },
        rotation: { ...prismaMock.rotation, create: rotationCreate },
        room: {
          ...prismaMock.room,
          findUnique: vi.fn().mockResolvedValue({ winnerRule: "MAX_2_WINS", maxStarsPerTeam: 3, ownerId: "owner-1" }),
        },
        draw: {
          ...prismaMock.draw,
          findFirst: vi.fn().mockResolvedValue({
            teams: [
              { id: TEAM_A_ID, playerIds: [PLAYER_A1, PLAYER_A2], queuePosition: null, consecutiveWins: 0 },
              { id: TEAM_B_ID, playerIds: [PLAYER_B1, PLAYER_B2], queuePosition: null, consecutiveWins: 0 },
              { id: LEFTOVER_ID, playerIds: ["player-left"], queuePosition: -1, consecutiveWins: 0 },
            ],
          }),
        },
        playerWeight: { ...prismaMock.playerWeight, findMany: vi.fn().mockResolvedValue([]) },
        drawTeam: { ...prismaMock.drawTeam, update: drawTeamUpdate },
      } as unknown as typeof prismaMock),
    );

    const result = await endMatch(USER_ORG, MATCH_ID);

    expect(result.status).toBe("FINISHED");
    expect(rotationCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ kind: "WIN" }) }),
    );
    // the incomplete team is part of the rotation now: it enters the court (queue of one) already complete
    const leftoverUpdate = drawTeamUpdate.mock.calls
      .map((c) => c[0] as { where: { id: string }; data: { queuePosition: number | null; playerIds: string[] } })
      .find((c) => c.where.id === LEFTOVER_ID);
    expect(leftoverUpdate?.data.queuePosition).toBeNull();
    expect(leftoverUpdate?.data.playerIds).toHaveLength(2);
  });

  it("throws MATCH_FINISHED (409) when match is already finished", async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "FINISHED" }));

    await expect(endMatch(USER_ORG, MATCH_ID)).rejects.toMatchObject({
      code: "MATCH_FINISHED",
      status: 409,
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Corridas de partida: duas requisições ao mesmo tempo
// ══════════════════════════════════════════════════════════════════════════════

describe("match races", () => {
  const raceError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError("unique constraint", { code, clientVersion: "5.22.0" });

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });
  });

  it("endMatch: the loser of two simultaneous ends gets 409 MATCH_FINISHED, not a 500", async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "LIVE" }));
    prismaMock.$transaction.mockRejectedValue(raceError("P2002")); // Rotation.matchId already taken

    await expect(endMatch(USER_ORG, MATCH_ID)).rejects.toMatchObject({ code: "MATCH_FINISHED", status: 409 });
  });

  it("startMatch: the loser of two simultaneous starts gets 409 MATCH_IN_PROGRESS, not a 500", async () => {
    prismaMock.roomMember.findMany.mockResolvedValue([]);
    prismaMock.room.findUnique.mockResolvedValue(FAKE_ROOM_DRAWN);
    prismaMock.match.findFirst.mockResolvedValue(null);
    prismaMock.draw.findFirst.mockResolvedValue(FAKE_DRAW);
    prismaMock.match.count.mockResolvedValue(0);
    prismaMock.$transaction.mockRejectedValue(raceError("P2002")); // same (room, number)

    await expect(startMatch(USER_ORG, ROOM_ID)).rejects.toMatchObject({ code: "MATCH_IN_PROGRESS", status: 409 });
  });

  it("endMatch: other database errors are not disguised", async () => {
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "LIVE" }));
    prismaMock.$transaction.mockRejectedValue(raceError("P2003"));

    await expect(endMatch(USER_ORG, MATCH_ID)).rejects.toMatchObject({ code: "P2003" });
  });
});

describe("match races — stale status inside the transaction", () => {
  const finishedInsideTx = () =>
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) =>
      cb({
        ...prismaMock,
        // by the time the transaction runs, a concurrent goal already finished the match
        match: { ...prismaMock.match, findUnique: vi.fn().mockResolvedValue({ status: "FINISHED" }) },
      } as unknown as typeof prismaMock),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });
    prismaMock.match.findUnique.mockResolvedValue(makeMatch({ status: "LIVE" }));
  });

  it("undoLastGoal: refuses (409) when the match finished after the pre-check, instead of un-scoring a finished match", async () => {
    finishedInsideTx();
    await expect(undoLastGoal(USER_ORG, MATCH_ID)).rejects.toMatchObject({ code: "MATCH_FINISHED", status: 409 });
  });

  it("addGoal: refuses (409) when the match finished after the pre-check", async () => {
    finishedInsideTx();
    await expect(
      addGoal(USER_ORG, MATCH_ID, { teamId: TEAM_A_ID, scorerId: PLAYER_A1 }),
    ).rejects.toMatchObject({ code: "MATCH_FINISHED", status: 409 });
  });
});

describe("startMatch — empty team", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.roomMember.findFirst.mockResolvedValue({ id: "m-1" });
    prismaMock.room.findUnique.mockResolvedValue(FAKE_ROOM_DRAWN);
    prismaMock.match.findFirst.mockResolvedValue(null);
    prismaMock.draw.findFirst.mockResolvedValue(FAKE_DRAW);
    prismaMock.match.count.mockResolvedValue(0);
  });

  it("refuses to start (400 TEAM_EMPTY) when everybody of a court team is gone", async () => {
    prismaMock.roomMember.findMany.mockResolvedValue([{ userId: PLAYER_B1 }, { userId: PLAYER_B2 }]);

    await expect(startMatch(USER_ORG, ROOM_ID)).rejects.toMatchObject({ code: "TEAM_EMPTY", status: 400 });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("an incomplete team (some players gone) still starts: the organizer sorts it out", async () => {
    prismaMock.roomMember.findMany.mockResolvedValue([{ userId: PLAYER_A1 }]);
    prismaMock.$transaction.mockImplementation(async (cb: (tx: typeof prismaMock) => Promise<unknown>) =>
      cb({
        ...prismaMock,
        match: { ...prismaMock.match, create: vi.fn().mockResolvedValue(makeMatch({ status: "LIVE" })) },
        room: { ...prismaMock.room, update: vi.fn() },
      } as unknown as typeof prismaMock),
    );

    await expect(startMatch(USER_ORG, ROOM_ID)).resolves.toMatchObject({ status: "LIVE" });
  });
});
