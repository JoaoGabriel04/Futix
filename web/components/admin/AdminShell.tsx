"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BadgeCheck, LayoutDashboard, LogOut, MonitorSmartphone, Trophy, Users, UsersRound, History, Swords } from "lucide-react";
import { useAdmin, useIsDesktop } from "../../hooks/useAdmin";
import { TwoFactorSetup } from "./TwoFactorSetup";

const NAV = [
  { href: "/admin", label: "Visão geral", Icon: LayoutDashboard, exact: true },
  { href: "/admin/jogadores", label: "Jogadores", Icon: Users },
  { href: "/admin/salas", label: "Salas", Icon: Trophy },
  { href: "/admin/partidas", label: "Partidas", Icon: Swords },
  { href: "/admin/comunidades", label: "Comunidades", Icon: UsersRound },
  { href: "/admin/historico", label: "Histórico", Icon: History },
] as const;

function FullScreenMessage({ title, text, icon }: { title: string; text: string; icon?: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-[var(--space-md)] bg-bg-app p-[var(--space-xl)] text-center">
      {icon}
      <h1 className="text-heading-h2 text-text-primary">{title}</h1>
      <p className="max-w-sm text-body-regular text-text-secondary">{text}</p>
    </div>
  );
}

/**
 * Frame of the admin panel: its own sidebar (nothing of the player app), and two guards.
 * Not the admin -> the page "does not exist". Not a computer -> asked to use one.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const { isAdmin, twoFactor, isLoading } = useAdmin();
  const desktop = useIsDesktop();

  if (isLoading || desktop === null) return <div className="min-h-dvh bg-bg-app" />;
  if (!isAdmin) return <FullScreenMessage title="Página não encontrada" text="O endereço que você tentou abrir não existe." />;
  if (!desktop) {
    return (
      <FullScreenMessage
        title="Acesse pelo computador"
        text="O painel do administrador só funciona em computador ou notebook, com a janela do navegador em tela cheia."
        icon={<MonitorSmartphone size={40} className="text-accent-default" aria-hidden />}
      />
    );
  }

  // Two-factor is mandatory: until it is on, the panel shows only the enrolment
  if (!twoFactor) return <TwoFactorSetup />;

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.push("/entrar");
  }

  return (
    <div className="flex min-h-dvh bg-bg-app">
      <aside className="sticky top-0 flex h-dvh w-[248px] shrink-0 flex-col border-r border-border-default bg-bg-sidebar">
        <div className="flex items-center gap-[var(--space-sm)] px-[var(--space-xl)] py-[var(--space-xl)]">
          <BadgeCheck size={22} className="text-accent-default" aria-hidden />
          <div className="flex flex-col leading-tight">
            <span className="text-body-strong text-text-primary">Futix</span>
            <span className="text-caption-regular text-text-muted">Painel do administrador</span>
          </div>
        </div>
        <nav aria-label="Seções do painel" className="flex flex-1 flex-col gap-[2px] px-[var(--space-md)]">
          {NAV.map(({ href, label, Icon, ...rest }) => {
            const active = "exact" in rest ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-[var(--space-md)] rounded-md px-[var(--space-md)] py-[var(--space-sm)] text-body-regular transition-colors ${active ? "bg-accent-subtle text-accent-default" : "text-text-secondary hover:bg-bg-raised hover:text-text-primary"}`}
              >
                <Icon size={18} aria-hidden />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-border-default p-[var(--space-md)]">
          <button type="button" onClick={() => void logout()} className="flex w-full items-center gap-[var(--space-md)] rounded-md px-[var(--space-md)] py-[var(--space-sm)] text-body-regular text-text-secondary transition-colors hover:bg-bg-raised hover:text-text-primary">
            <LogOut size={18} aria-hidden />
            Sair
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-[var(--space-3xl)] py-[var(--space-2xl)]">
        <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-[var(--space-xl)]">{children}</div>
      </main>
    </div>
  );
}
