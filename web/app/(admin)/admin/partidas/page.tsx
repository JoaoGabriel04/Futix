"use client";

import { useState } from "react";
import { DataTable, type Column } from "../../../../components/admin/DataTable";
import { RemoveRestoreButton } from "../../../../components/admin/RemoveRestoreButton";
import { END_REASON_LABEL, MATCH_STATUS_LABEL, PageHeader, Pill, SelectFilter, fmtDateTime, statusTone } from "../../../../components/admin/adminUi";
import { useAdminList, type AdminMatchRow } from "../../../../hooks/useAdmin";

const STATUS_OPTIONS: [string, string][] = [["", "Todas"], ...Object.entries(MATCH_STATUS_LABEL)];

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function AdminMatchesPage() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const { data, isLoading, error, mutate } = useAdminList<AdminMatchRow>("/admin/matches", { status, page, pageSize: 25 });

  const columns: Column<AdminMatchRow>[] = [
    { key: "room", header: "Sala", render: (m) => <span className="flex flex-col"><span className="text-body-strong text-text-primary">{m.roomTitle}</span><span className="text-caption-regular text-text-secondary">{m.communityName ?? "avulsa"}</span></span> },
    { key: "num", header: "Partida", className: "tabular-nums", render: (m) => `#${m.number}` },
    { key: "score", header: "Placar", className: "tabular-nums", render: (m) => <span className="text-body-strong">{m.scoreA} × {m.scoreB}</span> },
    { key: "status", header: "Situação", render: (m) => (
      m.removed ? <Pill tone="bad">Excluída</Pill>
        : m.roomRemoved ? <Pill tone="bad">Sala excluída</Pill>
        : m.communityRemoved ? <Pill tone="bad">Comunidade excluída</Pill>
          : <Pill tone={statusTone(m.status)}>{MATCH_STATUS_LABEL[m.status] ?? m.status}</Pill>
    ) },
    { key: "reason", header: "Terminou por", render: (m) => (m.endReason ? END_REASON_LABEL[m.endReason] ?? m.endReason : "—") },
    { key: "time", header: "Duração", className: "tabular-nums", render: (m) => mmss(m.elapsedSeconds) },
    { key: "start", header: "Início", render: (m) => fmtDateTime(m.startedAt) },
    { key: "actions", header: "Ações", className: "text-right", render: (m) => (
      // A match still being played cannot be removed
      (m.status === "FINISHED" || m.removed)
        ? <RemoveRestoreButton kind="matches" id={m.id} name={`Partida ${m.number} · ${m.roomTitle}`} removed={m.removed} onDone={() => void mutate()} />
        : null
    ) },
  ];

  return (
    <>
      <PageHeader title="Partidas" subtitle="Todas as partidas já jogadas ou em andamento, das mais recentes para as mais antigas.">
        <SelectFilter label="Situação" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUS_OPTIONS} />
      </PageHeader>
      {error && <p role="alert" className="text-body-regular text-status-danger">Não foi possível carregar a lista.</p>}
      <DataTable columns={columns} rows={data?.items} rowKey={(m) => m.id} loading={isLoading} empty="Nenhuma partida encontrada." page={data?.page ?? page} pageSize={25} total={data?.total ?? 0} onPage={setPage} />
    </>
  );
}
