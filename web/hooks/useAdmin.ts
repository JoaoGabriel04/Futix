"use client";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { apiFetch } from "../lib/api";

/** True only for the Futix administrator. The API answers 404 to everybody else, which is "not admin" here. */
export function useAdmin() {
  const { data, error, isLoading } = useSWR<{ admin: true; twoFactor: boolean }>("/admin/me", (p: string) => apiFetch<{ admin: true; twoFactor: boolean }>(p), {
    shouldRetryOnError: false,
    revalidateOnFocus: false,
  });
  return { isAdmin: !!data && !error, twoFactor: data?.twoFactor === true, isLoading };
}

export type Paged<T> = { items: T[]; total: number; page: number; pageSize: number };

/** Paginated admin list. `params` empty values are left out of the query string. */
export function useAdminList<T>(path: string, params: Record<string, string | number | undefined>) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") qs.set(k, String(v));
  }
  const key = `${path}?${qs.toString()}`;
  const { data, error, isLoading, mutate } = useSWR<Paged<T>>(key, (p: string) => apiFetch<Paged<T>>(p), {
    keepPreviousData: true,
    revalidateOnFocus: false,
  });
  return { data, error, isLoading, mutate };
}

/**
 * The admin panel is for computers. This is the browser-side half of the rule (the API refuses phones
 * too): a wide window, a mouse-like pointer and a user agent that is not a phone or tablet.
 */
export function useIsDesktop(): boolean | null {
  const [desktop, setDesktop] = useState<boolean | null>(null);
  useEffect(() => {
    const check = () => {
      const mobileUa = /Mobi|Android|iPhone|iPad|iPod|Windows Phone|BlackBerry|Opera Mini|IEMobile|Silk|Kindle/i.test(navigator.userAgent);
      // iPadOS presents itself as a Mac: a "Mac" with a touch screen is a tablet
      const ipadAsMac = /Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
      const touchOnly = navigator.maxTouchPoints > 0 && !window.matchMedia("(any-pointer: fine)").matches;
      setDesktop(window.innerWidth >= 1024 && !mobileUa && !ipadAsMac && !touchOnly);
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  return desktop;
}

// ── response shapes ────────────────────────────────────────────────────────────

export type Overview = {
  users: { total: number; last7d: number; last30d: number };
  communities: { total: number; verified: number; archived: number; private: number };
  rooms: { total: number; byStatus: Record<string, number> };
  matches: { total: number; goals: number };
};

export type AdminUserRow = {
  id: string; name: string; nickname: string | null; email: string | null; phone: string | null; avatarUrl: string | null;
  createdAt: string; isAdmin: boolean; providers: string[]; rooms: number; communities: number;
};

export type AdminUserDetail = Omit<AdminUserRow, "rooms" | "communities"> & {
  preferredPosition: string | null;
  rooms: { roomId: string; title: string; roomStatus: string; startsAt: string; myRole: string; myStatus: string }[];
  communities: { id: string; name: string; slug: string; verified: boolean; role: string; status: string }[];
};

export type AdminRoomRow = {
  id: string; title: string; location: string; startsAt: string; status: string; ownerName: string;
  communityName: string | null; communitySlug: string | null; confirmed: number; slots: number; matches: number; removed: boolean; communityRemoved: boolean;
};

export type AdminRoomDetail = {
  id: string; title: string; location: string; startsAt: string; status: string; lineSlots: number; goalkeeperSlots: number;
  teamSize: number; requireApproval: boolean; communityEntry: string | null; createdAt: string; removed: boolean;
  owner: { id: string; name: string };
  community: { id: string; name: string; slug: string; verified: boolean } | null;
  members: { userId: string; name: string; role: string; playRole: string; status: string }[];
  matches: { id: string; number: number; scoreA: number; scoreB: number; status: string; elapsedSeconds: number; endReason: string | null; removed: boolean }[];
};

export type AdminMatchRow = {
  id: string; roomId: string; roomTitle: string; communityName: string | null; number: number; scoreA: number; scoreB: number;
  status: string; startedAt: string; elapsedSeconds: number; endReason: string | null; removed: boolean; roomRemoved: boolean; communityRemoved: boolean;
};

export type AdminCommunity = {
  id: string; name: string; slug: string; visibility: "PUBLIC" | "PRIVATE"; verified: boolean; archived: boolean;
  createdAt: string; memberCount: number; roomCount: number; presidentName: string | null; removed: boolean;
};

export type AdminCommunityDetail = {
  id: string; name: string; slug: string; description: string | null; visibility: "PUBLIC" | "PRIVATE"; verified: boolean;
  verifiedAt: string | null; archived: boolean; createdAt: string; removed: boolean;
  members: { userId: string; name: string; role: string; status: string }[];
  rooms: { id: string; title: string; startsAt: string; status: string; removed: boolean }[];
};

export type AuditEntry = {
  id: string; action: string; targetType: string; targetId: string | null; targetLabel: string | null; adminName: string; createdAt: string;
};
