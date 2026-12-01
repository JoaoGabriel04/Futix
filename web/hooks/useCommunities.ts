"use client";
import useSWR from "swr";
import { apiFetch } from "../lib/api";
import { keys } from "../lib/keys";

export type CommunityRole = "PRESIDENT" | "COORDINATOR" | "MEMBER";

export type CommunityListItem = {
  id: string;
  name: string;
  slug: string;
  visibility: "PUBLIC" | "PRIVATE";
  verified: boolean;
  myRole: CommunityRole;
  myStatus: "ACTIVE" | "PENDING";
};

export type CommunityView = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  visibility: "PUBLIC" | "PRIVATE";
  verified: boolean;
  archived: boolean;
  myMembership: { role: CommunityRole; status: string } | null;
  memberCount: number;
  upcomingRooms?: {
    id: string;
    title: string;
    location: string;
    startsAt: string;
    status: string;
    communityEntry: "MEMBERS_ONLY" | "APPROVAL" | null;
  }[];
  members?: { userId: string; role: CommunityRole; name: string; nickname: string | null; avatarUrl: string | null }[];
};

export type CommunityRequest = {
  userId: string;
  requestedAt: string;
  name: string;
  nickname: string | null;
  avatarUrl: string | null;
};

export function useCommunities() {
  const { data, error, isLoading, mutate } = useSWR<CommunityListItem[]>(keys.communities, (p: string) =>
    apiFetch<CommunityListItem[]>(p),
  );
  return { communities: data ?? [], error, isLoading, mutate };
}

/** `poll` keeps staff screens current (new requests) without a reload. Only staff are polled: a visitor does not need it. */
export function useCommunity(slug: string, poll = false) {
  const { data, error, isLoading, mutate } = useSWR<CommunityView>(
    keys.community(slug),
    (p: string) => apiFetch<CommunityView>(p),
    poll ? { refreshInterval: (d?: CommunityView) => (isStaffRole(d?.myMembership?.role, d?.myMembership?.status) ? 10_000 : 0) } : {},
  );
  return { community: data, error, isLoading, mutate };
}

export function useCommunityRequests(slug: string, enabled: boolean) {
  const { data, mutate } = useSWR<CommunityRequest[]>(
    enabled ? keys.communityRequests(slug) : null,
    (p: string) => apiFetch<CommunityRequest[]>(p),
    { refreshInterval: 10_000 },
  );
  return { requests: data ?? [], mutate };
}

export const roleLabel: Record<CommunityRole, string> = {
  PRESIDENT: "Presidente",
  COORDINATOR: "Coordenador",
  MEMBER: "Membro",
};

export function isStaffRole(role: CommunityRole | undefined, status: string | undefined): boolean {
  return status === "ACTIVE" && (role === "PRESIDENT" || role === "COORDINATOR");
}
