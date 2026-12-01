import { prisma } from "../../lib/prisma.js";
import { releaseCommunityRooms } from "../members/members.service.js";
import {
  MAX_COORDINATORS,
  assertNotArchived,
  findCommunityOrThrow,
  getMembership,
  makeError,
  requirePresident,
  requireStaff,
} from "./helpers.js";

const REJECTION_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** Frees the person's places in the community's future rooms. The membership change already happened, so a failure here is logged, not thrown. */
async function releaseRoomsSafely(communityId: string, userId: string, actorId: string): Promise<void> {
  try {
    await releaseCommunityRooms(communityId, userId, actorId);
  } catch (err) {
    console.error("releaseCommunityRooms failed", err);
  }
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
}

/** Tells every president/coordinator (on their personal channel) that a request is waiting. Best effort. */
async function notifyStaff(communityId: string, slug: string, userId: string): Promise<void> {
  try {
    const staff = await prisma.communityMember.findMany({
      where: { communityId, status: "ACTIVE", role: { in: ["PRESIDENT", "COORDINATOR"] } },
      select: { userId: true },
    });
    const { getIo } = await import("../../socket.js");
    const io = getIo();
    for (const s of staff) io.to(`user:${s.userId}`).emit("community:requested", { slug, userId });
  } catch {
    // no socket server (tests) or no staff: the staff screen also polls
  }
}

export async function joinCommunity(userId: string, slug: string): Promise<{ status: "ACTIVE" | "PENDING" }> {
  const community = await findCommunityOrThrow(slug);
  assertNotArchived(community);

  const existing = await getMembership(community.id, userId);
  if (existing?.status === "ACTIVE") return { status: "ACTIVE" };
  if (existing?.status === "PENDING") return { status: "PENDING" };
  if (existing?.status === "REMOVED") {
    throw makeError("Você foi removido desta comunidade e não pode pedir entrada de novo.", 403, "REMOVED_FROM_COMMUNITY");
  }

  // A declined request cannot be repeated at once: it would spam the people who decide
  if (existing?.status === "REJECTED" && existing.decidedAt && Date.now() - existing.decidedAt.getTime() < REJECTION_COOLDOWN_MS) {
    throw makeError("Seu pedido foi recusado há pouco. Tente de novo mais tarde.", 429, "REQUEST_COOLDOWN");
  }

  const status = community.visibility === "PUBLIC" ? "ACTIVE" : "PENDING";
  const decidedAt = status === "ACTIVE" ? new Date() : null;

  try {
    if (existing) {
      // LEFT or REJECTED: ask again
      await prisma.communityMember.updateMany({
        where: { communityId: community.id, userId, status: { in: ["LEFT", "REJECTED"] } },
        data: { status, role: "MEMBER", requestedAt: new Date(), decidedAt, decidedById: null },
      });
    } else {
      await prisma.communityMember.create({
        data: { communityId: community.id, userId, role: "MEMBER", status, ...(decidedAt ? { decidedAt } : {}) },
      });
    }
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // Another request of the same person won the race: answer with what it created
    const winner = await getMembership(community.id, userId);
    return { status: winner?.status === "ACTIVE" ? "ACTIVE" : "PENDING" };
  }

  if (status === "PENDING") void notifyStaff(community.id, community.slug, userId);
  return { status };
}

export async function decideRequest(
  actorId: string,
  slug: string,
  targetUserId: string,
  decision: "APPROVE" | "REJECT",
): Promise<void> {
  const community = await findCommunityOrThrow(slug);
  await requireStaff(community.id, actorId);
  assertNotArchived(community);

  const target = await getMembership(community.id, targetUserId);
  if (!target) throw makeError("Pedido não encontrado.", 404, "REQUEST_NOT_FOUND");

  const next = decision === "APPROVE" ? "ACTIVE" : "REJECTED";
  // Conditional update: two staff members deciding at once cannot both "win"; a repeated or
  // late decision simply finds no PENDING row and changes nothing.
  await prisma.communityMember.updateMany({
    where: { communityId: community.id, userId: targetUserId, status: "PENDING" },
    data: { status: next, decidedAt: new Date(), decidedById: actorId },
  });
}

export async function leaveCommunity(userId: string, slug: string): Promise<void> {
  const community = await findCommunityOrThrow(slug);
  const me = await getMembership(community.id, userId);
  if (!me || (me.status !== "ACTIVE" && me.status !== "PENDING")) {
    throw makeError("Você não faz parte desta comunidade.", 400, "NOT_A_MEMBER");
  }
  if (me.role === "PRESIDENT") {
    throw makeError("Transfira a presidência para outro membro antes de sair.", 400, "PRESIDENT_MUST_TRANSFER");
  }
  const left = await prisma.communityMember.updateMany({
    // never a row that holds the PRESIDENT role: a transfer racing with this leave must not strand the role
    where: { communityId: community.id, userId, status: { in: ["ACTIVE", "PENDING"] }, role: { not: "PRESIDENT" } },
    data: { status: "LEFT", decidedAt: new Date() },
  });
  // Only when the person really left: a racing transfer of the presidency matches no row
  if (left.count === 1) await releaseRoomsSafely(community.id, userId, userId);
}

