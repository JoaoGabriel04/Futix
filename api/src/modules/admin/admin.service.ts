import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { recordAudit } from "./audit.js";
import { skipOf, type Page, type PageParams } from "./pagination.js";

function makeError(message: string, status: number, code: string): Error & { status: number; code: string } {
  const error = new Error(message) as Error & { status: number; code: string };
  error.status = status;
  error.code = code;
  return error;
}

export async function listAdminCommunities(
  p: PageParams & { q?: string; verified?: boolean; visibility?: "PUBLIC" | "PRIVATE" },
): Promise<Page<unknown>> {
  const where: Prisma.CommunityWhereInput = {
    ...(p.verified !== undefined ? { verified: p.verified } : {}),
    ...(p.visibility ? { visibility: p.visibility } : {}),
    ...(p.q
      ? { OR: [{ name: { contains: p.q.trim(), mode: "insensitive" } }, { slug: { contains: p.q.trim(), mode: "insensitive" } }] }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.community.findMany({
      where,
      orderBy: [{ verified: "desc" }, { createdAt: "desc" }],
      skip: skipOf(p),
      take: p.pageSize,
      select: {
        id: true, name: true, slug: true, visibility: true, verified: true, archivedAt: true, createdAt: true, removedByAdminAt: true,
        _count: { select: { members: { where: { status: "ACTIVE" } }, rooms: true } },
        members: { where: { role: "PRESIDENT", status: "ACTIVE" }, take: 1, select: { user: { select: { name: true } } } },
      },
    }),
    prisma.community.count({ where }),
  ]);
  return {
    total,
    page: p.page,
    pageSize: p.pageSize,
    items: rows.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      visibility: c.visibility,
      verified: c.verified,
      archived: c.archivedAt !== null,
      removed: Boolean(c.removedByAdminAt),
      createdAt: c.createdAt,
      memberCount: c._count.members,
      roomCount: c._count.rooms,
      presidentName: c.members[0]?.user.name ?? null,
    })),
  };
}

export async function getAdminCommunity(id: string) {
  const c = await prisma.community.findUnique({
    where: { id },
    select: {
      id: true, name: true, slug: true, description: true, visibility: true, verified: true, verifiedAt: true, archivedAt: true, createdAt: true, removedByAdminAt: true,
      members: {
        where: { status: { in: ["ACTIVE", "PENDING"] } },
        orderBy: [{ role: "asc" }, { requestedAt: "asc" }],
        select: { role: true, status: true, user: { select: { id: true, name: true, nickname: true } } },
      },
      rooms: {
        orderBy: { startsAt: "desc" },
        take: 20,
        select: { id: true, title: true, startsAt: true, status: true, removedByAdminAt: true },
      },
    },
  });
  if (!c) throw makeError("Comunidade não encontrada.", 404, "COMMUNITY_NOT_FOUND");
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    description: c.description,
    visibility: c.visibility,
    verified: c.verified,
    verifiedAt: c.verifiedAt,
    archived: c.archivedAt !== null,
    removed: Boolean(c.removedByAdminAt),
    createdAt: c.createdAt,
    members: c.members.map((m) => ({ userId: m.user.id, name: m.user.nickname ?? m.user.name, role: m.role, status: m.status })),
    rooms: c.rooms.map(({ removedByAdminAt, ...r }) => ({ ...r, removed: Boolean(removedByAdminAt) })),
  };
}

/** Gives or removes the verification seal. Repeating the same action is a no-op and is not logged again. */
export async function setCommunityVerified(adminId: string, communityId: string, verified: boolean): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const community = await tx.community.findUnique({
      where: { id: communityId },
      select: { id: true, name: true, verified: true },
    });
    if (!community) throw makeError("Comunidade não encontrada.", 404, "COMMUNITY_NOT_FOUND");
    if (community.verified === verified) return;

    await tx.community.update({
      where: { id: communityId },
      data: verified ? { verified: true, verifiedAt: new Date() } : { verified: false, verifiedAt: null },
    });
    await recordAudit(tx, {
      adminId,
      action: verified ? "VERIFY_COMMUNITY" : "UNVERIFY_COMMUNITY",
      targetType: "COMMUNITY",
      targetId: community.id,
      targetLabel: community.name,
    });
  });
}

export async function listAuditLog(p: PageParams) {
  const [rows, total] = await Promise.all([
    prisma.adminAuditLog.findMany({ orderBy: { createdAt: "desc" }, skip: skipOf(p), take: p.pageSize }),
    prisma.adminAuditLog.count(),
  ]);
  const admins = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.adminId))] } },
    select: { id: true, name: true },
  });
  const names = new Map(admins.map((u) => [u.id, u.name]));
  return {
    total,
    page: p.page,
    pageSize: p.pageSize,
    items: rows.map((r) => ({
      id: r.id,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      targetLabel: r.targetLabel,
      adminName: names.get(r.adminId) ?? "Admin",
      createdAt: r.createdAt,
    })),
  };
}
