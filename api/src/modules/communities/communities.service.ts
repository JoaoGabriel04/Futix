import type { Community } from "@prisma/client";
import type { CreateCommunityInput, UpdateCommunityInput } from "@fut/shared";
import { prisma } from "../../lib/prisma.js";
import {
  MAX_COMMUNITIES_AS_PRESIDENT,
  findCommunityOrThrow,
  getMembership,
  makeError,
  requirePresident,
} from "./helpers.js";
import { slugify } from "./slug.js";

export interface CommunityView {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  visibility: "PUBLIC" | "PRIVATE";
  verified: boolean;
  archived: boolean;
  myMembership: { role: string; status: string } | null;
  memberCount: number;
  /** Only for public communities, or for active members of a private one */
  upcomingRooms?: { id: string; title: string; location: string; startsAt: Date; status: string; communityEntry: string | null }[];
  members?: { userId: string; role: string; name: string; nickname: string | null; avatarUrl: string | null }[];
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
}

export async function createCommunity(userId: string, input: CreateCommunityInput): Promise<Community> {
  const base = slugify(input.name);
  // The slug is unique; on a collision (also between two simultaneous creations) try base-2, base-3...
  for (let attempt = 1; attempt <= 20; attempt++) {
    const slug = attempt === 1 ? base : `${base}-${attempt}`;
    try {
      // One transaction per attempt (a failed insert aborts a Postgres transaction). The advisory lock
      // serialises this person's creations, so two at once cannot both pass the limit.
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
        const owned = await tx.communityMember.count({
          where: { userId, role: "PRESIDENT", status: "ACTIVE", community: { archivedAt: null, removedByAdminAt: null } },
        });
        if (owned >= MAX_COMMUNITIES_AS_PRESIDENT) {
          throw makeError(`Você já preside ${MAX_COMMUNITIES_AS_PRESIDENT} comunidades, que é o limite.`, 400, "COMMUNITY_LIMIT");
        }
        return tx.community.create({
          data: {
            name: input.name,
            slug,
            visibility: input.visibility,
            ...(input.description ? { description: input.description } : {}),
            members: { create: { userId, role: "PRESIDENT", status: "ACTIVE", decidedAt: new Date() } },
          },
        });
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
  throw makeError("Não foi possível gerar um endereço para a comunidade. Tente outro nome.", 409, "SLUG_UNAVAILABLE");
}

export async function getCommunity(slug: string, userId: string): Promise<CommunityView> {
  const community = await findCommunityOrThrow(slug);
  const me = await getMembership(community.id, userId);
  const memberCount = await prisma.communityMember.count({ where: { communityId: community.id, status: "ACTIVE" } });

  const view: CommunityView = {
    id: community.id,
    name: community.name,
    slug: community.slug,
    description: community.description,
    visibility: community.visibility,
    verified: community.verified,
    archived: community.archivedAt !== null,
    myMembership: me ? { role: me.role, status: me.status } : null,
    memberCount,
  };

  const canSee = community.visibility === "PUBLIC" || me?.status === "ACTIVE";
  if (!canSee) return view;

  const [rooms, members] = await Promise.all([
    prisma.room.findMany({
      where: { communityId: community.id, status: { in: ["OPEN", "LOCKED", "DRAWN", "LIVE"] }, removedByAdminAt: null },
      orderBy: { startsAt: "asc" },
      take: 20,
      select: { id: true, title: true, location: true, startsAt: true, status: true, communityEntry: true },
    }),
    prisma.communityMember.findMany({
      where: { communityId: community.id, status: "ACTIVE" },
      include: { user: { select: { name: true, nickname: true, avatarUrl: true } } },
      orderBy: [{ role: "asc" }, { requestedAt: "asc" }],
    }),
  ]);

  view.upcomingRooms = rooms;
  view.members = members.map((m) => ({
    userId: m.userId,
    role: m.role,
    name: m.user.name,
    nickname: m.user.nickname,
    avatarUrl: m.user.avatarUrl,
  }));
  return view;
}

export async function listMyCommunities(userId: string) {
  const rows = await prisma.communityMember.findMany({
    where: { userId, status: { in: ["ACTIVE", "PENDING"] }, community: { archivedAt: null, removedByAdminAt: null } },
    include: { community: true },
    orderBy: { requestedAt: "desc" },
  });
  return rows.map((r) => ({
    id: r.community.id,
    name: r.community.name,
    slug: r.community.slug,
    visibility: r.community.visibility,
    verified: r.community.verified,
    myRole: r.role,
    myStatus: r.status,
  }));
}

export async function updateCommunity(userId: string, slug: string, input: UpdateCommunityInput): Promise<Community> {
  const community = await findCommunityOrThrow(slug);
  await requirePresident(community.id, userId);
  const opening = input.visibility === "PUBLIC" && community.visibility === "PRIVATE";
  return prisma.$transaction(async (tx) => {
    const updated = await tx.community.update({
      where: { id: community.id },
      data: {
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
      },
    });
    // Now anyone can join: people still waiting for approval would be let in anyway
    if (opening) {
      await tx.communityMember.updateMany({
        where: { communityId: community.id, status: "PENDING" },
        data: { status: "ACTIVE", decidedAt: new Date() },
      });
    }
    return updated;
  });
}

export async function archiveCommunity(userId: string, slug: string): Promise<void> {
  const community = await findCommunityOrThrow(slug);
  await requirePresident(community.id, userId);
  if (community.archivedAt) return; // already archived: keep the original date
  await prisma.community.update({ where: { id: community.id }, data: { archivedAt: new Date() } });
}
