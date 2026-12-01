"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, BadgeCheck, Globe, Lock, Plus, Settings, Share2, Users } from "lucide-react";
import { CommunityStats } from "../../../../components/domain/CommunityStats";
import { Avatar } from "../../../../components/ui/Avatar";
import { Button } from "../../../../components/ui/Button";
import { ConfirmSheet } from "../../../../components/ui/ConfirmSheet";
import { ErrorState } from "../../../../components/ui/ErrorState";
import { isStaffRole, roleLabel, useCommunity } from "../../../../hooks/useCommunities";
import { apiFetch } from "../../../../lib/api";
import { copyToClipboard } from "../../../../lib/share";
import { keys } from "../../../../lib/keys";
import { mutate as globalMutate } from "swr";

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function ComunidadeClient({ slug }: { slug: string }) {
  const router = useRouter();
  const { community, isLoading, error, mutate } = useCommunity(slug, true);
  const [busy, setBusy] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  if (isLoading) return <p className="p-[var(--space-lg)] text-body-regular text-text-muted">Carregando...</p>;
  if (error || !community) {
    return <ErrorState message="Comunidade não encontrada." onRetry={() => mutate()} />;
  }

  const me = community.myMembership;
  const active = me?.status === "ACTIVE";
  const pending = me?.status === "PENDING";
  const staff = isStaffRole(me?.role, me?.status);
  const isPresident = active && me?.role === "PRESIDENT";
  const removed = me?.status === "REMOVED";

  async function join() {
    setBusy(true);
    try {
      const r = await apiFetch<{ status: "ACTIVE" | "PENDING" }>(`/communities/${slug}/join`, { method: "POST" });
      toast.success(r.status === "ACTIVE" ? "Você entrou na comunidade." : "Pedido enviado. Aguarde a aprovação.");
      await mutate();
      void globalMutate(keys.communities);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    setBusy(true);
    try {
      await apiFetch(`/communities/${slug}/leave`, { method: "POST" });
      setConfirmLeave(false);
      toast.success(pending ? "Pedido cancelado." : "Você saiu da comunidade.");
      await mutate();
      void globalMutate(keys.communities);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    const url = `${window.location.origin}/comunidades/${slug}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: community!.name, url });
        return;
      } catch {
        // cancelled: fall through to copy
      }
    }
    const copied = await copyToClipboard(url);
    if (copied) toast.success("Link da comunidade copiado.");
    else toast.error("Não foi possível copiar o link.");
  }

  return (
    <div className="animate-page-enter mx-auto flex w-full max-w-2xl flex-col gap-[var(--space-lg)] p-[var(--space-lg)] lg:p-[var(--space-3xl)]">
      <div className="flex items-center justify-between">
        <Link href="/comunidades" className="inline-flex items-center gap-[var(--space-sm)] text-text-secondary transition-colors hover:text-text-primary">
          <ArrowLeft size={18} aria-hidden /> Comunidades
        </Link>
        <button type="button" onClick={() => void share()} aria-label="Compartilhar comunidade" className="flex size-10 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-bg-raised hover:text-text-primary">
          <Share2 size={18} />
        </button>
      </div>

      <header className="flex flex-col gap-[var(--space-sm)]">
        <h1 className="flex items-center gap-[var(--space-sm)] text-heading-h1 text-text-primary">
          <span className="min-w-0 break-words">{community.name}</span>
          {community.verified && <BadgeCheck size={24} className="shrink-0 text-accent-default" aria-label="Comunidade verificada" />}
        </h1>
        <p className="flex flex-wrap items-center gap-x-[var(--space-md)] gap-y-[var(--space-xs)] text-caption-regular text-text-secondary">
          <span className="inline-flex items-center gap-[var(--space-xs)]">
            {community.visibility === "PUBLIC" ? <Globe size={14} aria-hidden /> : <Lock size={14} aria-hidden />}
            {community.visibility === "PUBLIC" ? "Pública" : "Privada"}
          </span>
          <span className="inline-flex items-center gap-[var(--space-xs)]"><Users size={14} aria-hidden />{community.memberCount} {community.memberCount === 1 ? "membro" : "membros"}</span>
          {me && <span className="text-accent-default">{pending ? "Pedido enviado" : roleLabel[me.role]}</span>}
        </p>
        {community.description && <p className="text-body-regular text-text-secondary">{community.description}</p>}
      </header>

      {community.archived && (
        <p role="status" className="rounded-[var(--radius-md)] border border-status-danger bg-status-danger-subtle p-[var(--space-md)] text-caption-regular text-text-primary">
          Esta comunidade foi arquivada e não aceita novas salas nem novos membros.
        </p>
      )}

      {/* An archived community takes no new members or rooms, but its people can still leave and its staff can still manage it */}
      {(!community.archived || me !== null) && (
        <div className="flex flex-col gap-[var(--space-sm)]">
          {community.archived ? null : !me || me.status === "LEFT" || me.status === "REJECTED" ? (
            <Button variant="Primary" size="Large" className="w-full" onClick={() => void join()} disabled={busy}>
              {community.visibility === "PUBLIC" ? "Entrar na comunidade" : "Pedir para entrar"}
            </Button>
          ) : removed ? (
            <p className="text-caption-regular text-text-muted">Você foi removido desta comunidade.</p>
          ) : null}
          {staff && (
            <>
              {!community.archived && (
                <Button variant="Primary" size="Large" className="w-full" onClick={() => router.push(`/salas/criar?comunidade=${community.id}`)}>
                  <span className="inline-flex items-center gap-[var(--space-sm)]"><Plus size={18} aria-hidden />Criar sala da comunidade</span>
                </Button>
              )}
              <Button variant="Secondary" size="Large" className="w-full" onClick={() => router.push(`/comunidades/${slug}/gerenciar`)}>
                <span className="inline-flex items-center gap-[var(--space-sm)]"><Settings size={18} aria-hidden />Gerenciar comunidade</span>
              </Button>
            </>
          )}
          {(active || pending) && !isPresident && (
            <Button variant="Ghost" size="Large" className="w-full" onClick={() => setConfirmLeave(true)} disabled={busy}>
              {pending ? "Cancelar pedido" : "Sair da comunidade"}
            </Button>
          )}
        </div>
      )}

      {community.upcomingRooms === undefined ? (
        <div className="flex flex-col items-center gap-[var(--space-sm)] rounded-[var(--radius-md)] border border-border-default bg-bg-surface p-[var(--space-xl)] text-center">
          <Lock size={22} className="text-text-muted" aria-hidden />
          <p className="text-body-strong text-text-primary">Comunidade privada</p>
          <p className="text-caption-regular text-text-secondary">As salas e os membros aparecem só para quem faz parte dela.</p>
        </div>
      ) : (
        <>
          <section className="flex flex-col gap-[var(--space-sm)]">
            <h2 className="text-overline text-text-muted">SALAS OFICIAIS</h2>
            {community.upcomingRooms.length === 0 ? (
              <p className="text-caption-regular text-text-secondary">Nenhuma sala aberta no momento.</p>
            ) : (
              community.upcomingRooms.map((r) => (
                <Link key={r.id} href={`/salas/${r.id}`} className="flex flex-col gap-[var(--space-xs)] rounded-[var(--radius-md)] border border-border-default bg-bg-surface p-[var(--space-lg)] transition-colors hover:border-border-strong">
                  <span className="text-body-strong text-text-primary">{r.title}</span>
                  <span className="text-caption-regular text-text-secondary">{formatWhen(r.startsAt)} · {r.location}</span>
                  <span className="text-caption-regular text-text-muted">
                    {r.communityEntry === "MEMBERS_ONLY" ? "Só membros, entrada direta" : "Pedidos aprovados pelo organizador"}
                  </span>
                </Link>
              ))
            )}
          </section>

          <section className="flex flex-col gap-[var(--space-sm)]">
            <h2 className="text-overline text-text-muted">ESTATÍSTICAS</h2>
            <CommunityStats slug={slug} />
          </section>

          <section className="flex flex-col gap-[var(--space-sm)]">
            <h2 className="text-overline text-text-muted">MEMBROS</h2>
            {(community.members ?? []).map((m) => (
              <div key={m.userId} className="flex items-center gap-[var(--space-md)]">
                <Avatar iniciais={m.name.slice(0, 2).toUpperCase()} src={m.avatarUrl ?? undefined} alt={m.name} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-body-strong text-text-primary">{m.nickname ?? m.name}</span>
                  {m.role !== "MEMBER" && <span className="text-caption-regular text-accent-default">{roleLabel[m.role]}</span>}
                </span>
              </div>
            ))}
          </section>
        </>
      )}

      <ConfirmSheet
        open={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        title={pending ? "Cancelar o pedido?" : "Sair da comunidade?"}
        description={pending ? "Seu pedido de entrada será removido." : "Você deixa de ver as salas oficiais. Para voltar, será preciso entrar de novo."}
        confirmLabel={pending ? "Cancelar pedido" : "Sair"}
        cancelLabel="Ficar"
        loading={busy}
        onConfirm={() => void leave()}
      />
    </div>
  );
}

