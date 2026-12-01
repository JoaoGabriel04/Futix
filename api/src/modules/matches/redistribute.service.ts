import { prisma } from "../../lib/prisma.js";
import { getIo } from "../../socket.js";
import type { SwapRecord } from "./rotation.service.js";

function makeError(message: string, status: number, code: string): Error & { status: number; code: string } {
  const error = new Error(message) as Error & { status: number; code: string };
  error.status = status;
  error.code = code;
  return error;
}

export interface PlayerSwap {
  playerId: string;
  withPlayerId: string;
}

/**
 * Manual redistribution: the organizer swaps pairs of players between any two teams of the room
 * (1 for 1, so every team keeps its size). Only between matches. The swaps run in order inside one
 * transaction and are appended to the last match's rotation record, so the "Mudanças de time" card
 * on the end-of-match screen shows them too.
 */
export async function swapTeamPlayers(userId: string, roomId: string, swaps: PlayerSwap[]): Promise<void> {
  if (swaps.length === 0) throw makeError("Escolha ao menos uma troca.", 400, "VALIDATION_ERROR");

  const organizer = await prisma.roomMember.findFirst({
    where: { roomId, userId, role: { in: ["ORGANIZER", "CO_ORGANIZER"] }, status: "CONFIRMED" },
    select: { id: true },
  });
  if (!organizer) throw makeError("Apenas organizadores podem realizar esta ação.", 403, "NOT_ORGANIZER");

  const records: SwapRecord[] = [];

  await prisma.$transaction(async (tx) => {
    const active = await tx.match.findFirst({
      where: { roomId, status: { in: ["LIVE", "PAUSED"] } },
      select: { id: true },
    });
    if (active) {
      throw makeError("Há uma partida em andamento. Encerre a partida antes de mexer nos times.", 409, "MATCH_IN_PROGRESS");
    }

    const draw = await tx.draw.findFirst({
      where: { roomId },
      orderBy: { createdAt: "desc" },
      include: { teams: { select: { id: true, name: true, playerIds: true } } },
    });
    if (!draw) throw makeError("Os times ainda não foram sorteados.", 409, "NO_DRAW");

    const players = new Map<string, string[]>(draw.teams.map((t) => [t.id, t.playerIds.slice()]));
    const teamOf = (playerId: string): string | undefined => {
      for (const [teamId, ids] of players) if (ids.includes(playerId)) return teamId;
      return undefined;
    };

    for (const { playerId, withPlayerId } of swaps) {
      const teamA = teamOf(playerId);
      const teamB = teamOf(withPlayerId);
      if (!teamA || !teamB) throw makeError("Jogador não está em nenhum time.", 400, "PLAYER_NOT_IN_TEAM");
      if (teamA === teamB) throw makeError("Escolha jogadores de times diferentes.", 400, "SAME_TEAM");
      players.set(teamA, players.get(teamA)!.map((p) => (p === playerId ? withPlayerId : p)));
      players.set(teamB, players.get(teamB)!.map((p) => (p === withPlayerId ? playerId : p)));
      records.push({ teamId: teamA, withTeamId: teamB, outPlayerIds: [playerId], inPlayerIds: [withPlayerId] });
    }

    const changed = new Set(records.flatMap((r) => [r.teamId, r.withTeamId]));
    for (const teamId of changed) {
      await tx.drawTeam.update({ where: { id: teamId }, data: { playerIds: players.get(teamId)! } });
    }

    const lastMatch = await tx.match.findFirst({
      where: { roomId, status: "FINISHED" },
      orderBy: { number: "desc" },
      select: { id: true, rotation: { select: { id: true, swaps: true } } },
    });
    if (lastMatch?.rotation) {
      const previous = Array.isArray(lastMatch.rotation.swaps) ? (lastMatch.rotation.swaps as unknown[]) : [];
      await tx.rotation.update({
        where: { id: lastMatch.rotation.id },
        data: { swaps: [...previous, ...records] as unknown as object },
      });
    }
  });

  try {
    getIo().to(`room:${roomId}`).emit("teams:updated", { roomId });
  } catch { /* socket not initialized in tests */ }
}
