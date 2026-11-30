"use client";

import { useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { toast } from "sonner";
import { BadgeCheck, Globe, Lock } from "lucide-react";
import { Button } from "../../../components/ui/Button";
import { ConfirmSheet } from "../../../components/ui/ConfirmSheet";
import { Input } from "../../../components/ui/Input";
import { useAdmin, type AdminCommunity, type AuditEntry } from "../../../hooks/useAdmin";
import { apiFetch } from "../../../lib/api";

export default function AdminPage() {
  const { isAdmin, isLoading } = useAdmin();
  const [q, setQ] = useState("");
  const [target, setTarget] = useState<AdminCommunity | null>(null);
  const [busy, setBusy] = useState(false);

  const list = useSWR<AdminCommunity[]>(isAdmin ? `/admin/communities?q=${encodeURIComponent(q.trim())}` : null, (p: string) => apiFetch<AdminCommunity[]>(p), {
    keepPreviousData: true,
  });
  const audit = useSWR<AuditEntry[]>(isAdmin ? "/admin/audit" : null, (p: string) => apiFetch<AuditEntry[]>(p));

  if (isLoading) return null;
  // Same message the app shows for any unknown page: the admin area is not advertised
  if (!isAdmin) {
    return <p role="status" className="p-[var(--space-lg)] text-body-regular text-text-secondary">Página não encontrada.</p>;
  }

  async function toggle() {
    if (!target) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/communities/${target.id}/verify`, { method: target.verified ? "DELETE" : "PUT" });
      toast.success(target.verified ? "Selo removido." : "Comunidade verificada.");
      setTarget(null);
      await Promise.all([list.mutate(), audit.mutate()]);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="animate-page-enter mx-auto flex w-full max-w-3xl flex-col gap-[var(--space-lg)] p-[var(--space-lg)] pb-[88px] lg:p-[var(--space-3xl)]">
      <h1 className="text-heading-h2 text-text-primary">Painel do admin</h1>

      <section className="flex flex-col gap-[var(--space-sm)]">
        <h2 className="text-overline text-text-muted">COMUNIDADES</h2>
        <Input label="Buscar" placeholder="Nome ou endereço da comunidade" maxLength={80} value={q} onChange={(e) => setQ(e.target.value)} />
        {(list.data ?? []).length === 0 ? (
          <p className="text-caption-regular text-text-secondary">{list.isLoading ? "Carregando..." : "Nenhuma comunidade encontrada."}</p>
        ) : (
          (list.data ?? []).map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-[var(--space-md)] rounded-[var(--radius-md)] border border-border-default bg-bg-surface p-[var(--space-md)]">
              <span className="flex min-w-0 flex-1 flex-col">
                <Link href={`/comunidades/${c.slug}`} className="flex items-center gap-[var(--space-xs)] text-body-strong text-text-primary hover:underline">
                  <span className="truncate">{c.name}</span>
                  {c.verified && <BadgeCheck size={16} className="shrink-0 text-accent-default" aria-label="Verificada" />}
                </Link>
                <span className="flex flex-wrap items-center gap-x-[var(--space-sm)] text-caption-regular text-text-secondary">
                  {c.visibility === "PUBLIC" ? <Globe size={12} aria-hidden /> : <Lock size={12} aria-hidden />}
                  <span>/{c.slug}</span>
                  <span>{c.memberCount} membros</span>
                  <span>Presidente: {c.presidentName ?? "—"}</span>
                  {c.archived && <span className="text-status-danger">arquivada</span>}
                </span>
              </span>
              <Button variant={c.verified ? "Secondary" : "Primary"} size="Small" onClick={() => setTarget(c)}>
                {c.verified ? "Tirar selo" : "Verificar"}
              </Button>
            </div>
          ))
        )}
      </section>

      <section className="flex flex-col gap-[var(--space-sm)]">
        <h2 className="text-overline text-text-muted">HISTÓRICO DE AÇÕES</h2>
        {(audit.data ?? []).length === 0 ? (
          <p className="text-caption-regular text-text-secondary">Nenhuma ação registrada ainda.</p>
        ) : (
          (audit.data ?? []).map((a) => (
            <p key={a.id} className="text-caption-regular text-text-secondary">
              <span className="text-text-muted">{new Date(a.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>{" "}
              {a.adminName} {a.action === "VERIFY_COMMUNITY" ? "verificou" : "tirou o selo de"}{" "}
              <span className="text-text-primary">{a.communityName ?? "comunidade removida"}</span>
            </p>
          ))
        )}
      </section>

      <ConfirmSheet
        open={target !== null}
        onClose={() => setTarget(null)}
        title={target?.verified ? "Tirar o selo?" : "Verificar esta comunidade?"}
        description={
          target?.verified
            ? `"${target.name}" deixa de aparecer como comunidade verificada.`
            : `"${target?.name ?? ""}" passa a exibir o selo de verificação. Confirme que o Presidente (${target?.presidentName ?? "—"}) é mesmo quem representa o grupo.`
        }
        confirmLabel={target?.verified ? "Tirar selo" : "Verificar"}
        loading={busy}
        onConfirm={() => void toggle()}
      />
    </div>
  );
}
