"use client";
import useSWR from "swr";
import { apiFetch } from "../lib/api";
import { keys } from "../lib/keys";

// RoomSummary type — matches listRooms API response shape
type RoomSummary = {
  id: string;
  title: string;
  location: string;
  startsAt: string;
  lineSlots: number;
  teamSize: number;
  goalkeeperSlots: number;
  requireApproval: boolean;
  status: string;
  confirmedLine: number;
  confirmedGoalkeepers: number;
  pendingCount: number;
  myRole: string | null;     // ORGANIZER | CO_ORGANIZER | PLAYER | null
  myStatus: string | null;   // CONFIRMED | PENDING | WAITLIST | REJECTED | LEFT | null
};

export type { RoomSummary };

export function useRooms() {
  const { data, error, isLoading, mutate } = useSWR<RoomSummary[]>(
    keys.rooms,
    (path: string) => apiFetch<RoomSummary[]>(path),
  );
  // A canceled room is history: it stays reachable by its link but leaves every list
  return { rooms: (data ?? []).filter((r) => r.status !== "CANCELED"), isLoading, error, mutate };
}
