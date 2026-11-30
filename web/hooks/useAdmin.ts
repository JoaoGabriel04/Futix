"use client";
import useSWR from "swr";
import { apiFetch } from "../lib/api";

/** True only for Futix administrators. The API answers 404 to everybody else, which is "not admin" here. */
export function useAdmin() {
  const { data, error, isLoading } = useSWR<{ admin: true }>("/admin/me", (p: string) => apiFetch<{ admin: true }>(p), {
    shouldRetryOnError: false,
    revalidateOnFocus: false,
  });
  return { isAdmin: !!data && !error, isLoading };
}

export type AdminCommunity = {
  id: string;
  name: string;
  slug: string;
  visibility: "PUBLIC" | "PRIVATE";
  verified: boolean;
  archived: boolean;
  createdAt: string;
  memberCount: number;
  presidentName: string | null;
};

export type AuditEntry = {
  id: string;
  action: "VERIFY_COMMUNITY" | "UNVERIFY_COMMUNITY" | string;
  communityId: string | null;
  communityName: string | null;
  adminName: string;
  createdAt: string;
};
