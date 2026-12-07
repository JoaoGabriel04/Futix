import { prisma } from "../../lib/prisma.js";
import { recordAudit } from "./audit.js";

// Admin moderation. Removing only sets `removedByAdminAt`, so restoring brings everything back exactly as
// it was; a removed community hides its rooms through the relation, without marking them one by one.
// Repeating an action is a no-op and is not logged again.

function makeError(message: string, status: number, code: string): Error & { status: number; code: string } {
  const error = new Error(message) as Error & { status: number; code: string };
  error.status = status;
  error.code = code;
  return error;
}

const mark = (removed: boolean) => ({ removedByAdminAt: removed ? new Date() : null });

export async function setRoomRemoved(adminId: string, roomId: string, removed: boolean): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const room = await tx.room.findUnique({ where: { id: roomId }, select: { id: true, title: true, removedByAdminAt: true } });
    if (!room) throw makeError("Sala não encontrada.", 404, "ROOM_NOT_FOUND");
    if (Boolean(room.removedByAdminAt) === removed) return;

    await tx.room.update({ where: { id: roomId }, data: mark(removed) });
    await recordAudit(tx, {
      adminId, action: removed ? "REMOVE_ROOM" : "RESTORE_ROOM", targetType: "ROOM", targetId: room.id, targetLabel: room.title,
    });
  });
}

export async function setMatchRemoved(adminId: string, matchId: string, removed: boolean): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({
      where: { id: matchId },
      select: { id: true, number: true, status: true, removedByAdminAt: true, room: { select: { title: true } } },
    });
    if (!match) throw makeError("Partida não encontrada.", 404, "MATCH_NOT_FOUND");
    if (Boolean(match.removedByAdminAt) === removed) return;
    // A running match still drives the clock, the rotation and the queue
    if (removed && match.status !== "FINISHED") {
      throw makeError("Só dá para excluir uma partida encerrada.", 409, "MATCH_IN_PROGRESS");
    }

    await tx.match.update({ where: { id: matchId }, data: mark(removed) });
    await recordAudit(tx, {
      adminId, action: removed ? "REMOVE_MATCH" : "RESTORE_MATCH", targetType: "MATCH", targetId: match.id,
      targetLabel: `Partida ${match.number} · ${match.room.title}`,
    });
  });
}

export async function setCommunityRemoved(adminId: string, communityId: string, removed: boolean): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const community = await tx.community.findUnique({ where: { id: communityId }, select: { id: true, name: true, removedByAdminAt: true } });
    if (!community) throw makeError("Comunidade não encontrada.", 404, "COMMUNITY_NOT_FOUND");
    if (Boolean(community.removedByAdminAt) === removed) return;

    await tx.community.update({ where: { id: communityId }, data: mark(removed) });
    await recordAudit(tx, {
      adminId, action: removed ? "REMOVE_COMMUNITY" : "RESTORE_COMMUNITY", targetType: "COMMUNITY",
      targetId: community.id, targetLabel: community.name,
    });
  });
}