export async function removeCommunityMember(actorId: string, slug: string, targetUserId: string): Promise<void> {
  const community = await findCommunityOrThrow(slug);
  const actor = await requireStaff(community.id, actorId);
  if (actorId === targetUserId) {
    throw makeError("Para sair da comunidade, use a opção Sair.", 400, "USE_LEAVE");
  }
  const target = await getMembership(community.id, targetUserId);
  if (!target || target.status !== "ACTIVE") throw makeError("Membro não encontrado.", 404, "MEMBER_NOT_FOUND");
  if (target.role === "PRESIDENT") throw makeError("O Presidente não pode ser removido.", 403, "CANNOT_REMOVE_PRESIDENT");
  if (actor.role === "COORDINATOR" && target.role !== "MEMBER") {
    throw makeError("Coordenadores só podem remover membros comuns.", 403, "NOT_ALLOWED");
  }
  const removed = await prisma.communityMember.updateMany({
    where: { communityId: community.id, userId: targetUserId, status: "ACTIVE", role: { not: "PRESIDENT" } },
    data: { status: "REMOVED", decidedAt: new Date(), decidedById: actorId },
  });
  if (removed.count === 1) await releaseRoomsSafely(community.id, targetUserId, actorId);
}

export async function setCoordinator(actorId: string, slug: string, targetUserId: string, on: boolean): Promise<void> {
  const community = await findCommunityOrThrow(slug);
  await requirePresident(community.id, actorId);
  const target = await getMembership(community.id, targetUserId);
  if (!target || target.status !== "ACTIVE" || target.role === "PRESIDENT") {
    throw makeError("Escolha um membro ativo que não seja o Presidente.", 400, "INVALID_TARGET");
  }
  // Count and write under the community row lock: two simultaneous promotions cannot both pass the limit
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM "Community" WHERE id = ${community.id} FOR UPDATE`;
    if (on) {
      const count = await tx.communityMember.count({
        where: { communityId: community.id, status: "ACTIVE", role: "COORDINATOR" },
      });
      if (target.role !== "COORDINATOR" && count >= MAX_COORDINATORS) {
        throw makeError(`O limite é de ${MAX_COORDINATORS} coordenadores.`, 400, "COORDINATOR_LIMIT");
      }
    }
    await tx.communityMember.updateMany({
      where: { communityId: community.id, userId: targetUserId, status: "ACTIVE", role: { not: "PRESIDENT" } },
      data: { role: on ? "COORDINATOR" : "MEMBER" },
    });
  });
}

export async function transferPresidency(actorId: string, slug: string, targetUserId: string): Promise<void> {
  const community = await findCommunityOrThrow(slug);
  await requirePresident(community.id, actorId);
  const target = await getMembership(community.id, targetUserId);
  if (targetUserId === actorId || !target || target.status !== "ACTIVE") {
    throw makeError("Escolha outro membro ativo para assumir a presidência.", 400, "INVALID_TARGET");
  }
  // Conditional writes inside one transaction: the president must still be the president and the
  // target still active, otherwise (double click, concurrent transfer, target left) nothing changes.
  // Demote first, promote second: the partial unique index allows one active president at a time.
  await prisma.$transaction(async (tx) => {
    const demoted = await tx.communityMember.updateMany({
      where: { communityId: community.id, userId: actorId, role: "PRESIDENT", status: "ACTIVE" },
      data: { role: "COORDINATOR" },
    });
    if (demoted.count !== 1) {
      throw makeError("A presidência já foi alterada. Atualize a tela.", 409, "TRANSFER_CONFLICT");
    }
    const promoted = await tx.communityMember.updateMany({
      where: { communityId: community.id, userId: targetUserId, status: "ACTIVE" },
      data: { role: "PRESIDENT" },
    });
    if (promoted.count !== 1) {
      throw makeError("Essa pessoa não está mais ativa na comunidade.", 409, "TRANSFER_CONFLICT");
    }
  });
}

export async function listRequests(actorId: string, slug: string) {
  const community = await findCommunityOrThrow(slug);
  await requireStaff(community.id, actorId);
  const rows = await prisma.communityMember.findMany({
    where: { communityId: community.id, status: "PENDING" },
    include: { user: { select: { name: true, nickname: true, avatarUrl: true } } },
    orderBy: { requestedAt: "asc" },
  });
  return rows.map((r) => ({
    userId: r.userId,
    requestedAt: r.requestedAt,
    name: r.user.name,
    nickname: r.user.nickname,
    avatarUrl: r.user.avatarUrl,
  }));
}
