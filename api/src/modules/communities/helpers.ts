import type { Community, CommunityMember } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";

export type AppError = Error & { status: number; code: string };

export function makeError(message: string, status: number, code: string): AppError {
  const error = new Error(message) as AppError;
  error.status = status;
  error.code = code;
  return error;
}

export const MAX_COMMUNITIES_AS_PRESIDENT = 5;
export const MAX_COORDINATORS = 10;

export async function findCommunityOrThrow(slug: string): Promise<Community> {
  const community = await prisma.community.findUnique({ where: { slug } });
  if (!community || community.removedByAdminAt) throw makeError("Comunidade não encontrada.", 404, "COMMUNITY_NOT_FOUND");
  return community;
}

export async function getMembership(communityId: string, userId: string): Promise<CommunityMember | null> {
  return prisma.communityMember.findUnique({ where: { communityId_userId: { communityId, userId } } });
}

/** The caller must be an ACTIVE president or coordinator of the community. */
export async function requireStaff(communityId: string, userId: string): Promise<CommunityMember> {
  const me = await getMembership(communityId, userId);
  if (!me || me.status !== "ACTIVE" || me.role === "MEMBER") {
    throw makeError("Apenas o Presidente ou os coordenadores podem fazer isso.", 403, "NOT_COMMUNITY_STAFF");
  }
  return me;
}

export async function requirePresident(communityId: string, userId: string): Promise<CommunityMember> {
  const me = await getMembership(communityId, userId);
  if (!me || me.status !== "ACTIVE" || me.role !== "PRESIDENT") {
    throw makeError("Apenas o Presidente pode fazer isso.", 403, "NOT_PRESIDENT");
  }
  return me;
}

export function assertNotArchived(community: Community): void {
  if (community.archivedAt) throw makeError("Esta comunidade foi arquivada.", 400, "COMMUNITY_ARCHIVED");
}
