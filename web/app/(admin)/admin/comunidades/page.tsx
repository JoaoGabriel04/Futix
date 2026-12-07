"use client";

import { Suspense, useState } from "react";
import useSWR from "swr";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { BadgeCheck } from "lucide-react";
import { Button } from "../../../../components/ui/Button";
import { AdminConfirm } from "../../../../components/admin/AdminConfirm";
import { DataTable, type Column } from "../../../../components/admin/DataTable";
import { RemoveRestoreButton } from "../../../../components/admin/RemoveRestoreButton";
import { SidePanel } from "../../../../components/admin/SidePanel";
import { Field, PageHeader, Pill, ROLE_LABEL, ROOM_STATUS_LABEL, SearchInput, Section, SelectFilter, fmtDate, fmtDateTime, statusTone } from "../../../../components/admin/adminUi";
import { useAdminList, type AdminCommunity, type AdminCommunityDetail } from "../../../../hooks/useAdmin";
import { useDebounced } from "../../../../hooks/useDebounced";
import { apiFetch } from "../../../../lib/api";

const VERIFIED_OPTIONS: [string, string][] = [["", "Todas"], ["true", "Verificadas"], ["false", "Não verificadas"]];
const VISIBILITY_OPTIONS: [string, string][] = [["", "Todas"], ["PUBLIC", "Públicas"], ["PRIVATE", "Privadas"]];

function Name({ c }: { c: { name: string; slug: string; verified: boolean } }) {
  return (
    <span className="flex flex-col">
      <span className="flex items-center gap-[var(--space-xs)] text-body-strong text-text-primary">
        {c.name}
        {c.verified && <BadgeCheck size={16} className="text-accent-default" aria-label="Verificada" />}
      </span>
      <span className="text-caption-regular text-text-secondary">/{c.slug}</span>
    </span>
  );
}

function CommunityPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { data, error, mutate } = useSWR<AdminCommunityDetail>(`/admin/communities/${id}`, (p: string) => apiFetch<AdminCommunityDetail>(p));
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (!data) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/communities/${id}/verify`, { method: data.verified ? "DELETE" : "PUT" });
      toast.success(data.verified ? "Selo removido." : "Comunidade verificada.");
      setAsking(false);
      await mutate();
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const president = data?.members.find((m) => m.role === "PRESIDENT")?.name;

  return (
    <>
      <SidePanel
        open
        onClose={onClose}
        title={data?.name ?? "Comunidade"}
        footer={data ? (
          <div className="flex flex-wrap justify-between gap-[var(--space-sm)]">
            <RemoveRestoreButton kind="communities" id={data.id} name={data.name} removed={data.removed} onDone={() => { void mutate(); onChanged(); }} />
            {!data.archived && !data.removed && (
              <Button variant={data.verified ? "Secondary" : "Primary"} size="Small" onClick={() => setAsking(true)}>
                {data.verified ? "Tirar selo de verificação" : "Verificar comunidade"}
              </Button>
            )}
          </div>
        ) : undefined}
      >
        {error && <p role="alert" className="text-body-regular text-status-danger">Não foi possível carregar.</p>}
        {!data && !error && <p className="text-body-regular text-text-muted">Carregando...</p>}
        {data && (
          <>
            <div className="grid grid-cols-2 gap-[var(--space-lg)]">
              <Field label="Endereço">/{data.slug}</Field>
              <Field label="Visibilidade">{data.visibility === "PUBLIC" ? "Pública" : "Privada"}</Field>
              <Field label="Selo">{data.verified ? <Pill tone="good">Verificada {data.verifiedAt ? `em ${fmtDate(data.verifiedAt)}` : ""}</Pill> : "Não verificada"}</Field>
              <Field label="Criada em">{fmtDate(data.createdAt)}</Field>
              <Field label="Presidente">{president ?? "—"}</Field>
              {(data.removed || data.archived) && <Field label="Situação"><Pill tone="bad">{data.removed ? "Excluída" : "Arquivada"}</Pill></Field>}
            </div>
            {data.description && <Field label="Descrição">{data.description}</Field>}
            <Section title={`MEMBROS (${data.members.length})`}>
              {data.members.map((m) => (
                <div key={m.userId} className="flex items-center justify-between gap-[var(--space-md)] text-body-regular">
                  <span className="min-w-0 truncate text-text-primary">{m.name}</span>
                  <Pill tone={m.status === "PENDING" ? "warn" : "neutral"}>{m.status === "PENDING" ? "Pedido pendente" : ROLE_LABEL[m.role] ?? m.role}</Pill>
                </div>
              ))}
            </Section>
            <Section title={`SALAS (${data.rooms.length})`}>
              {data.rooms.length === 0 ? <p className="text-body-regular text-text-secondary">Nenhuma sala.</p> : data.rooms.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-[var(--space-md)] text-body-regular">
                  <span className="min-w-0 truncate text-text-primary">{r.title} <span className="text-text-muted">· {fmtDateTime(r.startsAt)}</span></span>
                  {r.removed ? <Pill tone="bad">Excluída</Pill> : <Pill tone={statusTone(r.status)}>{ROOM_STATUS_LABEL[r.status] ?? r.status}</Pill>}
                </div>
              ))}
            </Section>
          </>
        )}
      </SidePanel>
      <AdminConfirm
        open={asking}
        onClose={() => setAsking(false)}
        title={data?.verified ? "Tirar o selo?" : "Verificar esta comunidade?"}
        description={data?.verified
          ? `"${data.name}" deixa de aparecer como comunidade verificada.`
          : `"${data?.name ?? ""}" passa a exibir o selo de verificação. Confirme que o Presidente (${president ?? "—"}) representa mesmo o grupo.`}
        confirmLabel={data?.verified ? "Tirar selo" : "Verificar"}
        tone={data?.verified ? "danger" : "primary"}
        loading={busy}
        onConfirm={() => void toggle()}
      />
    </>
  );
}

function Communities() {
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [verified, setVerified] = useState("");
  const [visibility, setVisibility] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const term = useDebounced(q.trim());
  const { data, isLoading, error, mutate } = useAdminList<AdminCommunity>("/admin/communities", { q: term, verified, visibility, page, pageSize: 25 });

  const columns: Column<AdminCommunity>[] = [
    { key: "name", header: "Comunidade", render: (c) => <Name c={c} /> },
    { key: "vis", header: "Visibilidade", render: (c) => <Pill>{c.visibility === "PUBLIC" ? "Pública" : "Privada"}</Pill> },
    { key: "pres", header: "Presidente", render: (c) => c.presidentName ?? "—" },
    { key: "mem", header: "Membros", className: "text-right tabular-nums", render: (c) => c.memberCount },
    { key: "rooms", header: "Salas", className: "text-right tabular-nums", render: (c) => c.roomCount },
    { key: "status", header: "Situação", render: (c) => (c.removed ? <Pill tone="bad">Excluída</Pill> : c.archived ? <Pill tone="bad">Arquivada</Pill> : c.verified ? <Pill tone="good">Verificada</Pill> : <span className="text-text-muted">—</span>) },
    { key: "since", header: "Criada em", render: (c) => fmtDate(c.createdAt) },
  ];

  return (
    <>
      <PageHeader title="Comunidades" subtitle="Clique em uma comunidade para ver os detalhes, verificá-la ou excluí-la.">
        <SelectFilter label="Selo" value={verified} onChange={(v) => { setVerified(v); setPage(1); }} options={VERIFIED_OPTIONS} />
        <SelectFilter label="Tipo" value={visibility} onChange={(v) => { setVisibility(v); setPage(1); }} options={VISIBILITY_OPTIONS} />
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Buscar por nome ou endereço" />
      </PageHeader>
      {error && <p role="alert" className="text-body-regular text-status-danger">Não foi possível carregar a lista.</p>}
      <DataTable columns={columns} rows={data?.items} rowKey={(c) => c.id} loading={isLoading} empty="Nenhuma comunidade encontrada." onRowClick={(c) => setOpen(c.id)} page={data?.page ?? page} pageSize={25} total={data?.total ?? 0} onPage={setPage} />
      {open && <CommunityPanel id={open} onClose={() => setOpen(null)} onChanged={() => void mutate()} />}
    </>
  );
}

export default function AdminCommunitiesPage() {
  return <Suspense fallback={null}><Communities /></Suspense>;
}
