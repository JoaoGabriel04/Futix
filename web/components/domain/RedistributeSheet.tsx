"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, ArrowLeftRight, X } from "lucide-react";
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
  onApplied: () => void;
}

interface Pending {
  playerId: string;
  withPlayerId: string;
}

const teamTag = (t: SessionTeam) => (t.queuePosition === null ? "Em quadra" : `Fila ${t.queuePosition}`);

/**
 * Manual redistribution between matches. Three taps per swap: the player, the team they go to, and who
 * comes back from that team (1 for 1, so team sizes never change). Swaps stack up in a list and only
 * reach the server on "Aplicar". A team with more stars than the room limit shows a warning, never a block.
 */
export function RedistributeSheet({ open, onClose, roomId, teams, nameOf, levelOf, maxStarsPerTeam, onApplied }: RedistributeSheetProps) {
  const [pending, setPending] = useState<Pending[]>([]);
  const [first, setFirst] = useState<string | null>(null);
  const [targetTeamId, setTargetTeamId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // teams as they would be after the pending swaps
  const preview = useMemo(() => {
    const map = new Map(teams.map((t) => [t.id, t.playerIds.slice()]));
    const teamOf = (p: string) => [...map.entries()].find(([, ids]) => ids.includes(p))?.[0];
    for (const s of pending) {
      const a = teamOf(s.playerId);
      const b = teamOf(s.withPlayerId);
      if (!a || !b) continue;
      map.set(a, map.get(a)!.map((p) => (p === s.playerId ? s.withPlayerId : p)));
      map.set(b, map.get(b)!.map((p) => (p === s.withPlayerId ? s.playerId : p)));
    }
    return teams.map((t) => ({ ...t, playerIds: map.get(t.id) ?? t.playerIds }));
  }, [teams, pending]);

  const ordered = useMemo(
    () => [...preview].sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0)),
    [preview],
  );
  const teamOfPlayer = (p: string) => preview.find((t) => t.playerIds.includes(p));
  const firstTeam = first ? teamOfPlayer(first) : undefined;
  const targetTeam = targetTeamId ? preview.find((t) => t.id === targetTeamId) : undefined;

  const starWarnings = preview
    .map((t) => ({ t, stars: t.playerIds.filter((p) => levelOf(p) === "STAR").length }))
    .filter((x) => x.stars > maxStarsPerTeam);

  function reset() {
    setFirst(null);
    setTargetTeamId(null);
  }
  function close() {
    if (saving) return;
    setPending([]);
    reset();
    onClose();
  }

  function choosePartner(withPlayerId: string) {
    if (!first) return;
    setPending((prev) => [...prev, { playerId: first, withPlayerId }]);
    reset();
  }

  async function apply() {
    setSaving(true);
    try {
      await apiFetch(`/rooms/${roomId}/team-swaps`, { method: "POST", body: JSON.stringify({ swaps: pending }) });
      toast.success(pending.length === 1 ? "Troca feita." : `${pending.length} trocas feitas.`);
      setPending([]);
      reset();
      onApplied();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const playerChip = (p: string, onClick: () => void, selected = false) => {
    const level = levelOf(p);
    return (
      <button
        key={p}
        type="button"
        onClick={onClick}
        className={`flex min-w-0 items-center gap-[var(--space-sm)] rounded-[var(--radius-md)] border p-[var(--space-md)] text-left transition-colors ${
          selected ? "border-accent-default bg-accent-subtle" : "border-border-default bg-bg-raised hover:border-border-strong"
        }`}
      >
        <span className="min-w-0 flex-1 text-body-strong text-text-primary"><MarqueeText>{nameOf(p)}</MarqueeText></span>
        {level && <WeightChip level={level} />}
      </button>
    );
  };

  let step: "player" | "team" | "partner" = "player";
  if (first && !targetTeam) step = "team";
  if (first && targetTeam) step = "partner";

  return (
    <BottomSheet
      open={open}
      onClose={close}
      footer={
        <div className="flex flex-col gap-[var(--space-sm)]">
          <Button variant="Primary" size="Large" className="w-full" disabled={pending.length === 0 || saving} onClick={() => void apply()}>
            {saving ? "Aplicando..." : pending.length > 0 ? `Aplicar ${pending.length} troca${pending.length > 1 ? "s" : ""}` : "Aplicar trocas"}
          </Button>
          <Button variant="Ghost" size="Large" className="w-full" onClick={close} disabled={saving}>
            {pending.length > 0 ? "Cancelar" : "Fechar"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-[var(--space-xs)]">
        <p className="text-heading-h2 text-text-primary">Redistribuir times</p>
        <p className="text-caption-regular text-text-secondary">
          {step === "player" && "Toque no jogador que vai mudar de time."}
          {step === "team" && `Para qual time vai ${first ? nameOf(first) : ""}?`}
          {step === "partner" && `Quem do ${targetTeam?.name ?? "time"} vai para o ${firstTeam?.name ?? "time"}?`}
        </p>
      </div>

      {pending.length > 0 && (
        <div className="flex flex-col gap-[var(--space-xs)]">
          <p className="text-overline text-text-muted">TROCAS ESCOLHIDAS</p>
          {pending.map((s, i) => (
            <div key={i} className="flex items-center gap-[var(--space-sm)] rounded-[var(--radius-md)] bg-bg-raised p-[var(--space-sm)]">
              <span className="min-w-0 flex-1 text-caption-regular text-text-primary">
                <MarqueeText>{nameOf(s.playerId)}</MarqueeText>
              </span>
              <ArrowLeftRight size={16} className="shrink-0 text-text-muted" aria-hidden />
              <span className="min-w-0 flex-1 text-caption-regular text-text-primary">
                <MarqueeText>{nameOf(s.withPlayerId)}</MarqueeText>
              </span>
              <button
                type="button"
                aria-label="Desfazer esta troca e as seguintes"
                className="shrink-0 text-text-muted hover:text-text-primary"
                onClick={() => setPending((prev) => prev.slice(0, i))}
              >
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
      )}

      {starWarnings.length > 0 && (
        <p role="status" className="text-caption-regular text-status-warning">
          {starWarnings.map((w) => `${w.t.name} ficaria com ${w.stars} craques (limite ${maxStarsPerTeam})`).join(" · ")}. Dá para aplicar mesmo assim.
        </p>
      )}

      {step !== "player" && (
        <button
          type="button"
          className="inline-flex items-center gap-[var(--space-xs)] self-start text-caption-regular text-text-secondary hover:text-text-primary"
          onClick={() => (step === "partner" ? setTargetTeamId(null) : reset())}
        >
          <ArrowLeft size={14} aria-hidden /> Voltar
        </button>
      )}

      <div className="flex max-h-[45vh] flex-col gap-[var(--space-md)] overflow-y-auto">
        {step === "player" &&
          ordered.map((t) => (
            <div key={t.id} className="flex flex-col gap-[var(--space-xs)]">
              <p className="text-body-strong text-text-primary">
                {t.name} <span className="text-caption-regular text-text-muted">· {teamTag(t)}</span>
              </p>
              <div className="grid grid-cols-1 gap-[var(--space-xs)] sm:grid-cols-2">
                {t.playerIds.map((p) => playerChip(p, () => setFirst(p)))}
              </div>
            </div>
          ))}

        {step === "team" &&
          ordered
            .filter((t) => t.id !== firstTeam?.id)
            .map((t) => {
              const stars = t.playerIds.filter((p) => levelOf(p) === "STAR").length;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTargetTeamId(t.id)}
                  className="flex items-center gap-[var(--space-md)] rounded-[var(--radius-md)] border border-border-default bg-bg-raised p-[var(--space-md)] text-left hover:border-border-strong"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-body-strong text-text-primary">{t.name}</span>
                    <span className="text-caption-regular text-text-secondary">
                      {teamTag(t)} · {t.playerIds.length} jogadores{levelOf(t.playerIds[0] ?? "") !== undefined ? ` · ${stars} craque${stars === 1 ? "" : "s"}` : ""}
                    </span>
                  </span>
                </button>
              );
            })}

        {step === "partner" && targetTeam && (
          <div className="grid grid-cols-1 gap-[var(--space-xs)] sm:grid-cols-2">
            {targetTeam.playerIds.map((p) => playerChip(p, () => choosePartner(p)))}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
