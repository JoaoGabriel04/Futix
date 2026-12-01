"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { mutate as globalMutate } from "swr";
import { toast } from "sonner";
import { ArrowLeft, MoreVertical } from "lucide-react";
import { BottomSheet } from "../../../../../components/ui/BottomSheet";
import { MarqueeText } from "../../../../../components/ui/MarqueeText";
import { Avatar } from "../../../../../components/ui/Avatar";
import { Button } from "../../../../../components/ui/Button";
import { ConfirmSheet } from "../../../../../components/ui/ConfirmSheet";
import { ErrorState } from "../../../../../components/ui/ErrorState";
import { isStaffRole, roleLabel, useCommunity, useCommunityRequests } from "../../../../../hooks/useCommunities";
import { useMe } from "../../../../../hooks/useMe";
import { apiFetch } from "../../../../../lib/api";
import { keys } from "../../../../../lib/keys";

type Pending =
  | { kind: "remove"; userId: string; name: string }
  | { kind: "transfer"; userId: string; name: string }
  | { kind: "archive" };

export function GerenciarClient({ slug }: { slug: string }) {
  const router = useRouter();
  const { community, isLoading, error, mutate } = useCommunity(slug, true);
  const { user: me } = useMe();
  const staff = isStaffRole(community?.myMembership?.role, community?.myMembership?.status);
  const { requests, mutate: mutateRequests } = useCommunityRequests(slug, staff);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [menu, setMenu] = useState<(typeof members)[number] | null>(null);

  if (isLoading) return <p className="p-[var(--space-lg)] text-body-regular text-text-muted">Carregando...</p>;
  if (error || !community) return <ErrorState message="Comunidade não encontrada." onRetry={() => mutate()} />;
  if (!staff) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-[var(--space-lg)] p-[var(--space-lg)]">
        <Link href={`/comunidades/${slug}`} className="inline-flex items-center gap-[var(--space-sm)] text-text-secondary">
          <ArrowLeft size={18} aria-hidden /> Voltar
        </Link>
        <p role="status" className="text-body-regular text-text-secondary">Só o Presidente e os coordenadores gerenciam a comunidade.</p>
      </div>
    );
  }

  const isPresident = community.myMembership?.role === "PRESIDENT";
  const members = community.members ?? [];

  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
      await Promise.all([mutate(), mutateRequests()]);
      void globalMutate(keys.communities);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  const post = (path: string, body?: unknown) =>
    apiFetch(`/communities/${slug}${path}`, { method: "POST", ...(body ? { body: JSON.stringify(body) } : {}) });

  async function confirmPending() {
    if (!pending) return;
    let ok = false;
    if (pending.kind === "remove") {
      ok = await run("remove", () => apiFetch(`/communities/${slug}/members/${pending.userId}`, { method: "DELETE" }), "Membro removido.");
    } else if (pending.kind === "transfer") {
      ok = await run("transfer", () => post("/transfer", { userId: pending.userId }), "Presidência transferida.");
    } else {
      ok = await run("archive", () => apiFetch(`/communities/${slug}`, { method: "DELETE" }), "Comunidade arquivada.");
      if (ok) router.push("/comunidades");
    }
    if (ok) setPending(null);
  }

  const copy: Record<Pending["kind"], { title: string; text: string; label: string }> = {
    remove: { title: "Remover membro?", text: "Ele deixa de ver as salas da comunidade e não poderá pedir entrada de novo.", label: "Remover" },
    transfer: { title: "Transferir a presidência?", text: "A pessoa passa a ser a Presidente e você vira coordenador. Só ela poderá desfazer.", label: "Transferir" },
    archive: { title: "Arquivar a comunidade?", text: "Ela deixa de aceitar novas salas e novos membros. Isso não pode ser desfeito.", label: "Arquivar" },
  };
  const c = pending ? copy[pending.kind] : null;
  const label = pending && pending.kind !== "archive" ? pending.name : "";

  return (
    <div className="animate-page-enter mx-auto flex w-full max-w-2xl flex-col gap-[var(--space-lg)] p-[var(--space-lg)] pb-[88px] lg:p-[var(--space-3xl)]">
      <Link href={`/comunidades/${slug}`} className="inline-flex items-center gap-[var(--space-sm)] self-start text-text-secondary transition-colors hover:text-text-primary">
        <ArrowLeft size={18} aria-hidden /> {community.name}
      </Link>
      <h1 className="text-heading-h2 text-text-primary">Gerenciar comunidade</h1>

      <section className="flex flex-col gap-[var(--space-sm)]">
        <h2 className="text-overline text-text-muted">PEDIDOS DE ENTRADA ({requests.length})</h2>
        {requests.length === 0 ? (
          <p className="text-caption-regular text-text-secondary">Nenhum pedido no momento.</p>
        ) : (
          requests.map((r) => (
            <div key={r.userId} className="flex items-center gap-[var(--space-md)] rounded-[var(--radius-md)] border border-border-default bg-bg-surface p-[var(--space-md)]">
              <Avatar iniciais={r.name.slice(0, 2).toUpperCase()} src={r.avatarUrl ?? undefined} alt={r.name} />
              <span className="min-w-0 flex-1 truncate text-body-strong text-text-primary">{r.nickname ?? r.name}</span>
              <Button variant="Secondary" size="Small" disabled={busy !== null} onClick={() => void run(`rej-${r.userId}`, () => post(`/requests/${r.userId}/reject`), "Pedido recusado.")}>Recusar</Button>
              <Button variant="Primary" size="Small" disabled={busy !== null} onClick={() => void run(`app-${r.userId}`, () => post(`/requests/${r.userId}/approve`), "Membro aprovado.")}>Aprovar</Button>
            </div>
          ))
        )}
      </section>

      <section className="flex flex-col gap-[var(--space-sm)]">
        <h2 className="text-overline text-text-muted">MEMBROS ({community.members?.length ?? 0})</h2>
        {(community.members ?? []).map((m) => {
          const isMe = m.userId === me?.id;
          const canRemove = m.role !== "PRESIDENT" && !isMe && (isPresident || m.role === "MEMBER");
          const hasActions = (isPresident && m.role !== "PRESIDENT") || canRemove;
          return (
            <div key={m.userId} className="flex items-center gap-[var(--space-md)] rounded-[var(--radius-md)] border border-border-default bg-bg-surface p-[var(--space-md)]">
              <Avatar iniciais={m.name.slice(0, 2).toUpperCase()} src={m.avatarUrl ?? undefined} alt={m.name} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="min-w-0 text-body-strong text-text-primary"><MarqueeText>{m.nickname ?? m.name}</MarqueeText></span>
                <span className="text-caption-regular text-text-secondary">{roleLabel[m.role]}</span>
              </span>
              {hasActions && (
                <Button variant="Secondary" size="Small" className="shrink-0" onClick={() => setMenu(m)} aria-label={`Ações para ${m.nickname ?? m.name}`}>
                  <span className="inline-flex items-center gap-[var(--space-xs)]"><MoreVertical size={16} aria-hidden />Ações</span>
                </Button>
              )}
            </div>
          );
        })}
      </section>

      {isPresident && !community.archived && (
        <section className="flex flex-col gap-[var(--space-sm)]">
          <h2 className="text-overline text-text-muted">ZONA DE RISCO</h2>
          <Button variant="Danger" size="Large" className="w-full" onClick={() => setPending({ kind: "archive" })}>Arquivar comunidade</Button>
        </section>
      )}

      <BottomSheet open={menu !== null} onClose={() => setMenu(null)}>
        {menu && (
          <>
            <div className="flex flex-col gap-[var(--space-xs)]">
              <p className="text-heading-h2 text-text-primary">{menu.nickname ?? menu.name}</p>
              <p className="text-caption-regular text-text-secondary">{roleLabel[menu.role]}</p>
            </div>
            <div className="flex flex-col gap-[var(--space-sm)]">
              {isPresident && menu.role !== "PRESIDENT" && (
                <Button
                  variant="Secondary"
                  size="Large"
                  className="w-full"
                  disabled={busy !== null}
                  onClick={() => {
                    const target = menu;
                    setMenu(null);
                    void run(
                      `coord-${target.userId}`,
                      () => apiFetch(`/communities/${slug}/coordinators/${target.userId}`, { method: target.role === "COORDINATOR" ? "DELETE" : "PUT" }),
                      target.role === "COORDINATOR" ? "Coordenador removido do cargo." : "Novo coordenador.",
                    );
                  }}
                >
                  {menu.role === "COORDINATOR" ? "Tirar cargo de coordenador" : "Tornar coordenador"}
                </Button>
              )}
              {isPresident && menu.role !== "PRESIDENT" && (
                <Button
                  variant="Secondary"
                  size="Large"
                  className="w-full"
                  onClick={() => {
                    setPending({ kind: "transfer", userId: menu.userId, name: menu.nickname ?? menu.name });
                    setMenu(null);
                  }}
                >
                  Passar a presidência
                </Button>
              )}
              {menu.role !== "PRESIDENT" && menu.userId !== me?.id && (isPresident || menu.role === "MEMBER") && (
                <Button
                  variant="Danger"
                  size="Large"
                  className="w-full"
                  onClick={() => {
                    setPending({ kind: "remove", userId: menu.userId, name: menu.nickname ?? menu.name });
                    setMenu(null);
                  }}
                >
                  Remover da comunidade
                </Button>
              )}
              <Button variant="Ghost" size="Large" className="w-full" onClick={() => setMenu(null)}>
                Fechar
              </Button>
            </div>
          </>
        )}
      </BottomSheet>

      <ConfirmSheet
        open={pending !== null}
        onClose={() => setPending(null)}
        title={c ? `${c.title}${label ? ` (${label})` : ""}` : ""}
        description={c?.text ?? ""}
        confirmLabel={c?.label ?? ""}
        loading={busy !== null}
        onConfirm={() => void confirmPending()}
      />
    </div>
  );
}
