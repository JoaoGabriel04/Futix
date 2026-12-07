"use client";

import { Suspense, useState } from "react";
import useSWR from "swr";
import { useSearchParams } from "next/navigation";
import { DataTable, type Column } from "../../../../components/admin/DataTable";
import { RemoveRestoreButton } from "../../../../components/admin/RemoveRestoreButton";
import { SidePanel } from "../../../../components/admin/SidePanel";
import { END_REASON_LABEL, Field, MATCH_STATUS_LABEL, PageHeader, Pill, ROLE_LABEL, ROOM_STATUS_LABEL, SearchInput, Section, SelectFilter, fmtDateTime, statusTone } from "../../../../components/admin/adminUi";
import { useAdminList, type AdminRoomDetail, type AdminRoomRow } from "../../../../hooks/useAdmin";
import { useDebounced } from "../../../../hooks/useDebounced";
import { apiFetch } from "../../../../lib/api";

const STATUS_OPTIONS: [string, string][] = [["", "Todas"], ...Object.entries(ROOM_STATUS_LABEL)];
const MEMBER_STATUS: Record<string, string> = { CONFIRMED: "Confirmado", PENDING: "Pendente", WAITLIST: "Espera", REJECTED: "Recusado", LEFT: "Saiu", NO_SHOW: "Faltou", REMOVED: "Removido" };

function RoomPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { data, error, mutate } = useSWR<AdminRoomDetail>(`/admin/rooms/${id}`, (p: string) => apiFetch<AdminRoomDetail>(p));
  const changed = () => { void mutate(); onChanged(); };
  return (
    <SidePanel
      open
      onClose={onClose}
      title={data?.title ?? "Sala"}
      footer={data ? <RemoveRestoreButton kind="rooms" id={data.id} name={data.title} removed={data.removed} onDone={changed} /> : undefined}
    >
      {error && <p role="alert" className="text-body-regular text-status-danger">Não foi possível carregar.</p>}
      {!data && !error && <p className="text-body-regular text-text-muted">Carregando...</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-[var(--space-lg)]">
            <Field label="Situação"><Pill tone={data.removed ? "bad" : statusTone(data.status)}>{data.removed ? "Excluída" : ROOM_STATUS_LABEL[data.status] ?? data.status}</Pill></Field>
            <Field label="Quando">{fmtDateTime(data.startsAt)}</Field>
            <Field label="Local">{data.location}</Field>
            <Field label="Organizador">{data.owner.name}</Field>
            <Field label="Vagas">{data.lineSlots} linha + {data.goalkeeperSlots} goleiros · times de {data.teamSize}</Field>
            <Field label="Entrada">{data.community ? (data.communityEntry === "MEMBERS_ONLY" ? "Só membros" : "Com aprovação") : data.requireApproval ? "Com aprovação" : "Direta"}</Field>
            {data.community && <Field label="Comunidade">{data.community.name}</Field>}
          </div>
          <Section title={`JOGADORES (${data.members.length})`}>
            {data.members.map((m) => (
              <div key={`${m.userId}-${m.status}`} className="flex items-center justify-between gap-[var(--space-md)] text-body-regular">
                <span className="min-w-0 truncate text-text-primary">{m.name}</span>
                <span className="flex shrink-0 gap-[var(--space-xs)]">
                  <Pill>{ROLE_LABEL[m.role] ?? m.role}</Pill>
                  <Pill>{m.playRole === "GOALKEEPER" ? "Goleiro" : "Linha"}</Pill>
                  <Pill tone={m.status === "CONFIRMED" ? "good" : "neutral"}>{MEMBER_STATUS[m.status] ?? m.status}</Pill>
                </span>
              </div>
            ))}
          </Section>
          <Section title={`PARTIDAS (${data.matches.length})`}>
            {data.matches.length === 0 ? <p className="text-body-regular text-text-secondary">Nenhuma partida.</p> : data.matches.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-[var(--space-md)] text-body-regular">
                <span className="text-text-primary">Partida {m.number}</span>
                <span className="flex items-center gap-[var(--space-sm)]">
                  <span className="tabular-nums text-text-primary">{m.scoreA} × {m.scoreB}</span>
                  <Pill tone={statusTone(m.status)}>{MATCH_STATUS_LABEL[m.status] ?? m.status}</Pill>
                  {m.endReason && <Pill>{END_REASON_LABEL[m.endReason] ?? m.endReason}</Pill>}
                  {m.removed && <Pill tone="bad">Excluída</Pill>}
                  {(m.status === "FINISHED" || m.removed) && <RemoveRestoreButton kind="matches" id={m.id} name={`Partida ${m.number} · ${data.title}`} removed={m.removed} onDone={changed} />}
                </span>
              </div>
            ))}
          </Section>
        </>
      )}
    </SidePanel>
  );
}

function Rooms() {
  const params = useSearchParams();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const term = useDebounced(q.trim());
  const { data, isLoading, error, mutate } = useAdminList<AdminRoomRow>("/admin/rooms", { q: term, status, page, pageSize: 25 });

  const columns: Column<AdminRoomRow>[] = [
    { key: "title", header: "Sala", render: (r) => <span className="flex flex-col"><span className="text-body-strong text-text-primary">{r.title}</span><span className="text-caption-regular text-text-secondary">{r.location}</span></span> },
    { key: "when", header: "Quando", render: (r) => fmtDateTime(r.startsAt) },
    { key: "status", header: "Situação", render: (r) => (r.removed ? <Pill tone="bad">Excluída</Pill> : r.communityRemoved ? <Pill tone="bad">Comunidade excluída</Pill> : <Pill tone={statusTone(r.status)}>{ROOM_STATUS_LABEL[r.status] ?? r.status}</Pill>) },
    { key: "owner", header: "Organizador", render: (r) => r.ownerName },
    { key: "comm", header: "Comunidade", render: (r) => r.communityName ?? <span className="text-text-muted">avulsa</span> },
    { key: "conf", header: "Confirmados", className: "text-right tabular-nums", render: (r) => `${r.confirmed}/${r.slots}` },
    { key: "matches", header: "Partidas", className: "text-right tabular-nums", render: (r) => r.matches },
  ];

  return (
    <>
      <PageHeader title="Salas" subtitle="Todas as salas, avulsas e de comunidades.">
        <SelectFilter label="Situação" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUS_OPTIONS} />
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Buscar por título ou local" />
      </PageHeader>
      {error && <p role="alert" className="text-body-regular text-status-danger">Não foi possível carregar a lista.</p>}
      <DataTable columns={columns} rows={data?.items} rowKey={(r) => r.id} loading={isLoading} empty="Nenhuma sala encontrada." onRowClick={(r) => setOpen(r.id)} page={data?.page ?? page} pageSize={25} total={data?.total ?? 0} onPage={setPage} />
      {open && <RoomPanel id={open} onClose={() => setOpen(null)} onChanged={() => void mutate()} />}
    </>
  );
}

export default function AdminRoomsPage() {
  // useSearchParams needs a Suspense boundary
  return <Suspense fallback={null}><Rooms /></Suspense>;
}
