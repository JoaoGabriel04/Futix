"use client";

import { useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { toast } from "sonner";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { MarqueeText } from "../ui/MarqueeText";
import { WeightChip } from "../ui/WeightChip";
import { apiFetch } from "../../lib/api";
import type { SessionTeam } from "../../hooks/useRoomSession";

type Level = "REGULAR" | "GOOD" | "STAR";

interface RedistributeSheetProps {
  open: boolean;
  onClose: () => void;
  roomId: string;
  teams: SessionTeam[];
  nameOf: (userId: string) => string;
  /** Player level (organizer only). Used for the chips and the star warning. */
  levelOf: (userId: string) => Level | undefined;
  maxStarsPerTeam: number;
  /** Refresh the teams after a swap; the sheet shows the new teams once it resolves. */
  onApplied: () => Promise<unknown> | void;
}

const teamTag = (t: SessionTeam) => (t.queuePosition === null ? "Em quadra" : `Fila ${t.queuePosition}`);

/**
 * Manual redistribution between matches. Every team is on screen at once: tap one player, tap a player
 * of ANOTHER team (the first player's own team is locked), then "Trocar". The swap is saved right away
 * and the sheet stays open for the next one. Team sizes never change (1 for 1). A team that would end
 * up with more stars than the room limit shows a warning, never a block.
 */
export function RedistributeSheet({ open, onClose, roomId, teams, nameOf, levelOf, maxStarsPerTeam, onApplied }: RedistributeSheetProps) {
  const [first, setFirst] = useState<string | null>(null);
  const [second, setSecond] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const ordered = [...teams].sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));
  const teamOf = (p: string | null) => (p ? teams.find((t) => t.playerIds.includes(p)) : undefined);
  const firstTeam = teamOf(first);
  const secondTeam = teamOf(second);

  // stars each of the two teams would have after the swap
  let warning = "";
  if (first && second && firstTeam && secondTeam) {
    const starsAfter = (t: SessionTeam, out: string, inn: string) =>
      t.playerIds.map((p) => (p === out ? inn : p)).filter((p) => levelOf(p) === "STAR").length;
    const issues = [
      { t: firstTeam, n: starsAfter(firstTeam, first, second) },
      { t: secondTeam, n: starsAfter(secondTeam, second, first) },
    ].filter((x) => x.n > maxStarsPerTeam);
    warning = issues.map((x) => `${x.t.name} ficaria com ${x.n} craques (limite ${maxStarsPerTeam})`).join(" · ");
  }

  function pick(p: string) {
    if (saving) return;
    const team = teamOf(p);
    if (!first) return setFirst(p);
    if (p === first) {
      // tapping the first player again clears the selection
      setFirst(null);
      setSecond(null);
      return;
    }
    if (team?.id === firstTeam?.id) return; // same team: locked
    setSecond(p === second ? null : p);
  }

  function clear() {
    setFirst(null);
    setSecond(null);
  }

  function close() {
    if (saving) return;
    clear();
    onClose();
  }

  async function swap() {
    if (!first || !second) return;
    setSaving(true);
    try {
      await apiFetch(`/rooms/${roomId}/team-swaps`, {
        method: "POST",
        body: JSON.stringify({ swaps: [{ playerId: first, withPlayerId: second }] }),
      });
      toast.success(`${nameOf(first)} e ${nameOf(second)} trocaram de time.`);
      await onApplied();
      clear();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={close}
      footer={
        <div className="flex flex-col gap-[var(--space-sm)]">
          {first && (
            <div className="flex items-center gap-[var(--space-sm)] rounded-[var(--radius-md)] bg-bg-raised p-[var(--space-sm)]">
              <span className="min-w-0 flex-1 text-caption-strong text-text-primary">
                <MarqueeText>{nameOf(first)}</MarqueeText>
              </span>
              <ArrowLeftRight size={16} className="shrink-0 text-text-muted" aria-hidden />
              <span className="min-w-0 flex-1 text-caption-strong text-text-primary">
                {second ? <MarqueeText>{nameOf(second)}</MarqueeText> : <span className="text-text-muted">escolha o outro jogador</span>}
              </span>
            </div>
          )}
          {warning && (
            <p role="status" className="text-caption-regular text-status-warning">
              {warning}. Dá para trocar mesmo assim.
            </p>
          )}
          <Button variant="Primary" size="Large" className="w-full" disabled={!first || !second || saving} onClick={() => void swap()}>
            {saving ? "Trocando..." : "Trocar"}
          </Button>
          <Button variant="Ghost" size="Large" className="w-full" onClick={first ? clear : close} disabled={saving}>
            {first ? "Limpar seleção" : "Fechar"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-[var(--space-xs)]">
        <p className="text-heading-h2 text-text-primary">Redistribuir times</p>
        <p className="text-caption-regular text-text-secondary">
          {!first
            ? "Toque no primeiro jogador e depois em um jogador de outro time."
            : !second
              ? `Agora escolha quem troca com ${nameOf(first)}, de outro time.`
              : "Confirme a troca."}
        </p>
      </div>

      <div className="flex max-h-[50vh] flex-col gap-[var(--space-md)] overflow-y-auto">
        {ordered.map((t) => (
          <div key={t.id} className="flex flex-col gap-[var(--space-xs)]">
            <p className="text-body-strong text-text-primary">
              {t.name} <span className="text-caption-regular text-text-muted">· {teamTag(t)}</span>
            </p>
            <div className="grid grid-cols-1 gap-[var(--space-xs)] sm:grid-cols-2">
              {t.playerIds.map((p) => {
                const selected = p === first || p === second;
                const locked = !!first && p !== first && t.id === firstTeam?.id;
                const level = levelOf(p);
                return (
                  <button
                    key={p}
                    type="button"
                    disabled={locked || saving}
                    aria-pressed={selected}
                    onClick={() => pick(p)}
                    className={`flex min-w-0 items-center gap-[var(--space-sm)] rounded-[var(--radius-md)] border p-[var(--space-md)] text-left transition-colors ${
                      selected
                        ? "border-accent-default bg-accent-subtle"
                        : locked
                          ? "cursor-not-allowed border-border-default bg-bg-raised opacity-40"
                          : "border-border-default bg-bg-raised hover:border-border-strong"
                    }`}
                  >
                    <span className="min-w-0 flex-1 text-body-strong text-text-primary"><MarqueeText>{nameOf(p)}</MarqueeText></span>
                    {level && <WeightChip level={level} />}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </BottomSheet>
  );
}
