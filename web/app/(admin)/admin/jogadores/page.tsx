"use client";

import { useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { Avatar } from "../../../../components/ui/Avatar";
import { DataTable, type Column } from "../../../../components/admin/DataTable";
import { SidePanel } from "../../../../components/admin/SidePanel";
import { Field, PageHeader, Pill, ROLE_LABEL, ROOM_STATUS_LABEL, SearchInput, Section, fmtDate, statusTone } from "../../../../components/admin/adminUi";
import { useAdminList, type AdminUserDetail, type AdminUserRow } from "../../../../hooks/useAdmin";
import { useDebounced } from "../../../../hooks/useDebounced";
import { apiFetch } from "../../../../lib/api";

const initials = (name: string) => name.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");

function UserCell({ u }: { u: AdminUserRow }) {
  return (
    <span className="flex items-center gap-[var(--space-md)]">
      <Avatar iniciais={initials(u.name)} src={u.avatarUrl ?? undefined} alt={u.name} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-body-strong text-text-primary">{u.name}</span>
        {u.nickname && <span className="truncate text-caption-regular text-text-secondary">“{u.nickname}”</span>}
      </span>
    </span>
  );
}

function UserPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error } = useSWR<AdminUserDetail>(`/admin/users/${id}`, (p: string) => apiFetch<AdminUserDetail>(p));
  return (
    <SidePanel open onClose={onClose} title={data?.name ?? "Jogador"}>
      {error && <p role="alert" className="text-body-regular text-status-danger">Não foi possível carregar.</p>}
      {!data && !error && <p className="text-body-regular text-text-muted">Carregando...</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-[var(--space-lg)]">
            <Field label="E-mail">{data.email ?? "—"}</Field>
            <Field label="Celular">{data.phone ?? "—"}</Field>
            <Field label="Posição preferida">{data.preferredPosition ?? "—"}</Field>
            <Field label="Cadastro">{fmtDate(data.createdAt)}</Field>
            <Field label="Entra com">{data.providers.length ? data.providers.join(", ") : "—"}</Field>
            <Field label="Apelido">{data.nickname ?? "—"}</Field>
          </div>
          <Section title={`SALAS (${data.rooms.length})`}>
            {data.rooms.length === 0 ? <p className="text-body-regular text-text-secondary">Nenhuma sala.</p> : data.rooms.map((r) => (
              <div key={r.roomId} className="flex items-center justify-between gap-[var(--space-md)] text-body-regular">
                <span className="min-w-0 truncate text-text-primary">{r.title}</span>
                <span className="flex shrink-0 items-center gap-[var(--space-sm)]">
                  <Pill>{ROLE_LABEL[r.myRole] ?? r.myRole}</Pill>
                  <Pill tone={statusTone(r.roomStatus)}>{ROOM_STATUS_LABEL[r.roomStatus] ?? r.roomStatus}</Pill>
                </span>
              </div>
            ))}
          </Section>
          <Section title={`COMUNIDADES (${data.communities.length})`}>
            {data.communities.length === 0 ? <p className="text-body-regular text-text-secondary">Nenhuma comunidade.</p> : data.communities.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-[var(--space-md)] text-body-regular">
                <Link href={`/admin/comunidades?q=${encodeURIComponent(c.slug)}`} className="min-w-0 truncate text-text-primary hover:underline">{c.name}</Link>
                <Pill>{c.status === "ACTIVE" ? ROLE_LABEL[c.role] ?? c.role : "Pendente"}</Pill>
              </div>
            ))}
          </Section>
        </>
      )}
    </SidePanel>
  );
}

export default function AdminUsersPage() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const term = useDebounced(q.trim());
  const { data, isLoading, error } = useAdminList<AdminUserRow>("/admin/users", { q: term, page, pageSize: 25 });

  const columns: Column<AdminUserRow>[] = [
    { key: "user", header: "Jogador", render: (u) => <UserCell u={u} /> },
    { key: "email", header: "E-mail", render: (u) => u.email ?? "—" },
    { key: "phone", header: "Celular", render: (u) => u.phone ?? "—" },
    { key: "login", header: "Entra com", render: (u) => <span className="flex flex-wrap gap-[var(--space-xs)]">{u.providers.map((p) => <Pill key={p}>{p}</Pill>)}{u.isAdmin && <Pill tone="warn">admin</Pill>}</span> },
    { key: "rooms", header: "Salas", className: "text-right tabular-nums", render: (u) => u.rooms },
    { key: "comm", header: "Comunidades", className: "text-right tabular-nums", render: (u) => u.communities },
    { key: "since", header: "Cadastro", render: (u) => fmtDate(u.createdAt) },
  ];

  return (
    <>
      <PageHeader title="Jogadores" subtitle="Todas as contas do Futix. O celular aparece mascarado.">
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Buscar por nome, apelido ou e-mail" />
      </PageHeader>
      {error && <p role="alert" className="text-body-regular text-status-danger">Não foi possível carregar a lista.</p>}
      <DataTable
        columns={columns}
        rows={data?.items}
        rowKey={(u) => u.id}
        loading={isLoading}
        empty="Nenhum jogador encontrado."
        onRowClick={(u) => setOpen(u.id)}
        page={data?.page ?? page}
        pageSize={25}
        total={data?.total ?? 0}
        onPage={setPage}
      />
      {open && <UserPanel id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
