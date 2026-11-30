"use client";

import { useState } from "react";
import useSWR from "swr";
import { Avatar } from "../ui/Avatar";
import { apiFetch } from "../../lib/api";
import { keys } from "../../lib/keys";

type PlayerStat = {
  userId: string;
  name: string;
  nickname: string | null;
  avatarUrl: string | null;
  matches: number;
  wins: number;
  goals: number;
  assists: number;
  rooms: number;
  noShows: number;
};

type Stats = {
  totals: { matches: number; goals: number; playSeconds: number; players: number; rooms: number };
  players: PlayerStat[];
  recentRooms: { id: string; title: string; startsAt: string; matches: number; goals: number }[];
};

const TABS = [
  { key: "goals", label: "Gols", unit: "gols" },
  { key: "assists", label: "Assistências", unit: "assist." },
  { key: "matches", label: "Jogos", unit: "jogos" },
  { key: "wins", label: "Vitórias", unit: "vitórias" },
  { key: "noShows", label: "Faltas", unit: "faltas" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const TOP = 10;

function hours(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h > 0 ? `${h}h${String(m).padStart(2, "0")}` : `${m} min`;
}

/** Statistics of a community: totals, rankings per category and the latest finished rooms. */
export function CommunityStats({ slug }: { slug: string }) {
  const { data, error, isLoading } = useSWR<Stats>(keys.communityStats(slug), (p: string) => apiFetch<Stats>(p));
  const [tab, setTab] = useState<TabKey>("goals");

  if (isLoading) return <p className="text-caption-regular text-text-muted">Carregando estatísticas...</p>;
  if (error || !data) {
    return <p className="text-caption-regular text-text-secondary">Não foi possível carregar as estatísticas agora.</p>;
  }
  if (data.totals.matches === 0) {
    return (
      <p className="text-caption-regular text-text-secondary">
        Ainda não há partidas finalizadas. Quando uma sala da comunidade terminar, os números aparecem aqui.
      </p>
    );
  }

  const current = TABS.find((t) => t.key === tab)!;
  const ranking = data.players
    .filter((p) => p[tab] > 0)
    .sort((a, b) => b[tab] - a[tab] || b.matches - a.matches || a.name.localeCompare(b.name))
    .slice(0, TOP);

  const tiles = [
    { label: "Partidas", value: data.totals.matches },
    { label: "Gols", value: data.totals.goals },
    { label: "Jogadores", value: data.totals.players },
    { label: "Tempo de jogo", value: hours(data.totals.playSeconds) },
  ];

  return (
    <div className="flex flex-col gap-[var(--space-lg)]">
      <div className="grid grid-cols-2 gap-[var(--space-sm)] sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="flex flex-col rounded-[var(--radius-md)] border border-border-default bg-bg-surface p-[var(--space-md)]">
            <span className="text-heading-h2 tabular-nums text-text-primary">{t.value}</span>
            <span className="text-caption-regular text-text-secondary">{t.label}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-[var(--space-sm)]">
        <div role="tablist" aria-label="Ranking" className="flex gap-[var(--space-xs)] overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={[
                "shrink-0 rounded-full border px-[var(--space-md)] py-[var(--space-xs)] text-caption-strong transition-colors",
                tab === t.key ? "border-accent-default bg-accent-default text-text-on-accent" : "border-border-default bg-bg-raised text-text-primary hover:border-border-strong",
              ].join(" ")}
            >
              {t.label}
            </button>
          ))}
        </div>

        {ranking.length === 0 ? (
          <p className="text-caption-regular text-text-secondary">Ninguém com {current.label.toLowerCase()} ainda.</p>
        ) : (
          <ol className="flex flex-col gap-[var(--space-xs)]">
            {ranking.map((p, i) => (
              <li key={p.userId} className="flex items-center gap-[var(--space-md)] rounded-[var(--radius-md)] bg-bg-surface px-[var(--space-md)] py-[var(--space-sm)]">
                <span className="w-6 text-center text-body-strong tabular-nums text-text-muted">{i + 1}</span>
                <Avatar iniciais={p.name.slice(0, 2).toUpperCase()} src={p.avatarUrl ?? undefined} alt={p.name} />
                <span className="min-w-0 flex-1 truncate text-body-strong text-text-primary">{p.nickname ?? p.name}</span>
                <span className="text-body-strong tabular-nums text-accent-default">
                  {p[tab]} <span className="text-caption-regular text-text-secondary">{current.unit}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>

      {data.recentRooms.length > 0 && (
        <div className="flex flex-col gap-[var(--space-xs)]">
          <span className="text-caption-strong text-text-secondary">Últimas salas finalizadas</span>
          {data.recentRooms.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-[var(--space-md)] text-caption-regular text-text-secondary">
              <span className="min-w-0 truncate">
                {r.title} · {new Date(r.startsAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })}
              </span>
              <span className="shrink-0 tabular-nums">{r.matches} partidas · {r.goals} gols</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
