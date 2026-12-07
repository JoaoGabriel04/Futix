import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { maskPhone, skipOf, type Page, type PageParams } from "./pagination.js";

// Read-only views of the whole platform for the admin panel. Nothing here changes data; actions
// live in admin.service.ts and always go through recordAudit.

function notFound(message: string, code: string): Error & { status: number; code: string } {
  const e = new Error(message) as Error & { status: number; code: string };
  e.status = 404;
  e.code = code;
  return e;
}

const ROOM_STATUSES = ["OPEN", "LOCKED", "DRAWN", "LIVE", "FINISHED"] as const;
const MATCH_STATUSES = ["LIVE", "PAUSED", "FINISHED"] as const;
type RoomStatus = (typeof ROOM_STATUSES)[number];
type MatchStatus = (typeof MATCH_STATUSES)[number];
const asRoomStatus = (v: string | undefined): RoomStatus | undefined => ROOM_STATUSES.find((s) => s === v);
const asMatchStatus = (v: string | undefined): MatchStatus | undefined => MATCH_STATUSES.find((s) => s === v);

const DAY = 86_400_000;

export async function getOverview() {
  const now = Date.now();
  // Totals leave out what an admin removed (a removed room or community takes its matches with it)
  const liveCommunity = { removedByAdminAt: null };
  const liveRoom: Prisma.RoomWhereInput = { removedByAdminAt: null, OR: [{ communityId: null }, { community: liveCommunity }] };
  const liveMatch: Prisma.MatchWhereInput = { removedByAdminAt: null, room: liveRoom };
  const [users, last7d, last30d, communities, verified, archived, privateCount, byStatus, matches, goals] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { createdAt: { gte: new Date(now - 7 * DAY) } } }),
    prisma.user.count({ where: { createdAt: { gte: new Date(now - 30 * DAY) } } }),
    prisma.community.count({ where: liveCommunity }),
    prisma.community.count({ where: { ...liveCommunity, verified: true } }),
    prisma.community.count({ where: { ...liveCommunity, archivedAt: { not: null } } }),
    prisma.community.count({ where: { ...liveCommunity, visibility: "PRIVATE" } }),
    prisma.room.groupBy({ by: ["status"], where: liveRoom, _count: { _all: true } }),
    prisma.match.count({ where: liveMatch }),
    prisma.matchEvent.count({ where: { undoneAt: null, match: liveMatch } }),
  ]);

  const status: Record<string, number> = {};
  let rooms = 0;
  for (const row of byStatus) {
    status[row.status] = row._count._all;
    rooms += row._count._all;
  }

  return {
    users: { total: users, last7d, last30d },
    communities: { total: communities, verified, archived, private: privateCount },
    rooms: { total: rooms, byStatus: status },
    matches: { total: matches, goals },
  };
}

// ── players ────────────────────────────────────────────────────────────────────

type ProviderRow = { provider: string };
function providersOf(passwordHash: string | null, identities: ProviderRow[]): string[] {
  return [...(passwordHash ? ["senha"] : []), ...identities.map((i) => i.provider)];
}

export async function listAdminUsers(p: PageParams & { q?: string }): Promise<Page<unknown>> {
  const where: Prisma.UserWhereInput = p.q
    ? {
        OR: [
          { name: { contains: p.q, mode: "insensitive" } },
          { nickname: { contains: p.q, mode: "insensitive" } },
          { email: { contains: p.q, mode: "insensitive" } },
        ],
      }
    : {};
  const [rows, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: skipOf(p),
      take: p.pageSize,
      select: {
        id: true, name: true, nickname: true, email: true, phone: true, avatarUrl: true, createdAt: true, isAdmin: true, passwordHash: true,
        authIdentities: { select: { provider: true } },
        _count: { select: { members: true, communityMemberships: { where: { status: "ACTIVE" } } } },
      },
    }),
    prisma.user.count({ where }),
  ]);
  return {
    total,
    page: p.page,
    pageSize: p.pageSize,
    items: rows.map((u) => ({
      id: u.id,
      name: u.name,
      nickname: u.nickname,
      email: u.email,
      phone: maskPhone(u.phone),
      avatarUrl: u.avatarUrl,
      createdAt: u.createdAt,
      isAdmin: u.isAdmin,
      providers: providersOf(u.passwordHash, u.authIdentities),
      rooms: u._count.members,
      communities: u._count.communityMemberships,
    })),
  };
}

export async function getAdminUser(id: string) {
  const u = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true, name: true, nickname: true, email: true, phone: true, avatarUrl: true, preferredPosition: true, createdAt: true,
      isAdmin: true, passwordHash: true,
      authIdentities: { select: { provider: true } },
      members: {
        orderBy: { requestedAt: "desc" },
        take: 30,
        select: { role: true, status: true, room: { select: { id: true, title: true, status: true, startsAt: true } } },
      },
      communityMemberships: {
        orderBy: { requestedAt: "desc" },
        select: { role: true, status: true, community: { select: { id: true, name: true, slug: true, verified: true } } },
      },
    },
  });
  if (!u) throw notFound("Jogador não encontrado.", "USER_NOT_FOUND");
  return {
    id: u.id,
    name: u.name,
    nickname: u.nickname,
    email: u.email,
    phone: maskPhone(u.phone),
    avatarUrl: u.avatarUrl,
    preferredPosition: u.preferredPosition,
    createdAt: u.createdAt,
    isAdmin: u.isAdmin,
    providers: providersOf(u.passwordHash, u.authIdentities),
    rooms: u.members.map((m) => ({
      roomId: m.room.id, title: m.room.title, roomStatus: m.room.status, startsAt: m.room.startsAt, myRole: m.role, myStatus: m.status,
    })),
    communities: u.communityMemberships.map((c) => ({
      id: c.community.id, name: c.community.name, slug: c.community.slug, verified: c.community.verified, role: c.role, status: c.status,
    })),
  };
}

