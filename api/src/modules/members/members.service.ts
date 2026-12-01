import { Prisma } from "@prisma/client";
import { addLinePlayerToRotation } from "./lineup.js";
import type { RoomMember } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import type { JoinRoomInput } from "@fut/shared";
import {
  autoPromoteWaitlist,
  assertNoActiveMatch,
  lockRoomRow,
  placeMember,
  renumberWaitlist,
  roomTransaction,
  type PlayRoleValue,
} from "./capacity.js";

function tryEmit(roomId: string, event: string, payload: unknown): void {
  import("../../socket.js")
    .then(({ getIo }) => {
      try {
        getIo().to(`room:${roomId}`).emit(event, payload);
      } catch {}
    })
    .catch(() => {});
}

/**
 * An approve/reject decision, told to the room's organizers (room channel) and to the person
 * decided on, who is not in the room channel yet and listens on their personal one so their
 * "waiting for approval" screen can react at once (call after commit).
 */
function announceDecision(
  roomId: string,
  member: { id: string; userId: string; status: string; waitlistPosition: number | null },
): void {
  const payload = {
    memberId: member.id,
    roomId,
    status: member.status,
    waitlistPosition: member.waitlistPosition,
  };
  tryEmit(roomId, "member:updated", payload);
  import("../../socket.js")
    .then(({ getIo }) => {
      try {
        getIo().to(`user:${member.userId}`).emit("member:updated", payload);
      } catch {}
    })
    .catch(() => {});
}

/** Stops live events reaching a user who is no longer in the room (call after commit). */
function evictUser(roomId: string, userId: string): void {
  import("../../socket.js")
    .then(({ evictFromRoomChannel }) => evictFromRoomChannel(roomId, userId))
    .catch(() => {});
}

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

async function createAuditLog(
  tx: Omit<typeof prisma, "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends">,
  roomId: string,
  memberId: string,
  actorId: string,
  action: string,
): Promise<void> {
  await tx.memberAuditLog.create({
    data: { roomId, memberId, actorId, action },
  });
}

/** Tells the room that waitlisted members were auto-promoted (call after commit). */
function emitPromoted(roomId: string, memberIds: string[]): void {
  if (memberIds.length === 0) return;
  for (const memberId of memberIds) {
    tryEmit(roomId, "member:updated", { memberId, status: "CONFIRMED" });
  }
  tryEmit(roomId, "waitlist:updated", { roomId });
}

// ── service functions ──────────────────────────────────────────────────────────

/**
 * Regra 3 — Join a room.
 *
 * With `requireApproval` (default) the member starts PENDING. Without it the member
 * is placed right away: CONFIRMED when their role has a free slot, WAITLIST otherwise.
 */
