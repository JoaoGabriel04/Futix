import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";

/**
 * Room capacity helpers shared by every code path that can fill or free a slot
 * (join, invite, approve, leave, remove, room edit).
 *
 * Concurrency contract: callers MUST run inside `prisma.$transaction` and call
 * `lockRoomRow` first. The row lock serialises every slot-changing operation of a
 * room, so "count confirmed -> decide -> write" can never race with another request.
 */

export type Tx = Prisma.TransactionClient;
export type PlayRoleValue = "LINE" | "GOALKEEPER";

export type Placement =
  | { status: "CONFIRMED"; waitlistPosition: null }
  | { status: "WAITLIST"; waitlistPosition: number };

/**
 * Transaction for any slot-changing operation. Requests of the same room queue up on the
 * room lock *inside* their transaction (each one holding a pooled connection), so the
 * Prisma defaults (2 s to get a connection, 5 s total) are too tight for a burst — e.g. a
 * whole team joining through the same link at once. Waiting longer is the intended
 * behaviour here; failing the request with a 500 is not.
 */
export function roomTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn, { maxWait: 15_000, timeout: 30_000 });
}

/**
 * Product rule: players are only changed OUTSIDE a live match. While a match is running (or
 * paused) its rosters are a snapshot, so marking someone absent, removing or substituting a
 * player would leave the match disagreeing with the room (a removed player could still score,
 * a substitute could not). Between matches everything is allowed.
 */
export async function assertNoActiveMatch(db: Pick<Tx, "match">, roomId: string): Promise<void> {
  const active = await db.match.findFirst({
    where: { roomId, status: { in: ["LIVE", "PAUSED"] } },
    select: { id: true },
  });
  if (active) {
    const error = new Error(
      "Há uma partida em andamento. Encerre a partida antes de mudar os jogadores.",
    ) as Error & { status: number; code: string };
    error.status = 409;
    error.code = "MATCH_IN_PROGRESS";
    throw error;
  }
}

/** Serialises concurrent slot changes for one room (released at commit/rollback). */
export async function lockRoomRow(tx: Tx, roomId: string): Promise<void> {
  await tx.$executeRaw`SELECT 1 FROM "Room" WHERE id = ${roomId} FOR UPDATE`;
}

function slotsFor(
  room: { lineSlots: number; goalkeeperSlots: number },
  playRole: PlayRoleValue,
): number {
  return playRole === "GOALKEEPER" ? room.goalkeeperSlots : room.lineSlots;
}

/**
 * Decide where a member that is being accepted lands: a free slot for their role
 * means CONFIRMED, otherwise the end of that role's waitlist.
 * Requires the room lock to be held by the caller.
 */
export async function placeMember(
  tx: Tx,
  roomId: string,
  playRole: PlayRoleValue,
): Promise<Placement> {
  const room = await tx.room.findUnique({
    where: { id: roomId },
    select: { lineSlots: true, goalkeeperSlots: true },
  });
  if (!room) {
    const error = new Error("Sala não encontrada.") as Error & { status: number; code: string };
    error.status = 404;
    error.code = "ROOM_NOT_FOUND";
    throw error;
  }

  const confirmedCount = await tx.roomMember.count({
    where: { roomId, playRole, status: "CONFIRMED" },
  });

  if (confirmedCount < slotsFor(room, playRole)) {
    return { status: "CONFIRMED", waitlistPosition: null };
  }

  const aggregate = await tx.roomMember.aggregate({
    where: { roomId, playRole, status: "WAITLIST" },
    _max: { waitlistPosition: true },
  });

  return { status: "WAITLIST", waitlistPosition: (aggregate._max.waitlistPosition ?? 0) + 1 };
}

/** Rewrites the waitlist of one role as 1..n, keeping the current order. */
export async function renumberWaitlist(
  tx: Tx,
  roomId: string,
  playRole: PlayRoleValue,
): Promise<void> {
  const waiting = await tx.roomMember.findMany({
    where: { roomId, playRole, status: "WAITLIST" },
    orderBy: [{ waitlistPosition: "asc" }, { requestedAt: "asc" }],
    select: { id: true, waitlistPosition: true },
  });

  for (let i = 0; i < waiting.length; i++) {
    const row = waiting[i]!;
    if (row.waitlistPosition !== i + 1) {
      await tx.roomMember.update({ where: { id: row.id }, data: { waitlistPosition: i + 1 } });
    }
  }
}

/**
 * Auto-promotion: while the role has free slots and people waiting, confirm the
 * waitlist head (lowest position first). Does nothing when the organizer turned
 * `autoPromote` off or the room is no longer OPEN/LOCKED (after the draw, vacancies
 * are filled through the substitution flow instead).
 *
 * Requires the room lock to be held by the caller. Returns the promoted member ids
 * so the caller can emit socket events after the transaction commits.
 */
export async function autoPromoteWaitlist(
  tx: Tx,
  roomId: string,
  playRole: PlayRoleValue,
  actorId: string,
): Promise<string[]> {
  const room = await tx.room.findUnique({
    where: { id: roomId },
    select: { status: true, autoPromote: true, lineSlots: true, goalkeeperSlots: true },
  });
  if (!room || !room.autoPromote) return [];
  if (room.status !== "OPEN" && room.status !== "LOCKED") return [];

  const slots = slotsFor(room, playRole);
  const confirmedCount = await tx.roomMember.count({
    where: { roomId, playRole, status: "CONFIRMED" },
  });

  const free = slots - confirmedCount;
  if (free <= 0) return [];

  const heads = await tx.roomMember.findMany({
    where: { roomId, playRole, status: "WAITLIST" },
    orderBy: [{ waitlistPosition: "asc" }, { requestedAt: "asc" }],
    take: free,
    select: { id: true },
  });
  if (heads.length === 0) return [];

  const promotedIds: string[] = [];
  for (const head of heads) {
    await tx.roomMember.update({
      where: { id: head.id },
      data: {
        status: "CONFIRMED",
        waitlistPosition: null,
        decidedAt: new Date(),
        decidedById: actorId,
      },
    });
    await tx.memberAuditLog.create({
      data: { roomId, memberId: head.id, actorId, action: "AUTO_PROMOTED" },
    });
    promotedIds.push(head.id);
  }

  await renumberWaitlist(tx, roomId, playRole);

  return promotedIds;
}
