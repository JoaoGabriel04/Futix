"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Calendar, Copy, Check, LogOut, MapPin, Share2, Users } from "lucide-react";
import { Badge } from "../../../../components/ui/Badge";
import { BottomSheet } from "../../../../components/ui/BottomSheet";
import { Button } from "../../../../components/ui/Button";
import { Progress } from "../../../../components/ui/Progress";
import { SegmentedControl } from "../../../../components/ui/SegmentedControl";
import { PlayerRow } from "../../../../components/domain/PlayerRow";
import SalaLoading from "./loading";
import { EmptyState } from "../../../../components/ui/EmptyState";
import { ErrorState } from "../../../../components/ui/ErrorState";
import { useRoom } from "../../../../hooks/useRoom";
import type { RoomMemberSummary } from "../../../../hooks/useRoom";
import { RoomClosedNotice } from "../../../../components/domain/RoomClosedNotice";
import { CommunityBadge } from "../../../../components/domain/CommunityBadge";
import { PastDateNotice } from "../../../../components/domain/PastDateNotice";
import { useRoomEvents } from "../../../../hooks/useRoomEvents";
import { useDraw } from "../../../../hooks/useDraw";
import { useRoomSession } from "../../../../hooks/useRoomSession";
import { apiFetch } from "../../../../lib/api";
import { formatRoomDateTime } from "../../../../lib/format";
import { copyToClipboard, nativeShare, whatsappLink } from "../../../../lib/share";

type BadgeStatus = "Confirmado" | "Pendente" | "Espera" | "Recusado" | "Organizador";

function memberStatusToBadge(m: RoomMemberSummary): BadgeStatus {
  switch (m.status) {
    case "CONFIRMED": return "Confirmado";
    case "PENDING": return "Pendente";
    case "WAITLIST": return "Espera";
    case "REJECTED": return "Recusado";
    default: return "Pendente";
  }
}

function getInitials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

const POSITION_LABELS: Record<string, string> = {
  GOALKEEPER: "Goleiro",
  DEFENDER: "Defensor",
  MIDFIELDER: "Meia",
  FORWARD: "Atacante",
};

function formatPosition(pos: string | null | undefined): string {
  if (!pos) return "";
  return POSITION_LABELS[pos] ?? pos;
}

function getMemberSubtitle(m: RoomMemberSummary): string {
  const pos = formatPosition(m.user.preferredPosition);
  if (pos) return pos;
  return m.playRole === "GOALKEEPER" ? "Goleiro" : "Linha";
}

