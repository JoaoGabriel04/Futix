"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Undo2, Pause, Play, ArrowLeftRight, ArrowRight, RotateCcw } from "lucide-react";
import { MarqueeText } from "../../../../../components/ui/MarqueeText";
import { toast } from "sonner";
import useSWR from "swr";
import { GOALS_TO_WIN } from "@fut/shared";
import { useRoom } from "../../../../../hooks/useRoom";
import { useRoomSession } from "../../../../../hooks/useRoomSession";
import type { SessionTeam, SessionMatch } from "../../../../../hooks/useRoomSession";
import { useMatchTimer } from "../../../../../hooks/useMatchTimer";
import { useWeights } from "../../../../../hooks/useWeights";
import { getSocket } from "../../../../../lib/socket";
import { pauseMatch, resumeMatch, restartMatch, endMatch, undoLastGoal, startMatch, finishRoom } from "../../../../../lib/matchApi";
import { ConfirmSheet } from "../../../../../components/ui/ConfirmSheet";
import { RedistributeSheet } from "../../../../../components/domain/RedistributeSheet";
import { apiFetch } from "../../../../../lib/api";
import { keys } from "../../../../../lib/keys";
import { Badge } from "../../../../../components/ui/Badge";
import { Button } from "../../../../../components/ui/Button";
import { WeightChip } from "../../../../../components/ui/WeightChip";
import { GoalSheet } from "./GoalSheet";
import PartidaLoading from "./loading";
import { EmptyState } from "../../../../../components/ui/EmptyState";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface MatchEventPayload {
  matchId: string;
  status: "LIVE" | "PAUSED" | "FINISHED";
  elapsedSeconds: number;
  startedAt: string;
  limitSeconds: number;
  serverNow: string;
  scoreA: number;
  scoreB: number;
  winnerTeamId?: string | null;
  endReason?: string | null;
  // Present on match:goal / match:ended after a goal: the play itself, so the screen does not
  // have to guess the team from the score nor lose who scored.
  event?: {
    id: string;
    type: "GOAL" | "OWN_GOAL";
    teamId: string;
    scorerId: string | null;
    assistId: string | null;
    atSecond: number;
  } | null;
}

// `elapsedSeconds` only holds the time accumulated up to the last pause; a running match also
// has the segment since `startedAt`. Without it every play showed "00:00" in the event list.
function playedAt(data: MatchEventPayload): number {
  if (data.status !== "LIVE") return data.elapsedSeconds;
  const running = Math.floor(
    (new Date(data.serverNow).getTime() - new Date(data.startedAt).getTime()) / 1000,
  );
  return Math.min(data.elapsedSeconds + Math.max(0, running), data.limitSeconds);
}

interface LocalEvent {
  id: string;
  atSecond: number;
  title: string;
  subtitle: string;
  undone?: boolean;
}

