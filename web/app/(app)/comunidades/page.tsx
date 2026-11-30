"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { BadgeCheck, ChevronRight, Lock, Users } from "lucide-react";
import { Button } from "../../../components/ui/Button";
import { EmptyState } from "../../../components/ui/EmptyState";
import { ErrorState } from "../../../components/ui/ErrorState";
import { roleLabel, useCommunities } from "../../../hooks/useCommunities";

export default function ComunidadesPage() {
  const router = useRouter();
  const { communities, isLoading, error, mutate } = useCommunities();

  if (error) return <ErrorState onRetry={() => mutate()} />;

  return (
    <div className="animate-page-enter mx-auto flex w-full max-w-2xl flex-col gap-[var(--space-lg)] p-[var(--space-lg)] lg:p-[var(--space-3xl)]">
      <div className="flex items-center justify-between gap-[var(--space-md)]">
        <h1 className="text-heading-h2 text-text-primary">Comunidades</h1>
        <Button variant="Primary" size="Small" type="button" onClick={() => router.push("/comunidades/criar")}>
          Criar comunidade
        </Button>
      </div>

      <p className="text-caption-regular text-text-secondary">
        Uma comunidade reúne as salas oficiais de um grupo (o fut da igreja, da firma, da turma). Sala que não
        pertence à comunidade não é a oficial.
      </p>

      {isLoading ? (
        <p className="text-body-regular text-text-muted">Carregando...</p>
      ) : communities.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Você ainda não está em nenhuma comunidade"
          description="Crie a sua, ou abra o link de uma comunidade que alguém divulgou para pedir entrada."
          action={{ label: "Criar comunidade", onClick: () => router.push("/comunidades/criar") }}
        />
      ) : (
        <ul className="flex flex-col gap-[var(--space-sm)]">
          {communities.map((c) => (
            <li key={c.id}>
              <Link
                href={`/comunidades/${c.slug}`}
                className="flex items-center gap-[var(--space-md)] rounded-[var(--radius-md)] border border-border-default bg-bg-surface p-[var(--space-lg)] transition-colors hover:border-border-strong"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-subtle">
                  <Users size={18} className="text-accent-default" aria-hidden />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-[var(--space-xs)] text-body-strong text-text-primary">
                    <span className="truncate">{c.name}</span>
                    {c.verified && <BadgeCheck size={16} className="shrink-0 text-accent-default" aria-label="Comunidade verificada" />}
                    {c.visibility === "PRIVATE" && <Lock size={14} className="shrink-0 text-text-muted" aria-label="Privada" />}
                  </span>
                  <span className="text-caption-regular text-text-secondary">
                    {c.myStatus === "PENDING" ? "Pedido enviado, aguardando aprovação" : roleLabel[c.myRole]}
                  </span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
