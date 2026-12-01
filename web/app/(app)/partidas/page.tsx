"use client";

import Link from "next/link";
import { preload } from "swr";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Button } from "../../../components/ui/Button";
import { MatchCard } from "../../../components/domain/MatchCard";
import PartidasLoading from "./loading";
import { EmptyState } from "../../../components/ui/EmptyState";
import { ErrorState } from "../../../components/ui/ErrorState";
import { useRooms } from "../../../hooks/useRooms";
import type { RoomSummary } from "../../../hooks/useRooms";
import { apiFetch } from "../../../lib/api";
import { isRoomInProgress } from "../../../lib/roomState";
import { keys } from "../../../lib/keys";

function statusToBadge(
  r: RoomSummary,
): "Confirmado" | "Pendente" | "Espera" | "Recusado" | "Organizador" | undefined {
  if (r.myRole === "ORGANIZER" || r.myRole === "CO_ORGANIZER") return "Organizador";
  if (r.myStatus === "CONFIRMED") return "Confirmado";
  if (r.myStatus === "PENDING") return "Pendente";
  if (r.myStatus === "WAITLIST") return "Espera";
  if (r.myStatus === "REJECTED") return "Recusado";
  return undefined;
}

function totalSlots(r: RoomSummary): number {
  return r.lineSlots + r.goalkeeperSlots;
}

function totalConfirmed(r: RoomSummary): number {
  return r.confirmedLine + r.confirmedGoalkeepers;
}

export default function PartidasPage() {
  const router = useRouter();
  const { rooms, isLoading, error, mutate } = useRooms();

  if (isLoading) return <PartidasLoading />;
  if (error) return <ErrorState onRetry={() => mutate()} />;

  return (
    <div className="animate-page-enter w-full max-w-2xl mx-auto p-[var(--space-lg)] lg:p-[var(--space-3xl)] flex flex-col gap-[var(--space-lg)]">
      {/* Header */}
      <div className="flex items-center justify-between gap-[var(--space-md)]">
        <h1 className="text-heading-h2 text-text-primary">Partidas</h1>
        <Button
          variant="Primary"
          size="Small"
          type="button"
          onClick={() => router.push("/salas/criar")}
        >
          Criar sala
        </Button>
      </div>

      {rooms.length === 0 ? (
        <EmptyState
          title="Nenhuma partida ainda"
          description="Você ainda não participa de nenhuma sala."
          action={{ label: "Criar sala", onClick: () => router.push("/salas/criar") }}
        />
      ) : (
        /* Room list */
        <div className="flex flex-col gap-[var(--space-lg)]">
          {rooms.map((r, index) => {
            const quando = format(new Date(r.startsAt), "d 'de' MMMM, HH:mm", { locale: ptBR });
            const total = totalSlots(r);
            const confirmed = totalConfirmed(r);
            const progressValue = total > 0 ? Math.round((confirmed / total) * 100) : 0;
            const vagas = `${confirmed}/${total} vagas`;

            const badgeStatus = statusToBadge(r);
            return (
              <Link
                key={r.id}
                href={`/salas/${r.id}`}
                className="block animate-list-item"
                style={{ animationDelay: `${Math.min(index, 5) * 40}ms` }}
                onMouseEnter={() => preload(keys.room(r.id), (path) => apiFetch(path))}
                onFocus={() => preload(keys.room(r.id), (path) => apiFetch(path))}
              >
                <MatchCard
                  titulo={r.title}
                  quando={quando}
                  local={r.location}
                  vagas={vagas}
                  {...(badgeStatus !== undefined && { status: badgeStatus })}
                  progressValue={progressValue}
                  inProgress={isRoomInProgress(r.status)}
                />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
