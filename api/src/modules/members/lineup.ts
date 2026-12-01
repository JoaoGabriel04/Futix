import type { Tx } from "./capacity.js";

/**
 * Somebody becomes a player AFTER the draw (arrived late, or called from the waitlist into a free place):
 * they have no team yet. They join the rotation as part of the incomplete team that is closest to the end
 * of the queue; when every team is already complete they start a new incomplete team there, which the
 * next losing team completes (see rotation.service.ts). Court teams are never touched: a match may be
 * running with them. Line players only: goalkeepers are not part of the teams.
 * Needs the room lock held by the caller.
 */
export async function addLinePlayerToRotation(
  tx: Tx,
  roomId: string,
  userId: string,
): Promise<{ teamId: string; created: boolean } | null> {
  const draw = await tx.draw.findFirst({
    where: { roomId },
    orderBy: { createdAt: "desc" },
    select: { id: true, teams: { select: { id: true, name: true, playerIds: true, queuePosition: true } } },
  });
  if (!draw) return null;
  const room = await tx.room.findUnique({ where: { id: roomId }, select: { teamSize: true } });
  const teamSize = room?.teamSize ?? Math.max(...draw.teams.map((t) => t.playerIds.length));

  // an old draw may still have the "Sem time" row (queuePosition -1): it is the last team of the queue
  const order = (t: { queuePosition: number | null }) => (t.queuePosition === -1 ? Number.MAX_SAFE_INTEGER : (t.queuePosition as number));
  const queue = draw.teams.filter((t) => t.queuePosition !== null).sort((a, b) => order(a) - order(b));

  const target = [...queue].reverse().find((t) => t.playerIds.length < teamSize);
  if (target) {
    await tx.drawTeam.update({ where: { id: target.id }, data: { playerIds: [...target.playerIds, userId] } });
    return { teamId: target.id, created: false };
  }

  const lastPosition = queue.reduce((m, t) => Math.max(m, t.queuePosition === -1 ? 0 : (t.queuePosition as number)), 0);
  const created = await tx.drawTeam.create({
    data: {
      drawId: draw.id,
      name: `Time ${draw.teams.length + 1}`,
      playerIds: [userId],
      queuePosition: lastPosition + 1,
      consecutiveWins: 0,
    },
  });
  return { teamId: created.id, created: true };
}
