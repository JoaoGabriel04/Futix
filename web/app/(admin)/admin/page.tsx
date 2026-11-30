"use client";

import Link from "next/link";
import useSWR from "swr";
import { Pill, PageHeader, ROOM_STATUS_LABEL, statusTone } from "../../../components/admin/adminUi";
import type { Overview } from "../../../hooks/useAdmin";
import { apiFetch } from "../../../lib/api";

function Stat({ label, value, hint, href }: { label: string; value: number | string; hint?: string; href?: string }) {
  const body = (
    <div className="flex flex-col gap-[var(--space-xs)] rounded-[var(--radius-lg)] border border-border-default bg-bg-surface p-[var(--space-lg)] transition-colors hover:border-border-strong">
      <span className="text-caption-regular text-text-secondary">{label}</span>
      <span className="text-display text-text-primary tabular-nums">{value}</span>
      {hint && <span className="text-caption-regular text-text-muted">{hint}</span>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

const ORDER = ["OPEN", "LOCKED", "DRAWN", "LIVE", "FINISHED", "CANCELED"];

export default function AdminOverviewPage() {
  const { data, error, isLoading } = useSWR<Overview>("/admin/overview", (p: string) => apiFetch<Overview>(p), { refreshInterval: 30_000 });

  return (
    <>
      <PageHeader title="Visão geral" subtitle="Os números do Futix agora." />
      {error && <p role="alert" className="text-body-regular text-status-danger">Não foi possível carregar os números.</p>}
      {isLoading && !data && <p className="text-body-regular text-text-muted">Carregando...</p>}
      {data && (
        <>
          <div className="grid grid-cols-4 gap-[var(--space-lg)]">
            <Stat label="Jogadores" value={data.users.total} hint={`+${data.users.last7d} em 7 dias · +${data.users.last30d} em 30 dias`} href="/admin/jogadores" />
            <Stat label="Salas" value={data.rooms.total} href="/admin/salas" />
            <Stat label="Partidas" value={data.matches.total} hint={`${data.matches.goals} gols marcados`} href="/admin/partidas" />
            <Stat label="Comunidades" value={data.communities.total} hint={`${data.communities.verified} verificadas · ${data.communities.private} privadas`} href="/admin/comunidades" />
          </div>

          <section className="flex flex-col gap-[var(--space-md)]">
            <h2 className="text-overline text-text-muted">SALAS POR SITUAÇÃO</h2>
            <div className="flex flex-wrap gap-[var(--space-md)]">
              {ORDER.map((s) => (
                <Link
                  key={s}
                  href={`/admin/salas?status=${s}`}
                  className="flex min-w-[140px] flex-col gap-[var(--space-xs)] rounded-[var(--radius-md)] border border-border-default bg-bg-surface px-[var(--space-lg)] py-[var(--space-md)] transition-colors hover:border-border-strong"
                >
                  <Pill tone={statusTone(s)}>{ROOM_STATUS_LABEL[s]}</Pill>
                  <span className="text-heading-h2 tabular-nums text-text-primary">{data.rooms.byStatus[s] ?? 0}</span>
                </Link>
              ))}
            </div>
          </section>
        </>
      )}
    </>
  );
}