// ── rooms ──────────────────────────────────────────────────────────────────────

export async function listAdminRooms(p: PageParams & { q?: string; status?: string }): Promise<Page<unknown>> {
  const status = asRoomStatus(p.status);
  const where: Prisma.RoomWhereInput = {
    ...(status ? { status } : {}),
    ...(p.q
      ? { OR: [{ title: { contains: p.q, mode: "insensitive" } }, { location: { contains: p.q, mode: "insensitive" } }] }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.room.findMany({
      where,
      orderBy: { startsAt: "desc" },
      skip: skipOf(p),
      take: p.pageSize,
      select: {
        id: true, title: true, location: true, startsAt: true, status: true, lineSlots: true, goalkeeperSlots: true, createdAt: true, removedByAdminAt: true,
        owner: { select: { name: true } },
        community: { select: { name: true, slug: true, removedByAdminAt: true } },
        _count: { select: { members: { where: { status: "CONFIRMED" } }, matches: true } },
      },
    }),
    prisma.room.count({ where }),
  ]);
  return {
    total,
    page: p.page,
    pageSize: p.pageSize,
    items: rows.map((r) => ({
      id: r.id,
      title: r.title,
      location: r.location,
      startsAt: r.startsAt,
      status: r.status,
      ownerName: r.owner.name,
      communityName: r.community?.name ?? null,
      communitySlug: r.community?.slug ?? null,
      confirmed: r._count.members,
      slots: r.lineSlots + r.goalkeeperSlots,
      matches: r._count.matches,
      removed: Boolean(r.removedByAdminAt),
      communityRemoved: Boolean(r.community?.removedByAdminAt),
    })),
  };
}

export async function getAdminRoom(id: string) {
  const r = await prisma.room.findUnique({
    where: { id },
    select: {
      id: true, title: true, location: true, startsAt: true, status: true, lineSlots: true, goalkeeperSlots: true, teamSize: true,
      requireApproval: true, communityEntry: true, createdAt: true, removedByAdminAt: true,
      owner: { select: { id: true, name: true } },
      community: { select: { id: true, name: true, slug: true, verified: true } },
      members: {
        orderBy: { requestedAt: "asc" },
        select: { role: true, playRole: true, status: true, user: { select: { id: true, name: true, nickname: true } } },
      },
      matches: {
        orderBy: { number: "asc" },
        select: { id: true, number: true, scoreA: true, scoreB: true, status: true, elapsedSeconds: true, endReason: true, removedByAdminAt: true },
      },
    },
  });
  if (!r) throw notFound("Sala não encontrada.", "ROOM_NOT_FOUND");
  return {
    id: r.id,
    title: r.title,
    location: r.location,
    startsAt: r.startsAt,
    status: r.status,
    lineSlots: r.lineSlots,
    goalkeeperSlots: r.goalkeeperSlots,
    teamSize: r.teamSize,
    requireApproval: r.requireApproval,
    communityEntry: r.communityEntry,
    createdAt: r.createdAt,
    owner: r.owner,
    community: r.community,
    members: r.members.map((m) => ({
      userId: m.user.id, name: m.user.nickname ?? m.user.name, role: m.role, playRole: m.playRole, status: m.status,
    })),
    matches: r.matches.map(({ removedByAdminAt, ...m }) => ({ ...m, removed: Boolean(removedByAdminAt) })),
    removed: Boolean(r.removedByAdminAt),
  };
}

// ── matches ────────────────────────────────────────────────────────────────────

export async function listAdminMatches(p: PageParams & { status?: string }): Promise<Page<unknown>> {
  const status = asMatchStatus(p.status);
  const where: Prisma.MatchWhereInput = status ? { status } : {};
  const [rows, total] = await Promise.all([
    prisma.match.findMany({
      where,
      orderBy: { startedAt: "desc" },
      skip: skipOf(p),
      take: p.pageSize,
      select: {
        id: true, roomId: true, number: true, scoreA: true, scoreB: true, status: true, startedAt: true, elapsedSeconds: true, endReason: true, removedByAdminAt: true,
        room: { select: { title: true, removedByAdminAt: true, community: { select: { name: true, removedByAdminAt: true } } } },
      },
    }),
    prisma.match.count({ where }),
  ]);
  return {
    total,
    page: p.page,
    pageSize: p.pageSize,
    items: rows.map((m) => ({
      id: m.id,
      roomId: m.roomId,
      roomTitle: m.room.title,
      communityName: m.room.community?.name ?? null,
      number: m.number,
      scoreA: m.scoreA,
      scoreB: m.scoreB,
      status: m.status,
      startedAt: m.startedAt,
      elapsedSeconds: m.elapsedSeconds,
      endReason: m.endReason,
      removed: Boolean(m.removedByAdminAt),
      roomRemoved: Boolean(m.room.removedByAdminAt),
      communityRemoved: Boolean(m.room.community?.removedByAdminAt),
    })),
  };
}