export async function joinRoom(
  userId: string,
  roomId: string,
  data: JoinRoomInput,
): Promise<RoomMember> {
  let member: RoomMember;
  try {
    member = await roomTransaction(async (tx) => {
      await lockRoomRow(tx, roomId);

      const room = await tx.room.findUnique({
        where: { id: roomId },
        select: { id: true, status: true, requireApproval: true, communityId: true },
      });

      if (!room || room.status !== "OPEN") {
        throw makeError("A sala não está aberta para novos membros.", 400, "ROOM_NOT_OPEN");
      }

      const existing = await tx.roomMember.findFirst({
        where: { roomId, userId },
      });

      // A pending request may switch role (field player <-> goalkeeper) by asking again.
      if (existing && existing.status === "PENDING" && existing.playRole !== data.playRole) {
        return tx.roomMember.update({ where: { id: existing.id }, data: { playRole: data.playRole } });
      }

      // Somebody who left, or whose request was declined, may ask again (same row, since
      // (roomId, userId) is unique). Everyone else already has a place in the room.
      const canAskAgain = existing && (existing.status === "LEFT" || existing.status === "REJECTED");
      if (existing && !canAskAgain) {
        throw makeError("Usuário já é membro desta sala.", 409, "ALREADY_MEMBER");
      }

      // Official room of a community: the open link is for its members only. Outsiders get in
      // through an individual invite from an organizer (see invites.service.ts).
      if (room.communityId) {
        const inCommunity = await tx.communityMember.findUnique({
          where: { communityId_userId: { communityId: room.communityId, userId } },
          select: { status: true },
        });
        if (inCommunity?.status !== "ACTIVE") {
          throw makeError(
            "Esta sala é só para membros da comunidade. Peça um convite a um organizador.",
            403,
            "COMMUNITY_MEMBERS_ONLY",
          );
        }
      }

      const placement = room.requireApproval
        ? ({ status: "PENDING", waitlistPosition: null } as const)
        : await placeMember(tx, roomId, data.playRole);

      const fields = {
        role: "PLAYER" as const,
        playRole: data.playRole,
        status: placement.status,
        waitlistPosition: placement.waitlistPosition,
        decidedAt: room.requireApproval ? null : new Date(),
        decidedById: null,
      };

      if (existing) {
        return tx.roomMember.update({
          where: { id: existing.id },
          data: { ...fields, requestedAt: new Date() },
        });
      }
      return tx.roomMember.create({ data: { roomId, userId, ...fields } });
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw makeError("Usuário já é membro desta sala.", 409, "ALREADY_MEMBER");
    }
    throw err;
  }

  // Lets the organizers' screens show the new request (or the new confirmed/waitlisted
  // member, when the room has no approval step) without polling.
  tryEmit(roomId, "member:requested", {
    memberId: member.id,
    userId,
    playRole: member.playRole,
    status: member.status,
  });

  return member;
}

/**
 * Regra 9 — Leave a room.
 */
export async function leaveRoom(userId: string, roomId: string): Promise<void> {
  const member = await prisma.roomMember.findFirst({
    where: { roomId, userId },
    include: { room: { select: { status: true } } },
  });

  if (!member) {
    throw makeError("Você não é membro desta sala.", 404, "NOT_MEMBER");
  }

  if (member.role === "ORGANIZER") {
    throw makeError("O organizador não pode sair da sala.", 403, "ORGANIZER_CANNOT_LEAVE");
  }

  const roomStatus = member.room.status;
  if (roomStatus !== "OPEN" && roomStatus !== "LOCKED") {
    throw makeError(
      "Não é possível sair da sala no status atual.",
      400,
      "ROOM_NOT_LEAVABLE",
    );
  }

  if (
    member.status !== "PENDING" &&
    member.status !== "WAITLIST" &&
    member.status !== "CONFIRMED"
  ) {
    throw makeError(
      "Não é possível sair da sala no status atual do membro.",
      400,
      "MEMBER_NOT_LEAVABLE",
    );
  }

  const promotedIds = await roomTransaction(async (tx) => {
    await lockRoomRow(tx, roomId);

    if (member.status === "PENDING" || member.status === "WAITLIST") {
      await tx.roomMember.delete({ where: { id: member.id } });
      if (member.status === "WAITLIST") {
        await renumberWaitlist(tx, roomId, member.playRole as PlayRoleValue);
      }
      return [] as string[];
    }

    await tx.roomMember.update({
      where: { id: member.id },
      data: { status: "LEFT" },
    });
    // The freed slot goes to the head of the waitlist (when auto-promotion is on).
    return autoPromoteWaitlist(tx, roomId, member.playRole as PlayRoleValue, userId);
  });

  evictUser(roomId, userId);
  emitPromoted(roomId, promotedIds);
}

/**
 * Regra 4 — Approve a PENDING member (CONFIRMED or WAITLIST based on vacancy).
 *
 * Uses SELECT FOR UPDATE inside a transaction to prevent race conditions when
 * two approvers submit simultaneously.
 */
export async function approveMember(
  _approverId: string,
  roomId: string,
  memberId: string,
): Promise<RoomMember> {
  const approved = await roomTransaction(async (tx) => {
    // Room-level lock: serialises every approval/join/leave of this room, so two
    // approvers can no longer both see "one slot left" and overbook it.
    await lockRoomRow(tx, roomId);

    const locked = await tx.roomMember.findFirst({
      where: { id: memberId, roomId },
      select: { id: true, status: true, playRole: true },
    });

    if (!locked) {
      throw makeError("Membro não encontrado.", 404, "NOT_FOUND");
    }

    if (locked.status !== "PENDING") {
      throw makeError("O membro não está pendente.", 400, "INVALID_STATUS");
    }

    const room = await tx.room.findUnique({
      where: { id: roomId },
      select: { status: true },
    });

    if (!room) {
      throw makeError("Sala não encontrada.", 404, "ROOM_NOT_FOUND");
    }

    if (room.status !== "OPEN" && room.status !== "LOCKED") {
      throw makeError(
        "Só é possível aprovar pedidos com a sala aberta ou travada.",
        400,
        "ROOM_NOT_OPEN",
      );
    }

    const placement = await placeMember(tx, roomId, locked.playRole);

    return tx.roomMember.update({
      where: { id: memberId },
      data: {
        status: placement.status,
        waitlistPosition: placement.waitlistPosition,
        decidedAt: new Date(),
        decidedById: _approverId,
      },
    });
  });

  announceDecision(roomId, approved);
  return approved;
}

/**
 * Regra 5 — Reject a PENDING member.
 */
export async function rejectMember(
  approverId: string,
  roomId: string,
  memberId: string,
): Promise<RoomMember> {
  const member = await prisma.roomMember.findFirst({
    where: { id: memberId, roomId },
    include: { room: { select: { status: true } } },
  });

  if (!member) {
    throw makeError("Membro não encontrado.", 404, "NOT_FOUND");
  }

  // Requests are only decided while the room is still taking players (same rule as approving).
  if (member.room.status !== "OPEN" && member.room.status !== "LOCKED") {
    throw makeError(
      "Só é possível recusar pedidos com a sala aberta ou travada.",
      400,
      "ROOM_NOT_OPEN",
    );
  }

  if (member.status !== "PENDING") {
    throw makeError("O membro não está pendente.", 400, "INVALID_STATUS");
  }

  const rejected = await prisma.roomMember.update({
    where: { id: memberId },
    data: {
      status: "REJECTED",
      decidedById: approverId,
      decidedAt: new Date(),
    },
  });

  announceDecision(roomId, rejected);
  return rejected;
}

/**
 * R54 — Call a WAITLIST member to fill a free slot (OPEN/LOCKED only).
 *
 * If presenceAbsentId is provided, the confirmed member at that ID is atomically
 * marked NO_SHOW in the same transaction, creating the vacancy. This handles the
 * presence-check scenario where local absentIds have not yet been committed.
 *
 * Concurrency: SELECT FOR UPDATE on the waitlist member prevents two organizers
 * from calling the same player. SERIALIZABLE isolation prevents two players from
 * racing for the last slot.
 */
export async function promoteMember(
  actorId: string,
  roomId: string,
  memberId: string,
  presenceAbsentId?: string,
): Promise<RoomMember> {
  const doPromote = async (): Promise<RoomMember> => {
    return prisma.$transaction(async (tx) => {
        // Lock the room first to serialize all concurrent promotes for this room.
        // This prevents two organizers from each finding a vacancy and both promoting.
        await tx.$executeRaw`SELECT 1 FROM "Room" WHERE id = ${roomId} FOR UPDATE`;
        // Lock the specific waitlist member to detect same-player double-calls quickly.
        await tx.$executeRaw`SELECT 1 FROM "RoomMember" WHERE id = ${memberId} FOR UPDATE`;

        const member = await tx.roomMember.findFirst({
          where: { id: memberId, roomId },
          include: {
            room: {
              select: { status: true, lineSlots: true, goalkeeperSlots: true },
            },
          },
        });

        if (!member) throw makeError("Membro não encontrado.", 404, "NOT_FOUND");

        if (member.status !== "WAITLIST") {
          throw makeError(
            "O membro não está na lista de espera.",
            400,
            "INVALID_STATUS",
          );
        }

        // Calling someone from the waitlist works before the start (OPEN/LOCKED) and after it (DRAWN/LIVE)
        // as long as there is a FREE place of their role. After the start the newcomer joins the rotation
        // (see lineup.ts); to take the place of a specific absent player use the substitution instead.
        const started = member.room.status === "DRAWN" || member.room.status === "LIVE";
        if (member.room.status !== "OPEN" && member.room.status !== "LOCKED" && !started) {
          throw makeError("Não é possível chamar da espera neste estado da sala.", 400, "INVALID_ROOM_STATUS");
        }
        if (started && presenceAbsentId) {
          throw makeError("A troca por ausente na chamada só existe antes de iniciar a sala.", 400, "INVALID_ROOM_STATUS");
        }

        // If presenceAbsentId is provided, atomically mark that member as NO_SHOW
        // to create the vacancy (presence-check scenario where absences are still local).
        if (presenceAbsentId) {
          await tx.$executeRaw`SELECT 1 FROM "RoomMember" WHERE id = ${presenceAbsentId} FOR UPDATE`;

          const absentMember = await tx.roomMember.findFirst({
            where: { id: presenceAbsentId, roomId },
            select: { id: true, status: true, playRole: true },
          });

          if (!absentMember) {
            throw makeError(
              "Membro ausente não encontrado.",
              404,
              "ABSENT_NOT_FOUND",
            );
          }
          if (absentMember.status !== "CONFIRMED") {
            throw makeError(
              "O membro ausente não está confirmado.",
              400,
              "ABSENT_NOT_CONFIRMED",
            );
          }
          if (absentMember.playRole !== member.playRole) {
            throw makeError(
              "O membro ausente deve ter a mesma função.",
              400,
              "ROLE_MISMATCH",
            );
          }

          await tx.roomMember.update({
            where: { id: presenceAbsentId },
            data: { status: "NO_SHOW" },
          });

          await createAuditLog(tx, roomId, presenceAbsentId, actorId, "NO_SHOW");
        }

        // Count confirmed slots for this role (after potential NO_SHOW above).
        const slots =
          member.playRole === "GOALKEEPER"
            ? member.room.goalkeeperSlots
            : member.room.lineSlots;

        const confirmedCount = await tx.roomMember.count({
          where: { roomId, playRole: member.playRole, status: "CONFIRMED" },
        });

        if (confirmedCount >= slots) {
          throw makeError(
            started
              ? "Não há vaga livre. Use a substituição para colocar no lugar de um ausente."
              : "Não há vagas disponíveis.",
            409,
            "NO_VACANCY",
          );
        }

        // Promote the waitlist member.
        const promoted = await tx.roomMember.update({
          where: { id: memberId },
          data: {
            status: "CONFIRMED",
            waitlistPosition: null,
            decidedAt: new Date(),
            decidedById: actorId,
          },
        });

        // After the start, a line player has no team yet: join the rotation (incomplete team at the end)
        if (started && member.playRole === "LINE") {
          await addLinePlayerToRotation(tx, roomId, member.userId);
        }

        // Renumber remaining waitlist members of the same role after the gap.
        await tx.roomMember.updateMany({
          where: {
            roomId,
            playRole: member.playRole,
            status: "WAITLIST",
            waitlistPosition: { gt: member.waitlistPosition ?? 0 },
          },
          data: { waitlistPosition: { decrement: 1 } },
        });

        // R58 — record the call action.
        await createAuditLog(tx, roomId, memberId, actorId, "CALLED");

        return promoted;
      });
  };

  const result = await doPromote();

  // Emit after transaction commits.
  tryEmit(roomId, "member:updated", { memberId, status: "CONFIRMED" });
  tryEmit(roomId, "waitlist:updated", { roomId });
  if (presenceAbsentId) {
    tryEmit(roomId, "member:updated", { memberId: presenceAbsentId, status: "NO_SHOW" });
  }

  return result;
}

/**
 * Regra 10 — Nomear um membro como CO_ORGANIZER.
 * Apenas o ORGANIZER pode nomear; limite de 2 co-organizadores por sala.
 */
export async function addCoOrganizer(
  requesterId: string,
  roomId: string,
  targetUserId: string,
): Promise<RoomMember> {
  const requester = await prisma.roomMember.findFirst({ where: { roomId, userId: requesterId } });
  if (!requester || requester.role !== "ORGANIZER")
    throw makeError("Apenas o organizador pode nomear co-organizadores.", 403, "NOT_ORGANIZER");

  const target = await prisma.roomMember.findFirst({ where: { roomId, userId: targetUserId } });
  if (!target) throw makeError("Usuário não é membro desta sala.", 404, "NOT_MEMBER");
  if (target.status !== "CONFIRMED")
    throw makeError("Apenas membros confirmados podem ser co-organizadores.", 400, "NOT_CONFIRMED");
  if (target.role === "ORGANIZER")
    throw makeError("O organizador não pode ser nomeado co-organizador.", 400, "IS_ORGANIZER");
  if (target.role === "CO_ORGANIZER")
    throw makeError("Usuário já é co-organizador.", 409, "ALREADY_CO_ORGANIZER");

  const coOrgCount = await prisma.roomMember.count({ where: { roomId, role: "CO_ORGANIZER" } });
  if (coOrgCount >= 2)
    throw makeError("A sala já possui o máximo de 2 co-organizadores.", 409, "CO_ORGANIZER_LIMIT");

  return prisma.roomMember.update({
    where: { id: target.id },
    data: { role: "CO_ORGANIZER" },
  });
}

/**
 * Regra 10 — Remover a função de CO_ORGANIZER de um membro (volta a PLAYER).
 * Apenas o ORGANIZER pode remover.
 */
export async function removeCoOrganizer(
  requesterId: string,
  roomId: string,
  targetUserId: string,
): Promise<RoomMember> {
  const requester = await prisma.roomMember.findFirst({ where: { roomId, userId: requesterId } });
  if (!requester || requester.role !== "ORGANIZER")
    throw makeError("Apenas o organizador pode remover co-organizadores.", 403, "NOT_ORGANIZER");

  const target = await prisma.roomMember.findFirst({ where: { roomId, userId: targetUserId } });
  if (!target) throw makeError("Usuário não é membro desta sala.", 404, "NOT_MEMBER");
  if (target.role !== "CO_ORGANIZER")
    throw makeError("Usuário não é co-organizador.", 400, "INVALID_STATUS");

  return prisma.roomMember.update({
    where: { id: target.id },
    data: { role: "PLAYER" },
  });
}

/**
 * Remove a member from a room (organizer-initiated).
 * ORGANIZER cannot be removed. PENDING/WAITLIST → deleted; otherwise → REMOVED.
 */
export async function removeMember(
  _removerId: string,
  roomId: string,
  memberId: string,
): Promise<void> {
  const member = await prisma.roomMember.findFirst({
    where: { id: memberId, roomId },
    include: { room: { select: { status: true } } },
  });

  if (!member) {
    throw makeError("Membro não encontrado.", 404, "NOT_FOUND");
  }

  if (member.role === "ORGANIZER") {
    throw makeError("Não é possível remover o organizador.", 403, "CANNOT_REMOVE_ORGANIZER");
  }

  // The route lets co-organizers through (they run the room), but only the organizer
  // manages the co-organizers themselves.
  if (member.role === "CO_ORGANIZER") {
    const requester = await prisma.roomMember.findFirst({
      where: { roomId, userId: _removerId },
      select: { role: true },
    });
    if (requester?.role !== "ORGANIZER") {
      throw makeError("Apenas o organizador pode remover um co-organizador.", 403, "NOT_ORGANIZER");
    }
  }

  const playRole = member.playRole as PlayRoleValue;

  // A finished room is history: nobody is removed from it.
  if (member.room.status === "FINISHED") {
    throw makeError("Não é possível remover jogadores de uma sala encerrada.", 400, "ROOM_CLOSED");
  }

  const promotedIds = await roomTransaction(async (tx) => {
    await lockRoomRow(tx, roomId);

    if (member.status === "PENDING" || member.status === "WAITLIST") {
      await tx.roomMember.delete({ where: { id: memberId } });
      if (member.status === "WAITLIST") await renumberWaitlist(tx, roomId, playRole);
      return [] as string[];
    }

    // Someone who is playing (or on the roster) is never removed in the middle of a match.
    await assertNoActiveMatch(tx, roomId);

    if (member.room.status === "DRAWN" || member.room.status === "LIVE") {
      // After the draw vacancies are filled through the substitution flow, never automatically.
      await tx.roomMember.update({ where: { id: memberId }, data: { status: "REMOVED" } });
      tryEmit(roomId, "member:updated", { memberId, status: "REMOVED" });
      return [] as string[];
    }

    await tx.roomMember.update({ where: { id: memberId }, data: { status: "LEFT" } });
    if (member.status !== "CONFIRMED") return [] as string[];

    // The freed slot goes to the head of the waitlist (when auto-promotion is on).
    return autoPromoteWaitlist(tx, roomId, playRole, _removerId);
  });

  evictUser(roomId, member.userId);
  emitPromoted(roomId, promotedIds);
}

/**
 * R55 — Mark a confirmed member as absent (NO_SHOW) during DRAWN or LIVE.
 * Organizer-initiated; never triggers auto-promotion (R58).
 */
export async function markAbsent(
  actorId: string,
  roomId: string,
  memberId: string,
): Promise<RoomMember> {
  const member = await prisma.roomMember.findFirst({
    where: { id: memberId, roomId },
    include: { room: { select: { status: true } } },
  });

  if (!member) {
    throw makeError("Membro não encontrado.", 404, "NOT_FOUND");
  }

  if (member.role === "ORGANIZER") {
    throw makeError("Não é possível marcar o organizador como ausente.", 403, "CANNOT_MARK_ORGANIZER");
  }

  if (member.status !== "CONFIRMED") {
    throw makeError("Apenas membros confirmados podem ser marcados como ausentes.", 400, "INVALID_STATUS");
  }

  const allowedRoomStatuses = ["OPEN", "LOCKED", "DRAWN", "LIVE"] as const;
  if (!(allowedRoomStatuses as readonly string[]).includes(member.room.status)) {
    throw makeError("Não é possível marcar ausência neste estado da sala.", 400, "INVALID_ROOM_STATUS");
  }

  const updated = await roomTransaction(async (tx) => {
    await lockRoomRow(tx, roomId);
    await assertNoActiveMatch(tx, roomId);
    const noShow = await tx.roomMember.update({
      where: { id: memberId },
      data: { status: "NO_SHOW" },
    });
    await tx.memberAuditLog.create({
      data: { roomId, memberId, actorId, action: "NO_SHOW" },
    });
    return noShow;
  });

  tryEmit(roomId, "member:updated", { memberId, status: "NO_SHOW" });

  return updated;
}

/**
 * R55/R56 — Substitute an absent/removed player with a WAITLIST member.
 * Works in DRAWN (before first match) and LIVE (1-for-1, same function, same team).
 * Updates DrawTeam.playerIds and promotes the substitute to CONFIRMED.
 */
export async function substitutePlayer(
  actorId: string,
  roomId: string,
  absentMemberId: string,
  substituteRoomMemberId: string,
): Promise<{ substituteMember: RoomMember; teamId: string }> {
  return roomTransaction(async (tx) => {
    await lockRoomRow(tx, roomId);
    // A substitute takes the court from the NEXT match on; doing it with a match running would
    // leave that match's roster (a snapshot) out of sync with the team.
    await assertNoActiveMatch(tx, roomId);

    const absent = await tx.roomMember.findFirst({
      where: { id: absentMemberId, roomId },
      select: { id: true, userId: true, playRole: true, status: true },
    });

    if (!absent) throw makeError("Membro ausente não encontrado.", 404, "NOT_FOUND");
    if (absent.status !== "NO_SHOW" && absent.status !== "REMOVED") {
      throw makeError("O membro deve estar NO_SHOW ou REMOVED para ser substituído.", 400, "INVALID_STATUS");
    }

    const substitute = await tx.roomMember.findFirst({
      where: { id: substituteRoomMemberId, roomId },
      select: { id: true, userId: true, playRole: true, status: true, waitlistPosition: true },
    });

    if (!substitute) throw makeError("Substituto não encontrado.", 404, "SUBSTITUTE_NOT_FOUND");
    if (substitute.status !== "WAITLIST") {
      throw makeError("O substituto deve estar na lista de espera.", 400, "SUBSTITUTE_NOT_WAITLIST");
    }
    if (substitute.playRole !== absent.playRole) {
      throw makeError("O substituto deve ter a mesma função do jogador ausente.", 400, "ROLE_MISMATCH");
    }

    const room = await tx.room.findUnique({
      where: { id: roomId },
      select: { status: true },
    });
    if (!room) throw makeError("Sala não encontrada.", 404, "ROOM_NOT_FOUND");
    if (room.status !== "DRAWN" && room.status !== "LIVE") {
      throw makeError("Substituição só é permitida em DRAWN ou LIVE.", 400, "INVALID_ROOM_STATUS");
    }

    const latestDraw = await tx.draw.findFirst({
      where: { roomId },
      orderBy: { createdAt: "desc" },
      select: { teams: { select: { id: true, playerIds: true } } },
    });

    const team = latestDraw?.teams.find((t) => t.playerIds.includes(absent.userId));
    if (!team) throw makeError("Nenhum time encontrado para este jogador.", 404, "TEAM_NOT_FOUND");

    const newPlayerIds = team.playerIds.map((pid) =>
      pid === absent.userId ? substitute.userId : pid,
    );

    await tx.drawTeam.update({
      where: { id: team.id },
      data: { playerIds: newPlayerIds },
    });

    const promoted = await tx.roomMember.update({
      where: { id: substitute.id },
      data: { status: "CONFIRMED", waitlistPosition: null },
    });
    // the waitlist loses one person: close the gap in its numbering
    await renumberWaitlist(tx, roomId, substitute.playRole as PlayRoleValue);

    // R58 — record the substitution.
    await tx.memberAuditLog.create({
      data: { roomId, memberId: substituteRoomMemberId, actorId, action: "SUBSTITUTED" },
    });

    tryEmit(roomId, "member:substituted", {
      absentMemberId,
      substituteUserId: substitute.userId,
      teamId: team.id,
    });

    return { substituteMember: promoted, teamId: team.id };
  });
}

/**
 * Somebody left (or was removed from) a community: free their places in the community's rooms that have
 * not started. In a MEMBERS_ONLY room they no longer qualify, so the place goes (the waitlist moves up).
 * A pending request is withdrawn in any room, so it cannot be approved later. A place an organizer
 * already gave them in an APPROVAL room stays: that decision was the organizer's.
 */
export async function releaseCommunityRooms(communityId: string, userId: string, actorId: string): Promise<void> {
  const ACTIVE = ["CONFIRMED", "WAITLIST", "PENDING"] as const;
  const rooms = await prisma.room.findMany({
    where: {
      communityId,
      status: { in: ["OPEN", "LOCKED"] },
      members: { some: { userId, role: "PLAYER", status: { in: [...ACTIVE] } } },
    },
    select: { id: true, communityEntry: true },
  });

  for (const room of rooms) {
    const result = await roomTransaction(async (tx) => {
      await lockRoomRow(tx, room.id);
      const m = await tx.roomMember.findFirst({
        where: { roomId: room.id, userId, role: "PLAYER", status: { in: [...ACTIVE] } },
      });
      if (!m) return { changed: false, memberId: "", promoted: [] as string[] };
      // Re-check under the room lock: somebody who is an active member again (re-joined, or became
      // president while this ran) must keep their places
      const still = await tx.communityMember.findUnique({
        where: { communityId_userId: { communityId, userId } },
        select: { status: true },
      });
      if (still?.status === "ACTIVE") return { changed: false, memberId: m.id, promoted: [] as string[] };
      const playRole = m.playRole as PlayRoleValue;

      if (m.status === "PENDING") {
        await tx.roomMember.delete({ where: { id: m.id } });
        return { changed: true, memberId: m.id, promoted: [] as string[] };
      }
      if (room.communityEntry !== "MEMBERS_ONLY") return { changed: false, memberId: m.id, promoted: [] as string[] };

      if (m.status === "WAITLIST") {
        await tx.roomMember.delete({ where: { id: m.id } });
        await renumberWaitlist(tx, room.id, playRole);
        return { changed: true, memberId: m.id, promoted: [] as string[] };
      }
      await tx.roomMember.update({ where: { id: m.id }, data: { status: "LEFT", waitlistPosition: null } });
      const promoted = await autoPromoteWaitlist(tx, room.id, playRole, actorId);
      return { changed: true, memberId: m.id, promoted };
    });

    if (!result.changed) continue;
    evictUser(room.id, userId);
    tryEmit(room.id, "member:updated", { memberId: result.memberId, status: "LEFT" });
    emitPromoted(room.id, result.promoted);
  }
}

/**
 * "Chegou": undoes an absence (somebody marked NO_SHOW who in the end showed up).
 *  - Before the draw: back to CONFIRMED when a place of their role is still free, otherwise to the end of
 *    that role's waitlist (somebody took the place meanwhile).
 *  - After the draw: back to CONFIRMED when they are still in a team; if they were left out of the draw
 *    or already replaced, they wait (end of the waitlist of their role) and the organizer puts them in
 *    place of an absent player with the substitution.
 * Line players and goalkeepers are always counted separately. Never while a match is running.
 */
export async function markArrived(actorId: string, roomId: string, memberId: string): Promise<RoomMember> {
  const member = await prisma.roomMember.findFirst({
    where: { id: memberId, roomId },
    include: { room: { select: { status: true } } },
  });
  if (!member) throw makeError("Membro não encontrado.", 404, "NOT_FOUND");
  if (member.status !== "NO_SHOW") {
    throw makeError("Só quem foi marcado como ausente pode ser marcado como presente.", 400, "INVALID_STATUS");
  }
  if (!["OPEN", "LOCKED", "DRAWN", "LIVE"].includes(member.room.status)) {
    throw makeError("Não é possível marcar presença neste estado da sala.", 400, "INVALID_ROOM_STATUS");
  }
  const playRole = member.playRole as PlayRoleValue;

  const updated = await roomTransaction(async (tx) => {
    await lockRoomRow(tx, roomId);
    await assertNoActiveMatch(tx, roomId);

    let placement: { status: "CONFIRMED" | "WAITLIST"; waitlistPosition: number | null };
    if (member.room.status === "OPEN" || member.room.status === "LOCKED") {
      placement = await placeMember(tx, roomId, playRole);
    } else {
      const draw = await tx.draw.findFirst({
        where: { roomId },
        orderBy: { createdAt: "desc" },
        select: { teams: { select: { playerIds: true } } },
      });
      const inATeam = draw?.teams.some((t) => t.playerIds.includes(member.userId)) ?? false;
      if (inATeam) {
        placement = { status: "CONFIRMED", waitlistPosition: null };
      } else {
        // not in any team (left out of the draw, or already replaced): back as a player only if the roster
        // has a free place of their role, and then they join the rotation; otherwise they wait
        placement = await placeMember(tx, roomId, playRole);
        if (placement.status === "CONFIRMED" && playRole === "LINE") {
          await addLinePlayerToRotation(tx, roomId, member.userId);
        }
      }
    }

    const row = await tx.roomMember.update({
      where: { id: memberId },
      data: { status: placement.status, waitlistPosition: placement.waitlistPosition, decidedAt: new Date(), decidedById: actorId },
    });
    await tx.memberAuditLog.create({ data: { roomId, memberId, actorId, action: "ARRIVED" } });
    return row;
  });

  tryEmit(roomId, "member:updated", { memberId, status: updated.status });
  if (updated.status === "WAITLIST") tryEmit(roomId, "waitlist:updated", { roomId });
  return updated;
}
