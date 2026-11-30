"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import * as RadixSwitch from "@radix-ui/react-switch";
import { toast } from "sonner";
import { RoomClosedNotice } from "../../../../../components/domain/RoomClosedNotice";
import { ConfirmSheet } from "../../../../../components/ui/ConfirmSheet";
import { keys } from "../../../../../lib/keys";
import { mutate as globalMutate } from "swr";
import { DateTimeField } from "../../../../../components/ui/DateTimeField";
import { Button } from "../../../../../components/ui/Button";
import { StepperRow } from "../../../../../components/domain/StepperRow";
import { PastDateNotice } from "../../../../../components/domain/PastDateNotice";
import { useRoom } from "../../../../../hooks/useRoom";
import { apiFetch } from "../../../../../lib/api";
import { copyToClipboard } from "../../../../../lib/share";

interface AjustesClientProps {
  id: string;
}

// ISO instant -> the "YYYY-MM-DDTHH:mm" (local time) a datetime-local input expects
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const fieldClass =
  "bg-bg-surface h-[52px] w-full px-[var(--space-lg)] rounded-md border border-border-default text-body-regular text-text-primary outline-none focus:border-2 focus:border-accent-default";

export function AjustesClient({ id }: AjustesClientProps) {
  const router = useRouter();
  const { room, isLoading, mutate } = useRoom(id);

  // Seção 0 — Dados da sala (título, local, data)
  const [roomTitle, setRoomTitle] = useState<string | null>(null);
  const [roomLocation, setRoomLocation] = useState<string | null>(null);
  const [roomStartsAt, setRoomStartsAt] = useState<string | null>(null);

  // Seção 1 — Formato
  const [lineSlots, setLineSlots] = useState<number | null>(null);
  const [teamSize, setTeamSize] = useState<number | null>(null);
  const [goalkeeperSlots, setGoalkeeperSlots] = useState<number | null>(null);

  // Seção 2 — Regras
  const [requireApproval, setRequireApproval] = useState<boolean | null>(null);
  // Seção 3 — Promoção automática ao sair (R57)
  const [autoPromote, setAutoPromote] = useState<boolean | null>(room?.autoPromote ?? true);

  // Seção 4 — Co-organizadores
  const [selectedCoOrgUserId, setSelectedCoOrgUserId] = useState<string>("");

  // Seção 5 — Convite
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Loading state por ação
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [showCancel, setShowCancel] = useState(false);

  if (isLoading) {
    return (
      <p className="text-body-regular text-text-muted p-[var(--space-lg)]">Carregando...</p>
    );
  }

  if (!room) {
    return (
      <p className="text-body-regular text-text-muted p-[var(--space-lg)]">
        Sala não encontrada.
      </p>
    );
  }

  const myMember = room.myMember;
  const isOrganizer = myMember?.role === "ORGANIZER";
  const isCoOrg = myMember?.role === "CO_ORGANIZER";

  // Inicializa os valores locais a partir do room (lazy init)
  const currentTitle = roomTitle ?? room.title;
  const currentLocation = roomLocation ?? room.location;
  const currentStartsAt = roomStartsAt ?? toLocalInput(room.startsAt);
  const currentLineSlots = lineSlots ?? room.lineSlots;
  const currentTeamSize = teamSize ?? room.teamSize;
  const currentGoalkeeperSlots = goalkeeperSlots ?? room.goalkeeperSlots;
  const currentRequireApproval = requireApproval ?? room.requireApproval;

  const coOrganizers = room.members.filter((m) => m.role === "CO_ORGANIZER");
  const confirmedNonOrgs = room.members.filter(
    (m) =>
      m.status === "CONFIRMED" &&
      m.role !== "ORGANIZER" &&
      m.role !== "CO_ORGANIZER",
  );

  async function handleSaveDados() {
    const title = currentTitle.trim();
    const location = currentLocation.trim();
    const when = new Date(currentStartsAt);
    if (!title) return void toast.error("Informe o título da sala.");
    if (!location) return void toast.error("Informe o local.");
    if (Number.isNaN(when.getTime())) return void toast.error("Informe a data e a hora.");
    if (when.getTime() <= Date.now()) {
      return void toast.error("A data e a hora precisam estar no futuro.");
    }
    setLoadingAction("dados");
    try {
      await apiFetch(`/rooms/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ title, location, startsAt: when.toISOString() }),
      });
      await mutate();
      toast.success("Dados da sala atualizados.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleSaveFormato() {
    setLoadingAction("formato");
    try {
      await apiFetch(`/rooms/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          lineSlots: currentLineSlots,
          teamSize: currentTeamSize,
          goalkeeperSlots: currentGoalkeeperSlots,
        }),
      });
      await mutate();
      toast.success("Formato salvo.");
    } catch (e) {
      // the API refuses e.g. fewer slots than confirmed players: say so instead of failing silently
      toast.error((e as Error).message);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleSaveRegras() {
    setLoadingAction("regras");
    try {
      await apiFetch(`/rooms/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ requireApproval: currentRequireApproval, autoPromote }),
      });
      await mutate();
      toast.success("Regras salvas.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoadingAction(null);
    }
  }

  function handleCancel() {
    setShowCancel(true);
  }

  async function executeCancel() {
    setLoadingAction("cancel");
    try {
      await apiFetch(`/rooms/${id}/cancel`, { method: "POST" });
      setShowCancel(false);
      toast.success("Sala cancelada.", { id: "room-canceled" });
      void globalMutate(keys.rooms);
      router.push("/inicio");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleAddCoOrg() {
    if (!selectedCoOrgUserId) return;
    setLoadingAction(`add-coorg-${selectedCoOrgUserId}`);
    try {
      await apiFetch(`/rooms/${id}/co-organizers/${selectedCoOrgUserId}`, {
        method: "PUT",
      });
      setSelectedCoOrgUserId("");
      await mutate();
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleRemoveCoOrg(userId: string) {
    setLoadingAction(`remove-coorg-${userId}`);
    try {
      await apiFetch(`/rooms/${id}/co-organizers/${userId}`, {
        method: "DELETE",
      });
      await mutate();
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleGenerateInvite() {
    setLoadingAction("invite");
    try {
      const result = await apiFetch<{ id: string; token: string; expiresAt: string }>(
        `/rooms/${id}/invites`,
        { method: "POST" },
      );
      setInviteLink(`${window.location.origin}/convite/${result.token}`);
    } finally {
      setLoadingAction(null);
    }
  }

  async function handleCopyInvite() {
    if (!inviteLink) return;
    if (!(await copyToClipboard(inviteLink))) {
      toast.error("Não foi possível copiar. Copie o link manualmente.");
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="w-full max-w-2xl mx-auto p-[var(--space-lg)] lg:p-[var(--space-3xl)] flex flex-col gap-[var(--space-3xl)]">
      {/* Header */}
      <div className="flex items-center gap-[var(--space-md)]">
        <button
          type="button"
          onClick={() => router.back()}
          className="text-text-secondary hover:text-text-primary transition-colors"
          aria-label="Voltar"
        >
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-heading-h2 text-text-primary flex-1 truncate">Ajustes da sala</h1>
      </div>

      {room.status === "CANCELED" && <RoomClosedNotice title={room.title} />}
      <PastDateNotice startsAt={room.startsAt} status={room.status} />

      {/* Seção 0 — Dados da sala (só quando OPEN) */}
      {room.status === "OPEN" && (
        <section className="flex flex-col gap-[var(--space-lg)]">
          <span className="text-overline text-text-muted">DADOS DA SALA</span>
          <div className="flex flex-col gap-[var(--space-xs)]">
            <label htmlFor="ajuste-titulo" className="text-caption-strong text-text-secondary">Título</label>
            <input id="ajuste-titulo" className={fieldClass} maxLength={100} value={currentTitle} onChange={(e) => setRoomTitle(e.target.value)} />
          </div>
          <div className="flex flex-col gap-[var(--space-xs)]">
            <label htmlFor="ajuste-local" className="text-caption-strong text-text-secondary">Local</label>
            <input id="ajuste-local" className={fieldClass} maxLength={200} value={currentLocation} onChange={(e) => setRoomLocation(e.target.value)} />
          </div>
          <div className="flex flex-col gap-[var(--space-xs)]">
            <label htmlFor="ajuste-data" className="text-caption-strong text-text-secondary">Data e hora</label>
            <DateTimeField id="ajuste-data" value={currentStartsAt} onChange={setRoomStartsAt} />
          </div>
          <Button variant="Primary" size="Large" onClick={handleSaveDados} disabled={loadingAction === "dados"}>
            {loadingAction === "dados" ? "Salvando..." : "Salvar dados"}
          </Button>
        </section>
      )}

      {/* Seção 1 — Formato da partida (só quando OPEN) */}
      {room.status === "OPEN" && (
        <section className="flex flex-col gap-[var(--space-lg)]">
          <span className="text-overline text-text-muted">FORMATO DA PARTIDA</span>
          <StepperRow
            titulo="Vagas de linha"
            dica="Mínimo 2"
            value={currentLineSlots}
            min={2}
            max={100}
            onChange={setLineSlots}
          />
          <StepperRow
            titulo="Jogadores por time"
            value={currentTeamSize}
            min={1}
            max={25}
            onChange={setTeamSize}
          />
          <StepperRow
            titulo="Vagas de goleiro"
            value={currentGoalkeeperSlots}
            min={0}
            max={10}
            onChange={setGoalkeeperSlots}
          />
          <Button
            variant="Primary"
            size="Large"
            onClick={handleSaveFormato}
            disabled={loadingAction === "formato"}
          >
            {loadingAction === "formato" ? "Salvando..." : "Salvar formato"}
          </Button>
        </section>
      )}

      {/* Seção 2 — Regras */}
      <section className="flex flex-col gap-[var(--space-lg)]">
        <span className="text-overline text-text-muted">REGRAS</span>
        <div className="flex items-center justify-between gap-[var(--space-lg)]">
          <div className="flex flex-col gap-[var(--space-xs)]">
            <span className="text-body-strong text-text-primary">Aprovação obrigatória</span>
            <span className="text-caption-regular text-text-secondary">
              Novos jogadores precisam de aprovação
            </span>
          </div>
          <RadixSwitch.Root
            checked={currentRequireApproval}
            onCheckedChange={setRequireApproval}
            className="relative inline-flex h-[28px] w-[48px] shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent bg-border-default transition-colors data-[state=checked]:bg-accent-default focus:outline-none focus:ring-2 focus:ring-accent-default focus:ring-offset-2"
            aria-label="Aprovação obrigatória"
          >
            <RadixSwitch.Thumb className="pointer-events-none block h-[20px] w-[20px] translate-x-[2px] rounded-full bg-white shadow-md transition-transform data-[state=checked]:translate-x-[22px]" />
          </RadixSwitch.Root>
          <div className="flex flex-col gap-[var(--space-xs)]">
            <span className="text-body-strong text-text-primary">Promoção automática ao sair</span>
            <span className="text-caption-regular text-text-secondary">
              Ao sair voluntariamente, primeiro da waitlist da mesma função é promovido automaticamente (padrão ligado)
            </span>
          </div>
          <RadixSwitch.Root
            checked={autoPromote ?? true}
            onCheckedChange={setAutoPromote}
            className="relative inline-flex h-[28px] w-[48px] shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent bg-border-default transition-colors data-[state=checked]:bg-accent-default focus:outline-none focus:ring-2 focus:ring-accent-default focus:ring-offset-2"
            aria-label="Promoção automática ao sair"
          >
            <RadixSwitch.Thumb className="pointer-events-none block h-[20px] w-[20px] translate-x-[2px] rounded-full bg-white shadow-md transition-transform data-[state=checked]:translate-x-[22px]" />
          </RadixSwitch.Root>
        </div>
        <Button
          variant="Primary"
          size="Large"
          onClick={handleSaveRegras}
          disabled={loadingAction === "regras"}
        >
          {loadingAction === "regras" ? "Salvando..." : "Salvar"}
        </Button>
      </section>

      {/* Seção 3 — Status da sala */}
      <section className="flex flex-col gap-[var(--space-lg)]">
        <span className="text-overline text-text-muted">STATUS DA SALA</span>
        <div className="flex flex-col gap-[var(--space-md)]">
          {room.status !== "LIVE" && room.status !== "FINISHED" && room.status !== "CANCELED" && (
            <Button
              variant="Danger"
              size="Large"
              onClick={handleCancel}
              disabled={loadingAction === "cancel"}
            >
              {loadingAction === "cancel" ? "Cancelando..." : "Cancelar sala"}
            </Button>
          )}
        </div>
      </section>

      {/* Seção 4 — Co-organizadores (apenas para ORGANIZER e CO_ORGANIZER) */}
      {(isOrganizer || isCoOrg) && (
        <section className="flex flex-col gap-[var(--space-lg)]">
          <span className="text-overline text-text-muted">CO-ORGANIZADORES</span>

          {/* Lista de co-orgs */}
          <div className="flex flex-col gap-[var(--space-sm)]">
            {coOrganizers.length === 0 ? (
              <p className="text-body-regular text-text-muted">Nenhum co-organizador.</p>
            ) : (
              coOrganizers.map((m) => (
                <div
                  key={m.id}
                  className="bg-bg-surface border border-border-default rounded-lg flex items-center justify-between px-[var(--space-lg)] py-[var(--space-md)]"
                >
                  <span className="text-body-regular text-text-primary">{m.user.name}</span>
                  {isOrganizer && (
                    <button
                      type="button"
                      aria-label={`Remover ${m.user.name} como co-organizador`}
                      disabled={loadingAction === `remove-coorg-${m.userId}`}
                      onClick={() => handleRemoveCoOrg(m.userId)}
                      className="text-status-danger text-caption-strong transition-opacity disabled:opacity-40"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Adicionar co-org (apenas ORGANIZER) */}
          {isOrganizer && confirmedNonOrgs.length > 0 && (
            <div className="flex flex-col gap-[var(--space-md)]">
              <label
                htmlFor="select-co-org"
                className="text-caption-strong text-text-secondary"
              >
                Adicionar co-organizador
              </label>
              <select
                id="select-co-org"
                value={selectedCoOrgUserId}
                onChange={(e) => setSelectedCoOrgUserId(e.target.value)}
                className="bg-bg-surface border border-border-default rounded-md h-[52px] px-[var(--space-lg)] text-body-regular text-text-primary outline-none focus:border-2 focus:border-accent-default w-full"
              >
                <option value="">Selecione um membro...</option>
                {confirmedNonOrgs.map((m) => (
                  <option key={m.id} value={m.userId}>
                    {m.user.name}
                  </option>
                ))}
              </select>
              <Button
                variant="Secondary"
                size="Large"
                onClick={handleAddCoOrg}
                disabled={!selectedCoOrgUserId || loadingAction?.startsWith("add-coorg-")}
              >
                {loadingAction?.startsWith("add-coorg-") ? "Adicionando..." : "Adicionar co-organizador"}
              </Button>
            </div>
          )}

          {isOrganizer && confirmedNonOrgs.length === 0 && (
            <p className="text-caption-regular text-text-muted">
              Não há membros confirmados disponíveis para adicionar.
            </p>
          )}
        </section>
      )}

      {/* Seção 5 — Convite */}
      {(isOrganizer || isCoOrg) && (
        <section className="flex flex-col gap-[var(--space-lg)]">
          <span className="text-overline text-text-muted">CONVITE INDIVIDUAL</span>
          {inviteLink ? (
            <div className="flex flex-col gap-[var(--space-md)]">
              <p className="text-caption-regular text-text-secondary">
                Convite individual (uso único, vale 24h). Para divulgar num grupo, use Compartilhar na tela da sala:
              </p>
              <div className="bg-bg-surface border border-border-default rounded-lg px-[var(--space-lg)] py-[var(--space-md)] flex items-center justify-between gap-[var(--space-md)]">
                <span className="text-caption-regular text-text-primary truncate flex-1">{inviteLink}</span>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="text-accent-default text-caption-strong shrink-0"
                >
                  {copied ? "Copiado!" : "Copiar"}
                </button>
              </div>
              <Button
                variant="Secondary"
                size="Large"
                onClick={handleGenerateInvite}
                disabled={loadingAction === "invite"}
              >
                Gerar novo link
              </Button>
            </div>
          ) : (
            <Button
              variant="Secondary"
              size="Large"
              onClick={handleGenerateInvite}
              disabled={loadingAction === "invite"}
            >
              {loadingAction === "invite" ? "Gerando..." : "Gerar convite individual"}
            </Button>
          )}
        </section>
      )}
      <ConfirmSheet
        open={showCancel}
        onClose={() => setShowCancel(false)}
        title="Cancelar a sala?"
        description="Os jogadores deixam de poder pedir entrada e a sala fica marcada como cancelada. Isso não pode ser desfeito."
        confirmLabel="Sim, cancelar sala"
        cancelLabel="Manter sala"
        loading={loadingAction === "cancel"}
        loadingLabel="Cancelando..."
        onConfirm={() => void executeCancel()}
      />
    </div>
  );
}