type SwapEntry = {
  teamId: string;
  withTeamId: string;
  outPlayerIds: string[];
  inPlayerIds: string[];
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatSeconds(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

interface PartidaClientProps {
  id: string;
}

export function PartidaClient({ id }: PartidaClientProps) {
  const router = useRouter();

  // Data
  const { room, isLoading: roomLoading } = useRoom(id);
  const { session, isLoading: sessionLoading, mutate: mutateSession } = useRoomSession(id);
  const { weights } = useWeights(id);

  // Server clock offset (from latest socket event)
  const offsetRef = useRef<number>(0);

  // Local match events (not persisted across reloads)
  const [localEvents, setLocalEvents] = useState<LocalEvent[]>([]);

  // Goal team id — opens GoalSheet when set
  const [goalTeamId, setGoalTeamId] = useState<string | null>(null);

  // Finished match state (Tela 12)
  const [finishedMatch, setFinishedMatch] = useState<SessionMatch | null>(null);

  // Per-button loading states
  const [loadingUndo, setLoadingUndo] = useState(false);
  const [loadingPause, setLoadingPause] = useState(false);
  const [loadingEnd, setLoadingEnd] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [showRedistribute, setShowRedistribute] = useState(false);
  const [loadingRestart, setLoadingRestart] = useState(false);
  const [loadingStart, setLoadingStart] = useState(false);
  const [loadingFinish, setLoadingFinish] = useState(false);

  // Track previous scores for goal diffing in socket handler
  const prevScoreRef = useRef<{ scoreA: number; scoreB: number }>({ scoreA: 0, scoreB: 0 });

  // Always-current session ref so socket handlers resolve team names even after SWR updates
  const sessionRef = useRef(session);
  useEffect(() => { sessionRef.current = session; }, [session]);

  // Same for the room, to turn the scorer/assist ids of a goal event into names
  const roomRef = useRef(room);
  useEffect(() => { roomRef.current = room; }, [room]);

  // Force fresh session on every mount — bypasses dedupingInterval after back-navigation
  useEffect(() => {
    void mutateSession();
  }, [mutateSession]);

  const match = session?.currentMatch ?? null;

  // Keep prevScoreRef in sync with the latest known score from SWR
  useEffect(() => {
    if (match) {
      prevScoreRef.current = { scoreA: match.scoreA, scoreB: match.scoreB };
    }
  }, [match?.scoreA, match?.scoreB]);

  // Page-reload recovery: if no currentMatch but lastRotation exists, fetch the last match
  const needsFinishedMatch = !match && !!session?.lastRotation && !finishedMatch;
  const { data: matchesList } = useSWR<SessionMatch[]>(
    needsFinishedMatch ? keys.matches(id) : null,
    (path: string) => apiFetch<SessionMatch[]>(path),
  );

  useEffect(() => {
    if (matchesList && matchesList.length > 0 && !finishedMatch) {
      const last = matchesList[matchesList.length - 1];
      setFinishedMatch(last ?? null);
    }
  }, [matchesList, finishedMatch]);

  // The session may be cached from the draw screen (no match yet) when we arrive right after
  // "Iniciar partida"; without this the organizer saw "Nenhuma partida em andamento" until reload.
  useEffect(() => {
    void mutateSession();
  }, [mutateSession]);

  // ---------------------------------------------------------------------------
  // Socket: subscribe to match events
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const socket = getSocket();
    // The server forgets which rooms a socket joined when the connection drops, so the room
    // is joined again on every (re)connect, not only once. Joining twice is harmless.
    const joinRoom = () => {
      socket.emit("room:join", id);
    };
    socket.connect();
    joinRoom();
    socket.on("connect", joinRoom);

    function addEvent(event: LocalEvent) {
      setLocalEvents((prev) => [event, ...prev]);
    }

    function handleStarted(data: MatchEventPayload) {
      offsetRef.current = new Date(data.serverNow).getTime() - Date.now();
      mutateSession();
      addEvent({
        id: Date.now().toString(),
        atSecond: playedAt(data),
        title: "Início",
        subtitle: `Partida ${sessionRef.current?.currentMatch?.number ?? ""} começou`,
      });
    }

    function handleGoal(data: MatchEventPayload) {
      offsetRef.current = new Date(data.serverNow).getTime() - Date.now();

      // Determine which team scored by comparing incoming scores to last known
      const prev = prevScoreRef.current;
      let scoringTeamName = "";

      const currentSession = sessionRef.current;
      if (currentSession) {
        const teamA = currentSession.teams.find((t) => t.id === currentSession.currentMatch?.teamAId);
        const teamB = currentSession.teams.find((t) => t.id === currentSession.currentMatch?.teamBId);
        if (data.event) {
          // authoritative: the server says which team the point went to
          scoringTeamName = currentSession.teams.find((t) => t.id === data.event?.teamId)?.name ?? "";
        } else if (data.scoreA > prev.scoreA && teamA) {
          scoringTeamName = teamA.name;
        } else if (data.scoreB > prev.scoreB && teamB) {
          scoringTeamName = teamB.name;
        }
      }

      // "Fulano" / "Fulano · assist. Ciclano" / "Gol contra de Fulano"
      const nameOf = (uid: string | null | undefined): string =>
        (uid && roomRef.current?.members.find((m) => m.userId === uid)?.user.name) || "";
      let playSubtitle = "";
      if (data.event) {
        const scorer = nameOf(data.event.scorerId);
        const assist = nameOf(data.event.assistId);
        playSubtitle =
          data.event.type === "OWN_GOAL"
            ? scorer ? `Gol contra de ${scorer}` : "Gol contra"
            : [scorer, assist ? `assist. ${assist}` : ""].filter(Boolean).join(" · ");
      }

      // Update prev ref immediately so next event compares from new baseline
      prevScoreRef.current = { scoreA: data.scoreA, scoreB: data.scoreB };

      mutateSession();
      addEvent({
        id: Date.now().toString(),
        atSecond: playedAt(data),
        title: scoringTeamName ? `Gol · ${scoringTeamName}` : "Gol",
        subtitle: playSubtitle,
      });
    }

    function handleGoalUndone(data: MatchEventPayload) {
      offsetRef.current = new Date(data.serverNow).getTime() - Date.now();
      prevScoreRef.current = { scoreA: data.scoreA, scoreB: data.scoreB };
      mutateSession();
      addEvent({
        id: Date.now().toString(),
        atSecond: playedAt(data),
        title: "Gol anulado",
        subtitle: "",
        undone: true,
      });
    }

    function handlePaused(data: MatchEventPayload) {
      offsetRef.current = new Date(data.serverNow).getTime() - Date.now();
      mutateSession();
    }

    function handleResumed(data: MatchEventPayload) {
      offsetRef.current = new Date(data.serverNow).getTime() - Date.now();
      mutateSession();
    }

    function handleTeamsUpdated() {
      mutateSession();
    }

    function handleRestarted(data: MatchEventPayload) {
      offsetRef.current = new Date(data.serverNow).getTime() - Date.now();
      prevScoreRef.current = { scoreA: 0, scoreB: 0 };
      setLocalEvents([{ id: Date.now().toString(), atSecond: 0, title: "Partida reiniciada", subtitle: "Placar e cronômetro voltaram a zero" }]);
      mutateSession();
    }

    function handleMatchEnded(data: MatchEventPayload) {
      offsetRef.current = new Date(data.serverNow).getTime() - Date.now();
      const currentMatch = sessionRef.current?.currentMatch;
      if (currentMatch) {
        setFinishedMatch({
          ...currentMatch,
          status: "FINISHED",
          scoreA: data.scoreA,
          scoreB: data.scoreB,
          winnerTeamId: data.winnerTeamId ?? null,
        });
      }
      mutateSession();
    }

    function handleRoomFinished() {
      router.push(`/salas/${id}/resumo`);
    }

    socket.on("match:started", handleStarted);
    socket.on("match:goal", handleGoal);
    socket.on("match:goal-undone", handleGoalUndone);
    socket.on("match:paused", handlePaused);
    socket.on("match:resumed", handleResumed);
    socket.on("match:restarted", handleRestarted);
    socket.on("teams:updated", handleTeamsUpdated);
    socket.on("match:ended", handleMatchEnded);
    socket.on("room:finished", handleRoomFinished);

    return () => {
      socket.off("connect", joinRoom);
      socket.off("match:started", handleStarted);
      socket.off("match:goal", handleGoal);
      socket.off("match:goal-undone", handleGoalUndone);
      socket.off("match:paused", handlePaused);
      socket.off("match:resumed", handleResumed);
      socket.off("match:restarted", handleRestarted);
      socket.off("teams:updated", handleTeamsUpdated);
      socket.off("match:ended", handleMatchEnded);
      socket.off("room:finished", handleRoomFinished);
      socket.emit("room:leave", id);
      socket.disconnect();
    };
  }, [id]);

  // ---------------------------------------------------------------------------
  // Timer
  // ---------------------------------------------------------------------------
  const { elapsedStr, limitStr, elapsedSeconds: timerElapsed } = useMatchTimer({
    status: match?.status ?? null,
    startedAt: match?.startedAt ?? null,
    elapsedSeconds: match?.elapsedSeconds ?? 0,
    limitSeconds: match?.limitSeconds ?? 0,
    offset: offsetRef.current,
  });

  // ---------------------------------------------------------------------------
  // Loading / empty states
  // ---------------------------------------------------------------------------
  if (sessionLoading || roomLoading) return <PartidaLoading />;

  if (!session || (!session.currentMatch && !session.lastRotation)) {
    return (
      <div className="p-[var(--space-lg)] flex flex-col gap-[var(--space-md)]">
        <button
          type="button"
          onClick={() => router.back()}
          className="text-text-secondary hover:text-text-primary transition-colors self-start"
          aria-label="Voltar"
        >
          <ArrowLeft size={22} />
        </button>
        <EmptyState
          title="Nenhuma partida em andamento"
          description="Aguarde o organizador iniciar a partida."
        />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Derived values
  // ---------------------------------------------------------------------------
  const isOrgOrCoOrg =
    room?.myMember?.role === "ORGANIZER" || room?.myMember?.role === "CO_ORGANIZER";

  const teamA: SessionTeam | undefined = match
    ? session.teams.find((t) => t.id === match.teamAId)
    : undefined;
  const teamB: SessionTeam | undefined = match
    ? session.teams.find((t) => t.id === match.teamBId)
    : undefined;

  const scoreA = match?.scoreA ?? 0;
  const scoreB = match?.scoreB ?? 0;
  const leadingTeamId =
    scoreA > scoreB ? match?.teamAId : scoreB > scoreA ? match?.teamBId : null;

  const queueTeams = session.teams
    .filter((t) => t.queuePosition !== null)
    .slice()
    .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));

  // FINISHED state
  const isFinishedState = !match && !!session.lastRotation;
  const effectiveFinishedMatch = finishedMatch ?? (matchesList?.[matchesList.length - 1] ?? null);

  function resolveMemberName(userId: string): string {
    const member = room?.members.find((m) => m.userId === userId);
    return member?.user.nickname ?? member?.user.name ?? userId;
  }

  // ---------------------------------------------------------------------------
  // Action handlers
  // ---------------------------------------------------------------------------
  async function handleUndo() {
    if (!match) return;
    setLoadingUndo(true);
    try {
      await undoLastGoal(match.id);
      await mutateSession();
    } catch (e) {
      toast.error((e as Error).message ?? "Erro ao desfazer gol.");
    } finally {
      setLoadingUndo(false);
    }
  }

  async function handlePauseResume() {
    if (!match) return;
    setLoadingPause(true);
    try {
      if (match.status === "LIVE") {
        await pauseMatch(match.id);
      } else {
        await resumeMatch(match.id);
      }
      await mutateSession();
    } catch (e) {
      toast.error((e as Error).message ?? "Erro ao pausar/retomar partida.");
    } finally {
      setLoadingPause(false);
    }
  }

  function handleEnd() {
    if (!match) return;
    toast.warning("Encerrar a partida agora?", {
      action: { label: "Encerrar", onClick: () => { void executeEnd(); } },
      cancel: { label: "Cancelar", onClick: () => {} },
      duration: 8000,
      id: "confirm-end",
    });
  }

  async function executeRestart() {
    if (!match) return;
    setLoadingRestart(true);
    try {
      await restartMatch(match.id);
      await mutateSession();
      setConfirmRestart(false);
    } catch (e) {
      toast.error((e as Error).message ?? "Erro ao reiniciar partida.");
    } finally {
      setLoadingRestart(false);
    }
  }

  async function executeEnd() {
    if (!match) return;
    setLoadingEnd(true);
    try {
      await endMatch(match.id);
      await mutateSession();
    } catch (e) {
      toast.error((e as Error).message ?? "Erro ao encerrar partida.");
    } finally {
      setLoadingEnd(false);
    }
  }

  async function handleStartNextMatch() {
    setLoadingStart(true);
    try {
      await startMatch(id);
      setFinishedMatch(null);
      await mutateSession();
    } catch (e) {
      toast.error((e as Error).message ?? "Erro ao iniciar partida.");
    } finally {
      setLoadingStart(false);
    }
  }

  function handleFinishRoom() {
    toast.warning("Encerrar a sala? Esta ação não pode ser desfeita.", {
      action: { label: "Encerrar sala", onClick: () => { void executeFinishRoom(); } },
      cancel: { label: "Cancelar", onClick: () => {} },
      duration: 8000,
      id: "confirm-finish",
    });
  }

  async function executeFinishRoom() {
    setLoadingFinish(true);
    try {
      await finishRoom(id);
      // navigation driven by room:finished socket event
    } catch (e) {
      toast.error((e as Error).message ?? "Erro ao encerrar sala.");
      setLoadingFinish(false);
    }
  }

  // ---------------------------------------------------------------------------
  // FINISHED state (Tela 12)
  // ---------------------------------------------------------------------------
  if (isFinishedState && !effectiveFinishedMatch) {
    return (
      <p className="text-body-regular text-text-muted p-[var(--space-lg)]">
        Carregando resultado...
      </p>
    );
  }

  if (isFinishedState && effectiveFinishedMatch) {
    const fm = effectiveFinishedMatch;
    const finTeamA = session.teams.find((t) => t.id === fm.teamAId);
    const finTeamB = session.teams.find((t) => t.id === fm.teamBId);
    const winnerIsA = fm.winnerTeamId === fm.teamAId;
    const winnerIsB = fm.winnerTeamId === fm.teamBId;
    const nextMatchNumber = fm.number + 1;

    // Result subtitle
    let resultSubtitle = "Empate";
    if (fm.winnerTeamId) {
      const winnerTeam = session.teams.find((t) => t.id === fm.winnerTeamId);
      const wins = winnerTeam?.consecutiveWins ?? 1;
      const ordinal = wins === 1 ? "1ª" : `${wins}ª`;
      resultSubtitle = `${winnerTeam?.name ?? "Time"} venceu · ${ordinal} vitória seguida`;
    }

    // Swap section
    const rotation = session.lastRotation!;
    const swaps = rotation.swaps as SwapEntry[];
    const hasSwaps = swaps && swaps.length > 0 && rotation.kind !== "NONE";

    // Next match teams
    const courtTeams = rotation.courtAfter
      .map((tid) => session.teams.find((t) => t.id === tid)?.name ?? "?");
    const queueNames = rotation.queueAfter
      .map((tid) => session.teams.find((t) => t.id === tid)?.name ?? "?");

    return (
      <div className="bg-bg-app flex flex-col h-full">
        {/* Scrollable content */}
        <div
          className={[
            "flex-1 overflow-y-auto p-[var(--space-lg)] flex flex-col gap-[var(--space-lg)]",
            "lg:grid lg:grid-cols-2 lg:gap-[var(--space-xl)] lg:items-start",
          ].join(" ")}
        >
          {/* LEFT COLUMN */}
          <div className="flex flex-col gap-[var(--space-lg)]">
            {/* Header */}
            <div className="flex items-center gap-[var(--space-md)]">
              <button
                type="button"
                onClick={() => router.back()}
                className="text-text-secondary hover:text-text-primary transition-colors"
                aria-label="Voltar"
              >
                <ArrowLeft size={22} />
              </button>
              <div className="flex flex-col flex-1 min-w-0">
                <p className="text-heading-h3 text-text-primary">
                  Partida {fm.number} encerrada
                </p>
                <p className="text-caption-regular text-text-secondary truncate">
                  {room?.title ?? ""}
                </p>
              </div>
            </div>

            {/* Result card */}
            <div className="bg-bg-surface border border-border-default rounded-[var(--radius-lg)] p-[var(--space-lg)] flex flex-col gap-[var(--space-sm)]">
              <div className="flex items-center justify-center gap-[var(--space-lg)]">
                <p className="text-body-strong text-text-primary text-right flex-1">{finTeamA?.name ?? ""}</p>
                <p className={`text-display-h1 ${winnerIsA ? "text-accent-default" : "text-text-primary"}`}>
                  {fm.scoreA}
                </p>
                <p className="text-heading-h3 text-text-muted">x</p>
                <p className={`text-display-h1 ${winnerIsB ? "text-accent-default" : "text-text-primary"}`}>
                  {fm.scoreB}
                </p>
                <p className="text-body-strong text-text-primary flex-1">{finTeamB?.name ?? ""}</p>
              </div>
              <p className="text-caption-regular text-text-secondary text-center">{resultSubtitle}</p>
            </div>

            {/* TROCAS SORTEADAS section */}
            <div className="flex flex-col gap-[var(--space-sm)]">
              <p className="text-overline text-text-muted">Mudanças de time</p>
              <div className="bg-bg-surface border border-border-default rounded-[var(--radius-lg)] p-[var(--space-lg)] flex flex-col gap-[var(--space-md)]">
                {!hasSwaps ? (
                  <p className="text-caption-regular text-text-muted">Ninguém muda de time nesta rodada.</p>
                ) : (
                  <>
                    {swaps.map((swap, swapIdx) => {
                      const teamName = (tid: string) => session.teams.find((t) => t.id === tid)?.name ?? "Time";
                      const isTransfer = swap.inPlayerIds.length === 0;
                      const n = swap.outPlayerIds.length;
                      const levelOf = (pid: string | undefined) =>
                        isOrgOrCoOrg && pid ? weights.find((w) => w.playerId === pid)?.level : undefined;
                      return (
                        <div key={swapIdx} className="flex flex-col gap-[var(--space-sm)]">
                          <p className="text-caption-regular text-text-secondary">
                            {isTransfer
                              ? `${teamName(swap.teamId)} cede ${n} jogador${n !== 1 ? "es" : ""} para completar o ${teamName(swap.withTeamId)}, que estava incompleto.`
                              : `${teamName(swap.teamId)} perdeu e troca ${n} jogador${n !== 1 ? "es" : ""} com ${teamName(swap.withTeamId)}, a última barreira, por peso equivalente.`}
                          </p>
                          {swap.outPlayerIds.map((outId, pairIdx) => {
                            const inId = swap.inPlayerIds[pairIdx];
                            const outLevel = levelOf(outId);
                            const inLevel = levelOf(inId);
                            return (
                              <div
                                key={`${swapIdx}-${pairIdx}`}
                                className="bg-bg-raised rounded-[var(--radius-md)] p-[var(--space-md)] flex items-center gap-[var(--space-sm)]"
                              >
                                <div className="flex min-w-0 flex-1 flex-col gap-[var(--space-xs)]">
                                  <p className="text-caption-regular text-text-muted">
                                    {isTransfer ? `Sai do ${teamName(swap.teamId)}` : `Sai do ${teamName(swap.teamId)}`}
                                  </p>
                                  <div className="flex min-w-0 items-center gap-[var(--space-sm)]">
                                    <p className="min-w-0 flex-1 text-body-strong text-text-primary"><MarqueeText>{resolveMemberName(outId)}</MarqueeText></p>
                                    {outLevel && <WeightChip level={outLevel} />}
                                  </div>
                                </div>
                                {isTransfer ? <ArrowRight size={18} className="text-text-muted shrink-0" /> : <ArrowLeftRight size={18} className="text-text-muted shrink-0" />}
                                <div className="flex min-w-0 flex-1 flex-col gap-[var(--space-xs)]">
                                  {isTransfer ? (
                                    <>
                                      <p className="text-caption-regular text-text-muted">Vai para o</p>
                                      <p className="text-body-strong text-text-primary"><MarqueeText>{teamName(swap.withTeamId)}</MarqueeText></p>
                                    </>
                                  ) : (
                                    <>
                                      <p className="text-caption-regular text-text-muted">Sai do {teamName(swap.withTeamId)}</p>
                                      <div className="flex min-w-0 items-center gap-[var(--space-sm)]">
                                        <p className="min-w-0 flex-1 text-body-strong text-text-primary"><MarqueeText>{inId ? resolveMemberName(inId) : "?"}</MarqueeText></p>
                                        {inLevel && <WeightChip level={inLevel} />}
                                      </div>
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN */}
          <div className="flex flex-col gap-[var(--space-lg)]">
            {/* PRÓXIMA PARTIDA section */}
            <div className="flex flex-col gap-[var(--space-sm)]">
              <p className="text-overline text-text-muted">Próxima partida</p>
              <div className="bg-accent-subtle border border-accent-default rounded-[var(--radius-lg)] p-[var(--space-lg)] flex flex-col gap-[var(--space-sm)]">
                <div className="flex items-center gap-[var(--space-md)]">
                  <p className="text-body-strong text-text-secondary flex-1">
                    Partida {nextMatchNumber}
                  </p>
                  <p className="text-heading-h3 text-text-primary">{courtTeams.join(" x ")}</p>
                </div>
                {queueNames.length > 0 && (
                  <p className="text-caption-regular text-text-secondary">
                    Fila depois: {queueNames.join(", ")}
                  </p>
                )}
              </div>
            </div>

            {/* Desktop-only org actions (hidden on mobile — shown in bottom bar) */}
            {isOrgOrCoOrg && (
              <div className="hidden lg:flex flex-col gap-[var(--space-sm)]">
                <Button
                  variant={room?.rotationMode === "MANUAL" ? "Secondary" : "Ghost"}
                  size="Large"
                  className="w-full"
                  onClick={() => setShowRedistribute(true)}
                >
                  <ArrowLeftRight size={18} />
                  Redistribuir times
                </Button>
                <Button
                  variant="Primary"
                  size="Large"
                  className="w-full"
                  onClick={handleStartNextMatch}
                  disabled={loadingStart}
                >
                  {loadingStart ? "Iniciando..." : `Iniciar partida ${nextMatchNumber}`}
                </Button>
                <Button
                  variant="Ghost"
                  size="Large"
                  className="w-full"
                  onClick={handleFinishRoom}
                  disabled={loadingFinish}
                >
                  {loadingFinish ? "Encerrando..." : "Encerrar sala"}
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Bottom action bar — org/co-org only, mobile */}
        {isOrgOrCoOrg && (
          <div
            className="bg-bg-sidebar border-t border-border-default pt-[var(--space-md)] px-[var(--space-lg)] lg:hidden flex flex-col gap-[var(--space-sm)]"
            style={{ paddingBottom: "max(var(--space-2xl), env(safe-area-inset-bottom))" }}
          >
            <Button
              variant={room?.rotationMode === "MANUAL" ? "Secondary" : "Ghost"}
              size="Large"
              className="w-full"
              onClick={() => setShowRedistribute(true)}
            >
              <ArrowLeftRight size={18} />
              Redistribuir times
            </Button>
            <Button
              variant="Primary"
              size="Large"
              className="w-full"
              onClick={handleStartNextMatch}
              disabled={loadingStart}
            >
              {loadingStart ? "Iniciando..." : `Iniciar partida ${nextMatchNumber}`}
            </Button>
          </div>
        )}
        {isOrgOrCoOrg && (
          <RedistributeSheet
            open={showRedistribute}
            onClose={() => setShowRedistribute(false)}
            roomId={id}
            teams={session.teams}
            nameOf={resolveMemberName}
            levelOf={(p) => weights.find((w) => w.playerId === p)?.level}
            maxStarsPerTeam={room?.maxStarsPerTeam ?? 3}
            onApplied={() => void mutateSession()}
          />
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Render — LIVE/PAUSED view (Tela 10)
  // ---------------------------------------------------------------------------
  return (
    <div className="bg-bg-app flex flex-col h-full">
      {/* Scrollable content */}
      <div
        className={[
          "flex-1 overflow-y-auto p-[var(--space-lg)] flex flex-col gap-[var(--space-lg)]",
          "lg:grid lg:grid-cols-2 lg:gap-[var(--space-xl)] lg:items-start",
        ].join(" ")}
      >
        {/* LEFT COLUMN */}
        <div className="flex flex-col gap-[var(--space-lg)]">
          {/* Header */}
          <div className="flex items-center gap-[var(--space-md)]">
            <button
              type="button"
              onClick={() => router.back()}
              className="text-text-secondary hover:text-text-primary transition-colors"
              aria-label="Voltar"
            >
              <ArrowLeft size={22} />
            </button>
            <div className="flex flex-col flex-1 min-w-0">
              <p className="text-heading-h3 text-text-primary">
                Partida {match?.number ?? ""}
              </p>
              <p className="text-caption-regular text-text-secondary truncate">
                {room?.title ?? ""}
              </p>
            </div>
            {match?.status === "LIVE" && <Badge status="Ao vivo" />}
          </div>

          {/* Timer card */}
          <div
            className={[
              "bg-bg-surface border border-border-default rounded-[var(--radius-lg)] p-[var(--space-lg)]",
              "flex flex-col items-center gap-[var(--space-xs)]",
            ].join(" ")}
          >
            <p className="text-display-h1 text-text-primary">{elapsedStr}</p>
            <p className="text-caption-regular text-text-secondary">
              de {limitStr} · {GOALS_TO_WIN} gols encerram
            </p>
          </div>

          {/* Team cards */}
          <div className="flex gap-[var(--space-md)]">
            {[
              { team: teamA, score: scoreA, teamId: match?.teamAId },
              { team: teamB, score: scoreB, teamId: match?.teamBId },
            ].map(({ team, score, teamId }) => {
              if (!team || !teamId) return null;
              const isLeading = leadingTeamId === teamId;
              return (
                <div
                  key={teamId}
                  className={[
                    "flex-1 flex flex-col items-center gap-[var(--space-sm)]",
                    "p-[var(--space-lg)] rounded-[var(--radius-lg)] border",
                    isLeading
                      ? "bg-accent-subtle border-accent-default"
                      : "bg-bg-surface border-border-default",
                  ].join(" ")}
                >
                  <p className="text-body-strong text-text-secondary text-center">{team.name}</p>
                  <p className="text-display-h1 text-text-primary">{score}</p>
                  {isOrgOrCoOrg && match?.status === "LIVE" && (
                    <Button
                      variant="Primary"
                      size="Small"
                      className="w-full"
                      onClick={() => setGoalTeamId(teamId)}
                    >
                      + Gol
                    </Button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Player roster — side-by-side under team cards */}
          {match && room && (
            <div className="flex gap-[var(--space-md)]">
              {[match.teamAPlayerIds, match.teamBPlayerIds].map((playerIds, idx) => (
                <ul key={idx} className="flex-1 flex flex-col gap-[var(--space-xs)]">
                  {playerIds.map((pid) => (
                    <li key={pid} className="text-caption-regular text-text-secondary truncate">
                      {resolveMemberName(pid)}
                    </li>
                  ))}
                </ul>
              ))}
            </div>
          )}
        </div>

        {/* RIGHT COLUMN */}
        <div className="flex flex-col gap-[var(--space-lg)]">
          {/* LANCES section */}
          <div className="flex flex-col gap-[var(--space-sm)]">
            <p className="text-overline text-text-muted">LANCES</p>
            <div
              className={[
                "bg-bg-surface border border-border-default rounded-[var(--radius-lg)]",
                "p-[var(--space-lg)] flex flex-col gap-[var(--space-md)]",
              ].join(" ")}
            >
              {localEvents.length === 0 ? (
                <p className="text-caption-regular text-text-muted">Aguardando lances...</p>
              ) : (
                localEvents.map((event) => (
                  <div key={event.id} className="flex gap-[var(--space-md)] items-center">
                    <span className="text-caption-strong text-text-muted shrink-0">
                      {formatSeconds(event.atSecond)}
                    </span>
                    <div className="flex-1 flex flex-col gap-[var(--space-xs)]">
                      <span
                        className={[
                          "text-body-strong",
                          event.undone ? "text-text-muted line-through" : "text-text-primary",
                        ].join(" ")}
                      >
                        {event.title}
                      </span>
                      {event.subtitle ? (
                        <p className="text-caption-regular text-text-secondary">{event.subtitle}</p>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* FILA section */}
          {queueTeams.length > 0 && (
            <div className="flex flex-col gap-[var(--space-sm)]">
              <p className="text-caption-strong text-text-muted">Fila</p>
              <div className="flex flex-wrap gap-[var(--space-sm)]">
                {queueTeams.map((team) => (
                  <span
                    key={team.id}
                    className={[
                      "bg-bg-raised border border-border-default rounded-full",
                      "px-[var(--space-md)] py-[var(--space-sm)]",
                      "text-caption-strong text-text-primary",
                    ].join(" ")}
                  >
                    {team.queuePosition}º {team.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom action bar — org/co-org only, not FINISHED */}
      {isOrgOrCoOrg && match && match.status !== "FINISHED" && (
        <div
          className="bg-bg-sidebar border-t border-border-default pt-[var(--space-md)] px-[var(--space-lg)] flex flex-col gap-[var(--space-sm)]"
          style={{ paddingBottom: "max(var(--space-2xl), env(safe-area-inset-bottom))" }}
        >
          {/* Row 1: Desfazer + Pausar/Retomar */}
          <div className="flex gap-[var(--space-md)]">
            <Button
              variant="Secondary"
              size="Large"
              className="flex-1"
              onClick={handleUndo}
              disabled={loadingUndo || (match ? match.scoreA + match.scoreB === 0 : true)}
            >
              <Undo2 size={18} />
              {loadingUndo ? "Desfazendo..." : "Desfazer"}
            </Button>
            <Button
              variant="Secondary"
              size="Large"
              className="flex-1"
              onClick={handlePauseResume}
              disabled={loadingPause}
            >
              {match.status === "LIVE" ? (
                <>
                  <Pause size={18} />
                  {loadingPause ? "Pausando..." : "Pausar"}
                </>
              ) : (
                <>
                  <Play size={18} />
                  {loadingPause ? "Retomando..." : "Retomar"}
                </>
              )}
            </Button>
          </div>
          {/* Row 2: Reiniciar + Encerrar partida */}
          <div className="flex gap-[var(--space-md)]">
            <Button
              variant="Ghost"
              size="Large"
              className="flex-1"
              onClick={() => setConfirmRestart(true)}
              disabled={loadingRestart || loadingEnd}
            >
              <RotateCcw size={18} />
              Reiniciar
            </Button>
            <Button
              variant="Ghost"
              size="Large"
              className="flex-1"
              onClick={handleEnd}
              disabled={loadingEnd}
            >
              {loadingEnd ? "Encerrando..." : "Encerrar partida"}
            </Button>
          </div>
        </div>
      )}

      <ConfirmSheet
        open={confirmRestart}
        onClose={() => setConfirmRestart(false)}
        title="Reiniciar a partida?"
        description="O placar e o cronômetro voltam a zero e os gols marcados são desfeitos. Os times continuam os mesmos."
        confirmLabel="Reiniciar partida"
        loading={loadingRestart}
        loadingLabel="Reiniciando..."
        onConfirm={() => void executeRestart()}
      />

      {/* GoalSheet overlay */}
      {goalTeamId !== null && match && room && (
        <GoalSheet
          matchId={match.id}
          teamId={goalTeamId}
          teamName={session.teams.find((t) => t.id === goalTeamId)?.name ?? ""}
          playerIds={goalTeamId === match.teamAId ? match.teamAPlayerIds : match.teamBPlayerIds}
          otherTeamPlayerIds={goalTeamId === match.teamAId ? match.teamBPlayerIds : match.teamAPlayerIds}
          members={room.members}
          elapsedSeconds={timerElapsed}
          onClose={() => setGoalTeamId(null)}
          onSuccess={() => {
            setGoalTeamId(null);
            void mutateSession();
          }}
        />
      )}
    </div>
  );
}
