import { prisma } from "../../lib/prisma.js";
import { findCommunityOrThrow, getMembership, makeError } from "./helpers.js";
import { aggregateCommunityStats, type CommunityStats, type StatMatch } from "./stats.js";

const MAX_PLAYERS = 100;
const RECENT_ROOMS = 5;

export interface CommunityStatsView {
  totals: CommunityStats["totals"];
  players: (CommunityStats["players"][number] & { name: string; nickname: string | null; avatarUrl: string | null })[];
  recentRooms: { id: string; title: string; startsAt: Date; matches: number; goals: number }[];
}

/**
 * Statistics of a community, computed on demand from the matches of its FINISHED rooms. Public
 * communities show them to anyone; a private one only to its active members.
 */
export async function getCommunityStats(slug: string, userId: string): Promise<CommunityStatsView> {
  const community = await findCommunityOrThrow(slug);
  if (community.visibility === "PRIVATE") {
    const me = await getMembership(community.id, userId);
    if (me?.status !== "ACTIVE") {
      throw makeError("As estatísticas desta comunidade são só para os membros.", 403, "COMMUNITY_PRIVATE");
    }
  }

  const rooms = await prisma.room.findMany({
    where: { communityId: community.id, status: "FINISHED", removedByAdminAt: null },
    select: { id: true, title: true, startsAt: true, deletedAt: true },
    orderBy: { startsAt: "desc" },
  });
  const roomIds = rooms.map((r) => r.id);
  if (roomIds.length === 0) {
    return { totals: { matches: 0, goals: 0, playSeconds: 0, players: 0, rooms: 0 }, players: [], recentRooms: [] };
  }

  const [matches, noShowRows] = await Promise.all([
    prisma.match.findMany({
      where: { roomId: { in: roomIds }, status: "FINISHED", removedByAdminAt: null },
      select: {
        roomId: true,
        teamAId: true,
        teamBId: true,
        teamAPlayerIds: true,
        teamBPlayerIds: true,
        winnerTeamId: true,
        elapsedSeconds: true,
        events: { where: { undoneAt: null }, select: { type: true, scorerId: true, assistId: true } },
      },
    }),
    prisma.roomMember.groupBy({
      by: ["userId"],
      where: { roomId: { in: roomIds }, status: "NO_SHOW" },
      _count: { _all: true },
    }),
  ]);

  const noShows: Record<string, number> = {};
  for (const row of noShowRows) noShows[row.userId] = row._count._all;

  const statMatches: StatMatch[] = matches;
  const stats = aggregateCommunityStats(statMatches, noShows);
  const top = stats.players.slice(0, MAX_PLAYERS);

  const users = await prisma.user.findMany({
    where: { id: { in: top.map((p) => p.userId) } },
    select: { id: true, name: true, nickname: true, avatarUrl: true },
  });
  const byId = new Map(users.map((u) => [u.id, u]));

  const perRoom = new Map<string, { matches: number; goals: number }>();
  for (const m of matches) {
    const cur = perRoom.get(m.roomId) ?? { matches: 0, goals: 0 };
    cur.matches += 1;
    cur.goals += m.events.length;
    perRoom.set(m.roomId, cur);
  }

  return {
    totals: stats.totals,
    players: top.map((p) => {
      const u = byId.get(p.userId);
      return { ...p, name: u?.name ?? "Jogador", nickname: u?.nickname ?? null, avatarUrl: u?.avatarUrl ?? null };
    }),
    // deleted rooms still count in the numbers above, but are not listed (they cannot be opened)
    recentRooms: rooms.filter((r) => !r.deletedAt).slice(0, RECENT_ROOMS).map((r) => ({
      id: r.id,
      title: r.title,
      startsAt: r.startsAt,
      matches: perRoom.get(r.id)?.matches ?? 0,
      goals: perRoom.get(r.id)?.goals ?? 0,
    })),
  };
}
