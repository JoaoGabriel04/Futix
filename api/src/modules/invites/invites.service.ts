import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { lockRoomRow, placeMember, roomTransaction, type PlayRoleValue } from "../members/capacity.js";

// ── helpers ────────────────────────────────────────────────────────────────────

function makeError(
  message: string,
  status: number,
  code: string,
): Error & { status: number; code: string } {
  const error = new Error(message) as Error & { status: number; code: string };
  error.status = status;
  error.code = code;
  return error;
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// ── types ──────────────────────────────────────────────────────────────────────

export interface InvitePreview {
  roomId: string;
  room: {
    title: string;
    location: string;
    startsAt: Date;
    lineSlots: number;
    goalkeeperSlots: number;
    status: string;
  };
  expiresAt: Date;
}

// ── service functions ──────────────────────────────────────────────────────────

export async function createInvite(
  userId: string,
  roomId: string,
): Promise<{ id: string; token: string; expiresAt: Date }> {
  const member = await prisma.roomMember.findFirst({
    where: {
      roomId,
      userId,
      role: { in: ["ORGANIZER", "CO_ORGANIZER"] },
      status: "CONFIRMED",
    },
  });

  if (!member) {
    throw makeError("Apenas organizadores podem criar convites.", 403, "NOT_ORGANIZER");
  }

  const room = await prisma.room.findUnique({ where: { id: roomId } });

  if (!room) {
    throw makeError("Sala não encontrada.", 404, "ROOM_NOT_FOUND");
  }

  // Also after the draw: that is how somebody who was not on the list is brought in later
  if (room.status !== "OPEN" && room.status !== "LOCKED" && room.status !== "DRAWN" && room.status !== "LIVE") {
    throw makeError("Não é possível criar convites para esta sala.", 400, "ROOM_INVALID_STATUS");
  }

  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  const invite = await prisma.invite.create({
    data: {
      roomId,
      tokenHash,
      createdById: userId,
      expiresAt,
    },
  });

  return { id: invite.id, token, expiresAt: invite.expiresAt };
}

export async function getInvitePreview(token: string): Promise<InvitePreview> {
  const tokenHash = hashToken(token);

  const invite = await prisma.invite.findUnique({
    where: { tokenHash },
    include: {
      room: {
        select: {
          title: true,
          location: true,
          startsAt: true,
          lineSlots: true,
          goalkeeperSlots: true,
          status: true,
          removedByAdminAt: true,
          community: { select: { removedByAdminAt: true } },
        },
      },
    },
  });

  if (!invite || invite.room.removedByAdminAt || invite.room.community?.removedByAdminAt) {
    throw makeError("Convite não encontrado.", 404, "INVITE_NOT_FOUND");
  }

  if (invite.expiresAt <= new Date()) {
    throw makeError("Este convite expirou.", 410, "INVITE_EXPIRED");
  }

  if (invite.usedAt !== null) {
    throw makeError("Este convite já foi utilizado.", 410, "INVITE_USED");
  }

  return {
    roomId: invite.roomId,
    room: {
      title: invite.room.title,
      location: invite.room.location,
      startsAt: invite.room.startsAt,
      lineSlots: invite.room.lineSlots,
      goalkeeperSlots: invite.room.goalkeeperSlots,
      status: invite.room.status,
    },
    expiresAt: invite.expiresAt,
  };
}

export async function useInvite(
  token: string,
  userId: string,
  playRole: PlayRoleValue = "LINE",
): Promise<{ roomId: string; status: string }> {
  const tokenHash = hashToken(token);

  let joined: { id: string; playRole: string; status: string } | null = null;
  let result: { roomId: string };

  try {
    result = await roomTransaction(async (tx) => {
      const invite = await tx.invite.findUnique({ where: { tokenHash } });

      if (!invite) {
        throw makeError("Convite não encontrado.", 404, "INVITE_NOT_FOUND");
      }

      if (invite.expiresAt <= new Date()) {
        throw makeError("Este convite expirou.", 410, "INVITE_EXPIRED");
      }

      if (invite.usedAt !== null) {
        throw makeError("Este convite já foi utilizado.", 410, "INVITE_USED");
      }

      // Serialise with every other slot-changing operation of this room.
      await lockRoomRow(tx, invite.roomId);

      // Single-use is enforced by the database, not by the read above: only one
      // concurrent request can flip usedAt from NULL. Everything below runs in the
      // same transaction, so a failure rolls the claim back and the invite is not burnt.
      const claimed = await tx.invite.updateMany({
        where: { id: invite.id, usedAt: null },
        data: { usedAt: new Date(), usedById: userId },
      });
      if (claimed.count === 0) {
        throw makeError("Este convite já foi utilizado.", 410, "INVITE_USED");
      }

      const existingMember = await tx.roomMember.findFirst({
        where: { roomId: invite.roomId, userId },
      });
      // Somebody who left or was rejected may come back with a new invite (same row: (roomId, userId) is unique)
      const canComeBack = existingMember && (existingMember.status === "LEFT" || existingMember.status === "REJECTED");
      if (existingMember && !canComeBack) {
        throw makeError("Você já é membro desta sala.", 409, "ALREADY_MEMBER");
      }

      const room = await tx.room.findUnique({
        where: { id: invite.roomId },
        select: { requireApproval: true, status: true, removedByAdminAt: true, community: { select: { removedByAdminAt: true } } },
      });
      if (!room || room.removedByAdminAt || room.community?.removedByAdminAt) {
        throw makeError("Sala não encontrada.", 404, "ROOM_NOT_FOUND");
      }
      const started = room.status === "DRAWN" || room.status === "LIVE";
      if (room.status !== "OPEN" && !started) {
        throw makeError("A sala não está aberta para novos membros.", 400, "ROOM_NOT_OPEN");
      }

      if (started) {
        // The teams already exist. The organizer vouched for this person by creating the invite, so they go
        // straight onto the waitlist of THEIR role (line and goalkeeper lists are separate), from where the
        // organizer puts them in place of an absent player (substitution).
        const last = await tx.roomMember.aggregate({
          where: { roomId: invite.roomId, playRole, status: "WAITLIST" },
          _max: { waitlistPosition: true },
        });
        const waitFields = { role: "PLAYER" as const, playRole, status: "WAITLIST" as const, waitlistPosition: (last._max.waitlistPosition ?? 0) + 1, decidedAt: new Date(), decidedById: null, invitedById: invite.createdById };
        joined = existingMember
          ? await tx.roomMember.update({ where: { id: existingMember.id }, data: { ...waitFields, requestedAt: new Date() } })
          : await tx.roomMember.create({ data: { roomId: invite.roomId, userId, ...waitFields } });
      } else if (room.requireApproval) {
        const pendingFields = { role: "PLAYER" as const, playRole, status: "PENDING" as const, waitlistPosition: null, decidedAt: null, decidedById: null, invitedById: invite.createdById };
        joined = existingMember
          ? await tx.roomMember.update({ where: { id: existingMember.id }, data: { ...pendingFields, requestedAt: new Date() } })
          : await tx.roomMember.create({ data: { roomId: invite.roomId, userId, ...pendingFields } });
      } else {
        // No approval step: respect the slots (a full role means the waitlist).
        const placement = await placeMember(tx, invite.roomId, playRole);
        const placedFields = { role: "PLAYER" as const, playRole, status: placement.status, waitlistPosition: placement.waitlistPosition, decidedAt: new Date(), decidedById: null, invitedById: invite.createdById };
        joined = existingMember
          ? await tx.roomMember.update({ where: { id: existingMember.id }, data: { ...placedFields, requestedAt: new Date() } })
          : await tx.roomMember.create({ data: { roomId: invite.roomId, userId, ...placedFields } });
      }

      return { roomId: invite.roomId };
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw makeError("Você já é membro desta sala.", 409, "ALREADY_MEMBER");
    }
    throw err;
  }

  // Same event as a direct join, so the organizers' screens update without polling.
  if (joined) {
    const member: { id: string; playRole: string; status: string } = joined;
    import("../../socket.js")
      .then(({ getIo }) => {
        try {
          getIo().to(`room:${result.roomId}`).emit("member:requested", {
            memberId: member.id,
            userId,
            playRole: member.playRole,
            status: member.status,
          });
        } catch {}
      })
      .catch(() => {});
  }

  // the status tells the screen where to go next: PENDING -> "waiting for approval", otherwise the room
  const finalMember = joined as { status: string } | null;
  return { ...result, status: finalMember ? finalMember.status : "PENDING" };
}