export default function SalaPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { room, isLoading, error, mutate } = useRoom(id);
  const { draw } = useDraw(id);
  const { session } = useRoomSession(id);
  const [activeTab, setActiveTab] = useState("linha");
  const [showInvite, setShowInvite] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [showLeave, setShowLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // approvals, new people and lock/unlock show up without reloading
  useRoomEvents(id, () => mutate());

  if (isLoading) return <SalaLoading />;
  if (error) return <ErrorState onRetry={() => mutate()} />;
  if (!room) return <ErrorState message="Sala não encontrada." />;

  const dataHora = formatRoomDateTime(room.startsAt);
  const lineRestantes = room.lineSlots - room.confirmedLine;
  const gkRestantes = room.goalkeeperSlots - room.confirmedGoalkeepers;
  const lineProgress =
    room.lineSlots > 0 ? Math.round((room.confirmedLine / room.lineSlots) * 100) : 0;

  const lineMembers = room.members.filter(
    (m) => m.playRole === "LINE" && m.status === "CONFIRMED",
  );
  const goalkeeperMembers = room.members.filter(
    (m) => m.playRole === "GOALKEEPER" && m.status === "CONFIRMED",
  );
  const waitlistMembers = room.members
    .filter((m) => m.status === "WAITLIST")
    .slice()
    .sort((a, b) => (a.waitlistPosition ?? 0) - (b.waitlistPosition ?? 0));

  const myMember = room.myMember;
  const isOrgOrCoOrg =
    myMember?.role === "ORGANIZER" || myMember?.role === "CO_ORGANIZER";
  const isVisitor = myMember === null && room.status === "OPEN";

  // The organizer cannot leave (the API refuses it), and only people who still hold a place or a
  // request can: confirmed, waiting or pending. (This used to compare the member *status* with
  // "ORGANIZER", which is never true, so the organizer saw a leave button that always failed.)
  const canLeaveRoom =
    myMember !== null &&
    myMember.role !== "ORGANIZER" &&
    (myMember.status === "CONFIRMED" ||
      myMember.status === "WAITLIST" ||
      myMember.status === "PENDING") &&
    (room.status === "OPEN" || room.status === "LOCKED");

  // What leaving means for this person, shown in the confirmation
  const leaveConsequence =
    myMember?.status === "PENDING"
      ? "Seu pedido para entrar nesta sala será cancelado."
      : myMember?.status === "WAITLIST"
        ? "Você sai da lista de espera e perde a sua posição na fila."
        : `Você libera a sua vaga${room.autoPromote ? " e o próximo da lista de espera é chamado automaticamente" : ""}. Para voltar, vai precisar pedir entrada de novo.`;

  const sharePayload = {
    title: room.title,
    text: `${room.title} · ${dataHora} · ${room.location}. Bora jogar? Escolha sua função e peça para entrar:`,
    // straight to the "how will you play?" step, so whoever opens it can request a place at once
    url: typeof window !== "undefined" ? `${window.location.origin}/salas/${id}/entrar` : `/salas/${id}/entrar`,
  };

  const memberBadge: BadgeStatus | null = myMember
    ? memberStatusToBadge(myMember)
    : null;

  const tabOptions = [
    { value: "linha", label: `Linha · ${lineMembers.length}` },
    {
      value: "goleiros",
      label: `Goleiros · ${room.confirmedGoalkeepers}/${room.goalkeeperSlots}`,
    },
    { value: "espera", label: `Espera · ${waitlistMembers.length}` },
  ];

  const activeMembers =
    activeTab === "linha"
      ? lineMembers
      : activeTab === "goleiros"
        ? goalkeeperMembers
        : waitlistMembers;

  const totalSlots = room.lineSlots + room.goalkeeperSlots;
  const totalConfirmed = room.confirmedLine + room.confirmedGoalkeepers;

  async function handleLeave() {
    if (!myMember || leaving) return;
    setLeaving(true);
    try {
      // The API route for leaving is DELETE /rooms/:id/join (there is no /members/:id DELETE).
      await apiFetch(`/rooms/${id}/join`, { method: "DELETE" });
      setShowLeave(false);
      await mutate();
      toast.success("Você saiu da sala.");
      router.push("/inicio");
    } catch (e: unknown) {
      toast.error((e as { message?: string }).message ?? "Erro ao sair da sala.");
      setLeaving(false);
    }
  }

  async function handleShare() {
    const result = await nativeShare(sharePayload);
    // "cancelled": the user closed the system dialog on purpose, nothing else to show
    if (result === "unavailable") setShowShare(true);
  }

  async function handleCopyShare() {
    const ok = await copyToClipboard(sharePayload.url);
    if (!ok) {
      toast.error("Não foi possível copiar. Copie o link manualmente.");
      return;
    }
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 2000);
  }

  async function handleOpenInvite() {
    setShowInvite(true);
    if (!inviteLink) {
      setInviteLoading(true);
      try {
        const result = await apiFetch<{ id: string; token: string; expiresAt: string }>(
          `/rooms/${id}/invites`,
          { method: "POST" },
        );
        setInviteLink(`${window.location.origin}/convite/${result.token}`);
      } catch {
        toast.error("Erro ao gerar link de convite.");
        setShowInvite(false);
      } finally {
        setInviteLoading(false);
      }
    }
  }

  async function handleCopyInvite() {
    if (!inviteLink) return;
    // navigator.clipboard throws outside secure contexts or when denied: never leave that unhandled
    const ok = await copyToClipboard(inviteLink);
    if (!ok) {
      toast.error("Não foi possível copiar. Copie o link manualmente.");
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="animate-page-enter flex flex-col h-full">
      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto p-[var(--space-lg)] lg:p-[var(--space-3xl)] flex flex-col gap-[var(--space-lg)]">

        {/* Header: ← Sala share */}
        <div className="flex items-center gap-[var(--space-xs)]">
          <button
            type="button"
            onClick={() => router.back()}
            className="-ml-2 inline-flex h-10 w-10 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-raised hover:text-text-primary"
            aria-label="Voltar"
          >
            <ArrowLeft size={20} />
          </button>
          <span className="text-heading-h3 text-text-primary flex-1">Sala</span>
          <button
            type="button"
            aria-label="Compartilhar sala"
            title="Compartilhar sala"
            onClick={handleShare}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-raised hover:text-text-primary"
          >
            <Share2 size={20} />
          </button>
          {canLeaveRoom && (
            <button
              type="button"
              aria-label="Sair da sala"
              title="Sair da sala"
              onClick={() => setShowLeave(true)}
              className="-mr-2 inline-flex h-10 w-10 items-center justify-center rounded-md text-status-danger transition-colors hover:bg-status-danger-subtle"
            >
              <LogOut size={20} />
            </button>
          )}
        </div>

        {room.community && (
          <div className="flex flex-wrap items-center gap-[var(--space-sm)]">
            <span className="text-caption-regular text-text-secondary">Sala oficial de</span>
            <CommunityBadge name={room.community.name} slug={room.community.slug} verified={room.community.verified} compact />
          </div>
        )}
        {room.status === "CANCELED" && <RoomClosedNotice title={room.title} />}
        <PastDateNotice
          startsAt={room.startsAt}
          status={room.status}
          {...(isOrgOrCoOrg ? { fixHref: `/salas/${id}/ajustes` } : {})}
        />

        {/* Room title + member badge */}
        <div className="flex items-center gap-[var(--space-sm)]">
          <h1 className="text-heading-h2 text-text-primary flex-1 truncate">
            {room.title}
          </h1>
          {memberBadge && <Badge status={memberBadge} />}
        </div>

        {/* 4 detail lines */}
        <div className="flex flex-col gap-[var(--space-sm)]">
          <span className="flex gap-[var(--space-xs)] items-center text-body-regular text-text-secondary">
            <Calendar size={16} className="shrink-0" aria-hidden />
            {dataHora}
          </span>
          <span className="flex gap-[var(--space-xs)] items-center text-body-regular text-text-secondary">
            <MapPin size={16} className="shrink-0" aria-hidden />
            {room.location}
          </span>
          <span className="flex gap-[var(--space-xs)] items-center text-body-regular text-text-secondary">
            <Users size={16} className="shrink-0" aria-hidden />
            {room.confirmedLine} de {room.lineSlots} vagas na linha ·{" "}
            {lineRestantes} restante{lineRestantes !== 1 ? "s" : ""}
          </span>
          {room.goalkeeperSlots > 0 && (
            <span className="flex gap-[var(--space-xs)] items-center text-body-regular text-text-secondary">
              <Users size={16} className="shrink-0" aria-hidden />
              {room.confirmedGoalkeepers} de {room.goalkeeperSlots} vagas de
              goleiro · {gkRestantes} restante{gkRestantes !== 1 ? "s" : ""}
            </span>
          )}
        </div>

        {/* Progress bar — line only */}
        <Progress value={lineProgress} />

        {/* Teams section: current session teams when LIVE, initial draw otherwise */}
        {room.status === "LIVE" && session && session.teams.length > 0 ? (
          <section className="flex flex-col gap-[var(--space-lg)]">
            <span className="text-overline text-text-muted">TIMES ATUAIS</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-[var(--space-lg)]">
              {session.teams
                .filter((t) => t.queuePosition === null)
                .map((team) => (
                  <div
                    key={team.id}
                    className="bg-bg-surface border border-border-default rounded-[var(--radius-md)] p-[var(--space-lg)] flex flex-col gap-[var(--space-md)]"
                  >
                    <span className="text-body-strong text-text-primary">{team.name}</span>
                    <ul className="flex flex-col gap-[var(--space-xs)]">
                      {team.playerIds.map((pid) => {
                        const mbr = room.members.find((m) => m.userId === pid);
                        const role = mbr?.playRole === "GOALKEEPER" ? "Goleiro" : "Linha";
                        return (
                          <li
                            key={pid}
                            className="text-body-regular text-text-secondary flex items-center gap-[var(--space-xs)]"
                          >
                            <span className="text-caption-regular text-text-muted w-[60px]">{role}</span>
                            {mbr?.user.name ?? "Jogador"}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
            </div>
            {session.teams.some((t) => t.queuePosition !== null) && (
              <div className="flex flex-col gap-[var(--space-xs)]">
                <span className="text-caption-regular text-text-muted">Na fila</span>
                <div className="flex flex-wrap gap-[var(--space-sm)]">
                  {session.teams
                    .filter((t) => t.queuePosition !== null)
                    .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0))
                    .map((team) => (
                      <span
                        key={team.id}
                        className="bg-bg-raised border border-border-default rounded-full px-[var(--space-md)] py-[var(--space-sm)] text-caption-strong text-text-primary"
                      >
                        {team.queuePosition}º {team.name}
                      </span>
                    ))}
                </div>
              </div>
            )}
          </section>
        ) : draw && draw.teams.length > 0 ? (
          <section className="flex flex-col gap-[var(--space-lg)]">
            <span className="text-overline text-text-muted">TIMES SORTEADOS</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-[var(--space-lg)]">
              {draw.teams.map((team) => (
                <div
                  key={team.id}
                  className="bg-bg-surface border border-border-default rounded-[var(--radius-md)] p-[var(--space-lg)] flex flex-col gap-[var(--space-md)]"
                >
                  <span className="text-body-strong text-text-primary">{team.name}</span>
                  <ul className="flex flex-col gap-[var(--space-xs)]">
                    {team.players.map((p) => (
                      <li
                        key={p.userId}
                        className="text-body-regular text-text-secondary flex items-center gap-[var(--space-xs)]"
                      >
                        <span className="text-caption-regular text-text-muted w-[60px]">
                          {p.playRole === "GOALKEEPER" ? "Goleiro" : "Linha"}
                        </span>
                        {p.name}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* Live/drawn banner */}
        {(room.status === "LIVE" || room.status === "DRAWN") && (
          <div
            className={[
              "border rounded-[var(--radius-md)] p-[var(--space-md)] flex items-center gap-[var(--space-md)] cursor-pointer",
              room.status === "LIVE"
                ? "bg-status-danger-subtle border-status-danger"
                : "bg-accent-subtle border-accent-default",
            ].join(" ")}
            onClick={() =>
              router.push(
                room.status === "LIVE"
                  ? `/salas/${id}/partida`
                  : `/salas/${id}/sorteio`,
              )
            }
          >
            {room.status === "LIVE" ? (
              <>
                <span className="inline-block w-[8px] h-[8px] rounded-full bg-status-danger shrink-0" />
                <p className="text-body-strong text-text-primary flex-1">Partida ao vivo</p>
                <p className="text-caption-regular text-text-muted">Ver →</p>
              </>
            ) : (
              <>
                <p className="text-body-strong text-text-primary flex-1">Times sorteados</p>
                <p className="text-caption-regular text-text-muted">Ver →</p>
              </>
            )}
          </div>
        )}

        {/* Tabs + player list */}
        <div className="flex flex-col gap-[var(--space-md)]">
          <SegmentedControl
            options={tabOptions}
            value={activeTab}
            onChange={setActiveTab}
          />

          <div key={activeTab} className="animate-page-enter">
            {activeMembers.length === 0 ? (
              <EmptyState icon={Users} title="Nenhum jogador aqui" />
            ) : (
              <div className="bg-bg-surface border border-border-default rounded-[var(--radius-md)] divide-y divide-border-default overflow-hidden">
                {activeMembers.map((m, index) => (
                  <div
                    key={m.id}
                    className="px-[var(--space-md)] animate-list-item"
                    style={{ animationDelay: `${Math.min(index, 5) * 40}ms` }}
                  >
                    <PlayerRow
                      nome={m.user.name}
                      posicao={getMemberSubtitle(m)}
                      iniciais={getInitials(m.user.name)}
                      {...(m.user.avatarUrl != null && { avatarSrc: m.user.avatarUrl })}
                      status={memberStatusToBadge(m)}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer — visitor: "Pedir para entrar" */}
      {isVisitor && (
        <div className="border-t border-border-default bg-bg-app px-[var(--space-lg)] py-[var(--space-lg)]">
          <Button
            variant="Primary"
            size="Large"
            className="w-full"
            onClick={() => router.push(`/salas/${id}/entrar`)}
          >
            Pedir para entrar
          </Button>
        </div>
      )}

      

      {/* Footer — org/co-org: "Gerenciar sala" + "Convidar amigo" */}
      {isOrgOrCoOrg && room.status !== "CANCELED" && (
        <div className="border-t border-border-default bg-bg-app px-[var(--space-lg)] py-[var(--space-lg)] flex flex-col gap-[var(--space-md)]">
          <Button
            variant="Primary"
            size="Large"
            className="w-full"
            onClick={() => router.push(`/salas/${id}/gestao`)}
          >
            Gerenciar sala
          </Button>
          <Button
            variant="Secondary"
            size="Large"
            className="w-full"
            onClick={handleOpenInvite}
            disabled={inviteLoading}
          >
            {inviteLoading ? "Gerando..." : "Convite individual"}
          </Button>
        </div>
      )}

      {/* Invite BottomSheet */}
      <BottomSheet open={showInvite} onClose={() => setShowInvite(false)}>
        <p className="text-heading-h2 text-text-primary">Convite individual</p>
        <p className="text-caption-regular text-text-secondary">
          {room.title} · {totalConfirmed} de {totalSlots} vagas preenchidas
        </p>
        <p className="text-caption-regular text-text-secondary">
          Um link só para uma pessoa: vale por 24 horas e deixa de funcionar depois de usado, e fica registrado que foi você quem convidou. Para divulgar a sala num grupo, use o botão Compartilhar.
        </p>
        {inviteLoading ? (
          <p className="text-body-regular text-text-muted">Gerando link...</p>
        ) : inviteLink ? (
          <div className="flex flex-col gap-[var(--space-sm)]">
            <div className="bg-bg-raised border border-border-default rounded-[var(--radius-md)] px-[var(--space-lg)] py-[var(--space-md)] flex items-center justify-between gap-[var(--space-md)]">
              <span className="text-caption-regular text-text-primary truncate flex-1">
                {inviteLink}
              </span>
              <button
                type="button"
                onClick={handleCopyInvite}
                aria-label="Copiar link"
                className="text-text-secondary hover:text-text-primary transition-colors shrink-0"
              >
                {copied ? <Check size={18} /> : <Copy size={18} />}
              </button>
            </div>
            <p className="text-caption-regular text-text-muted">
              Expira em 24h · Uso único
            </p>
          </div>
        ) : null}
        <Button
          variant="Primary"
          size="Large"
          className="w-full"
          onClick={handleCopyInvite}
          disabled={!inviteLink || copied}
        >
          {copied ? "Copiado!" : "Copiar link e enviar"}
        </Button>
        <button
          type="button"
          className="w-full text-body-strong text-text-secondary py-[var(--space-sm)]"
          onClick={() => setShowInvite(false)}
        >
          Cancelar
        </button>
      </BottomSheet>

      {/* Share the room: shown where the device has no native share sheet (desktop) */}
      <BottomSheet open={showShare} onClose={() => setShowShare(false)}>
        <p className="text-heading-h2 text-text-primary">Compartilhar sala</p>
        <p className="text-caption-regular text-text-secondary">
          {room.title} · {dataHora}
        </p>
        <div className="bg-bg-raised border border-border-default rounded-[var(--radius-md)] px-[var(--space-lg)] py-[var(--space-md)] flex items-center justify-between gap-[var(--space-md)]">
          <span className="text-caption-regular text-text-primary truncate flex-1">
            {sharePayload.url}
          </span>
          <button
            type="button"
            onClick={handleCopyShare}
            aria-label="Copiar link da sala"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:text-text-primary"
          >
            {shareCopied ? <Check size={18} /> : <Copy size={18} />}
          </button>
        </div>
        <p className="text-caption-regular text-text-muted">
          Link aberto: não expira e qualquer pessoa pode usar, ideal para o grupo. Quem abrir escolhe a
          função (linha ou goleiro) e envia o pedido; a entrada continua sujeita às regras da sala.
        </p>
        <Button variant="Primary" size="Large" className="w-full" onClick={handleCopyShare}>
          {shareCopied ? "Link copiado!" : "Copiar link"}
        </Button>
        <a
          href={whatsappLink(sharePayload)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setShowShare(false)}
          className="inline-flex h-[52px] w-full items-center justify-center rounded-md border border-border-default bg-bg-raised text-body-strong font-semibold text-text-primary transition active:scale-[.98]"
        >
          Enviar no WhatsApp
        </a>
        <button
          type="button"
          className="w-full text-body-strong text-text-secondary py-[var(--space-sm)]"
          onClick={() => setShowShare(false)}
        >
          Fechar
        </button>
      </BottomSheet>

      {/* Confirmation before leaving: leaving gives up the place, so it is never one tap */}
      <BottomSheet open={showLeave} onClose={() => (leaving ? undefined : setShowLeave(false))}>
        <p className="text-heading-h2 text-text-primary">Sair da sala?</p>
        <p className="text-body-regular text-text-secondary">{room.title}</p>
        <p className="text-body-regular text-text-secondary">{leaveConsequence}</p>
        <Button
          variant="Danger"
          size="Large"
          className="w-full"
          onClick={handleLeave}
          disabled={leaving}
        >
          {leaving ? "Saindo..." : "Sair da sala"}
        </Button>
        <Button
          variant="Secondary"
          size="Large"
          className="w-full"
          onClick={() => setShowLeave(false)}
          disabled={leaving}
        >
          Ficar na sala
        </Button>
      </BottomSheet>
    </div>
  );
}
