export interface StatMatch {
  roomId: string;
  teamAId: string;
  teamBId: string;
  teamAPlayerIds: string[];
  teamBPlayerIds: string[];
  winnerTeamId: string | null;
  elapsedSeconds: number;
  /** Only events that were not undone */
  events: { type: "GOAL" | "OWN_GOAL"; scorerId: string | null; assistId: string | null }[];
}

export interface PlayerStat {
  userId: string;
  matches: number;
  wins: number;
  goals: number;
  assists: number;
  /** Distinct finished rooms of the community the player played in */
  rooms: number;
  /** Times the player was marked absent after confirming */
  noShows: number;
}

export interface CommunityStats {
  totals: { matches: number; goals: number; playSeconds: number; players: number; rooms: number };
  players: PlayerStat[];
}

/**
 * Pure aggregation over the finished matches of a community's rooms. Kept free of the database so the
 * rules (own goals, draws, no-shows) are tested directly.
 */
export function aggregateCommunityStats(matches: StatMatch[], noShows: Record<string, number>): CommunityStats {
  const players = new Map<string, PlayerStat & { roomSet: Set<string> }>();
  const get = (userId: string) => {
    let p = players.get(userId);
    if (!p) {
      p = { userId, matches: 0, wins: 0, goals: 0, assists: 0, rooms: 0, noShows: 0, roomSet: new Set() };
      players.set(userId, p);
    }
    return p;
  };

  const roomIds = new Set<string>();
  let goals = 0;
  let playSeconds = 0;

  for (const m of matches) {
    roomIds.add(m.roomId);
    playSeconds += m.elapsedSeconds;
    goals += m.events.length; // own goals count for the scoreboard...

    for (const [ids, teamId] of [[m.teamAPlayerIds, m.teamAId], [m.teamBPlayerIds, m.teamBId]] as const) {
      for (const id of new Set(ids)) {
        const p = get(id);
        p.matches += 1;
        p.roomSet.add(m.roomId);
        if (m.winnerTeamId !== null && m.winnerTeamId === teamId) p.wins += 1;
      }
    }

    for (const e of m.events) {
      // ...but only real goals are credited to a player
      if (e.type === "GOAL" && e.scorerId) get(e.scorerId).goals += 1;
      if (e.type === "GOAL" && e.assistId) get(e.assistId).assists += 1;
    }
  }

  for (const [userId, n] of Object.entries(noShows)) get(userId).noShows = n;

  const list: PlayerStat[] = [...players.values()]
    .map(({ roomSet, ...p }) => ({ ...p, rooms: roomSet.size }))
    .sort((a, b) => b.goals - a.goals || b.matches - a.matches || a.userId.localeCompare(b.userId));

  return {
    totals: { matches: matches.length, goals, playSeconds, players: players.size, rooms: roomIds.size },
    players: list,
  };
}
