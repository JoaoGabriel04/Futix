"use client";

import { Check } from "lucide-react";
import { Avatar } from "../ui/Avatar";
import { Button } from "../ui/Button";

export type AbsentMember = {
  id: string;
  playRole: string;
  user: { name: string; avatarUrl: string | null };
};

interface AbsentListProps {
  members: AbsentMember[];
  loadingId: string | null;
  onArrived: (memberId: string) => void;
}

const initials = (name: string) => name.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");

/**
 * People marked absent. Somebody who was marked absent and then showed up (late) is put back with
 * "Chegou": if their place is still free they are confirmed again, otherwise they wait for a place.
 */
export function AbsentList({ members, loadingId, onArrived }: AbsentListProps) {
  if (members.length === 0) return null;
  return (
    <section className="flex flex-col gap-[var(--space-sm)]" aria-label="Ausentes">
      <div className="flex items-baseline justify-between gap-[var(--space-md)]">
        <span className="text-body-strong text-text-primary">Ausentes · {members.length}</span>
        <span className="text-caption-regular text-text-muted">Chegou depois? Toque em Chegou.</span>
      </div>
      <div className="overflow-hidden rounded-[var(--radius-lg)] border border-border-default divide-y divide-border-default">
        {members.map((m) => (
          <div key={m.id} className="flex items-center gap-[var(--space-md)] px-[var(--space-lg)] py-[var(--space-md)]">
            <Avatar iniciais={initials(m.user.name)} src={m.user.avatarUrl ?? undefined} />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-body-strong text-text-primary">{m.user.name}</span>
              <span className="text-caption-regular text-text-muted">{m.playRole === "GOALKEEPER" ? "Goleiro" : "Linha"}</span>
            </div>
            <Button variant="Secondary" size="Small" onClick={() => onArrived(m.id)} disabled={loadingId === m.id}>
              <span className="inline-flex items-center gap-[var(--space-xs)]"><Check size={14} aria-hidden />{loadingId === m.id ? "..." : "Chegou"}</span>
            </Button>
          </div>
        ))}
      </div>
    </section>
  );
}
