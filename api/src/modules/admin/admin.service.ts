import { prisma } from "../../lib/prisma.js";

const LIMIT = 50;

function makeError(message: string, status: number, code: string): Error & { status: number; code: string } {
  const error = new Error(message) as Error & { status: number; code: string };
  error.status = status;
  error.code = code;
  return error;
}

export async function listAdminCommunities(q: string | undefined) {
  const term = q?.trim();
  const rows = await prisma.community.findMany({
    where: term
      ? {
          OR: [
            { name: { contains: term, mode: "insensitive" } },
            { slug: { contains: term, mode: "insensitive" } },
          ],
        }
      : {},
    orderBy: [{ verified: "desc" }, { createdAt: "desc" }],
    take: LIMIT,
    select: {
      id: true,
      name: true,
      slug: true,
      visibility: true,
      verified: true,
      archivedAt: true,
      createdAt: true,
      _count: { select: { members: { where: { status: "ACTIVE" } } } },
      members: {
        where: { role: "PRESIDENT", status: "ACTIVE" },
        take: 1,
        select: { user: { select: { name: true } } },
      },
    },
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    visibility: c.visibility,
    verified: c.verified,
    archived: c.archivedAt !== null,
    createdAt: c.createdAt,
    memberCount: c._count.members,
    presidentName: c.members[0]?.user.name ?? null,
  }));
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
    await tx.adminAuditLog.create({
      data: {
        adminId,
        action: verified ? "VERIFY_COMMUNITY" : "UNVERIFY_COMMUNITY",
        communityId: community.id,
        communityName: community.name,
      },
    });
  });
}

export async function listAuditLog() {
  const rows = await prisma.adminAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: LIMIT });
  const admins = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.adminId))] } },
    select: { id: true, name: true },
  });
  const names = new Map(admins.map((u) => [u.id, u.name]));
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    communityId: r.communityId,
    communityName: r.communityName,
    adminName: names.get(r.adminId) ?? "Admin",
    createdAt: r.createdAt,
  }));
}
