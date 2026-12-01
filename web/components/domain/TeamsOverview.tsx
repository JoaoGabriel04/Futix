import { MarqueeText } from "../ui/MarqueeText";

export type OverviewPlayer = { id: string; name: string; role: "LINE" | "GOALKEEPER" };
export type OverviewTeam = { id: string; name: string; queuePosition: number | null; players: OverviewPlayer[] };

interface TeamsOverviewProps {
  teams: OverviewTeam[];
  teamSize: number;
  /** "TIMES SORTEADOS" before the first match, "TIMES ATUAIS" while the room is running */
  title: string;
}

function TeamCard({ team, teamSize, badge }: { team: OverviewTeam; teamSize: number; badge: string }) {
  const incomplete = team.players.length < teamSize;
  return (
    <div className="flex min-w-0 flex-col gap-[var(--space-md)] rounded-[var(--radius-md)] border border-border-default bg-bg-surface p-[var(--space-lg)]">
      <div className="flex items-center justify-between gap-[var(--space-sm)]">
        <span className="text-body-strong text-text-primary">{team.name}</span>
        <span className="flex shrink-0 items-center gap-[var(--space-xs)]">
          {incomplete && (
            <span className="rounded-full bg-status-warning-subtle px-[var(--space-sm)] py-[2px] text-caption-strong text-status-warning">
              incompleto · {team.players.length}/{teamSize}
            </span>
          )}
          <span className="rounded-full bg-bg-raised px-[var(--space-sm)] py-[2px] text-caption-strong text-text-secondary">{badge}</span>
        </span>
      </div>
      <ul className="flex flex-col gap-[var(--space-xs)]">
        {team.players.map((p) => (
          <li key={p.id} className="flex min-w-0 items-center gap-[var(--space-sm)] text-body-regular text-text-secondary">
            <span className="w-[48px] shrink-0 text-caption-regular text-text-muted">{p.role === "GOALKEEPER" ? "Goleiro" : "Linha"}</span>
            <MarqueeText>{p.name}</MarqueeText>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Every team of the room with its players: the ones on the court first, then the queue in order. */
export function TeamsOverview({ teams, teamSize, title }: TeamsOverviewProps) {
  const court = teams.filter((t) => t.queuePosition === null);
  const queue = teams.filter((t) => t.queuePosition !== null).sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));
  const last = queue.length - 1;
  return (
    <section className="flex flex-col gap-[var(--space-lg)]">
      <span className="text-overline text-text-muted">{title}</span>
      {court.length > 0 && (
        <div className="flex flex-col gap-[var(--space-sm)]">
          <span className="text-caption-strong text-text-secondary">Em quadra</span>
          <div className="grid grid-cols-1 gap-[var(--space-lg)] sm:grid-cols-2">
            {court.map((t) => <TeamCard key={t.id} team={t} teamSize={teamSize} badge="em quadra" />)}
          </div>
        </div>
      )}
      {queue.length > 0 && (
        <div className="flex flex-col gap-[var(--space-sm)]">
          <span className="text-caption-strong text-text-secondary">Fila</span>
          <div className="grid grid-cols-1 gap-[var(--space-lg)] sm:grid-cols-2">
            {queue.map((t, i) => (
              <TeamCard key={t.id} team={t} teamSize={teamSize} badge={i === last && queue.length > 1 ? `${t.queuePosition}ª · última barreira` : `${t.queuePosition}ª da fila`} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
