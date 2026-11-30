"use client";

import type { ReactNode } from "react";
import { Search, X } from "lucide-react";

export const ROOM_STATUS_LABEL: Record<string, string> = {
  OPEN: "Aberta", LOCKED: "Travada", DRAWN: "Sorteada", LIVE: "Ao vivo", CANCELED: "Cancelada", FINISHED: "Finalizada",
};
export const MATCH_STATUS_LABEL: Record<string, string> = { LIVE: "Ao vivo", PAUSED: "Pausada", FINISHED: "Finalizada" };
export const END_REASON_LABEL: Record<string, string> = { GOALS: "Gols", TIME: "Tempo", MANUAL: "Manual" };
export const ROLE_LABEL: Record<string, string> = {
  PRESIDENT: "Presidente", COORDINATOR: "Coordenador", MEMBER: "Membro", ORGANIZER: "Organizador", CO_ORGANIZER: "Co-organizador", PLAYER: "Jogador",
};

const TONE: Record<string, string> = {
  neutral: "bg-bg-raised text-text-secondary",
  good: "bg-accent-subtle text-accent-default",
  warn: "bg-status-warning-subtle text-status-warning",
  bad: "bg-status-danger-subtle text-status-danger",
};

export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "good" | "warn" | "bad" }) {
  return <span className={`inline-flex items-center rounded-full px-[var(--space-sm)] py-[2px] text-caption-strong ${TONE[tone]}`}>{children}</span>;
}

export function statusTone(status: string): "neutral" | "good" | "warn" | "bad" {
  if (status === "LIVE" || status === "OPEN") return "good";
  if (status === "CANCELED") return "bad";
  if (status === "LOCKED" || status === "PAUSED" || status === "DRAWN") return "warn";
  return "neutral";
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-[var(--space-md)]">
      <div className="flex flex-col gap-[var(--space-xs)]">
        <h1 className="text-heading-h1 text-text-primary">{title}</h1>
        {subtitle && <p className="text-body-regular text-text-secondary">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-[var(--space-sm)]">{children}</div>}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative block w-[320px] max-w-full">
      <span className="sr-only">{placeholder}</span>
      <Search size={16} className="pointer-events-none absolute left-[var(--space-md)] top-1/2 -translate-y-1/2 text-text-muted" aria-hidden />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={80}
        className="h-10 w-full rounded-md border border-border-default bg-bg-surface pl-[calc(var(--space-md)+22px)] pr-[var(--space-xl)] text-body-regular text-text-primary outline-none placeholder:text-text-muted focus:border-accent-default"
      />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label="Limpar busca" className="absolute right-[var(--space-sm)] top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary">
          <X size={16} />
        </button>
      )}
    </label>
  );
}

export function SelectFilter({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <label className="flex items-center gap-[var(--space-sm)] text-caption-regular text-text-secondary">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 rounded-md border border-border-default bg-bg-surface px-[var(--space-md)] text-body-regular text-text-primary outline-none focus:border-accent-default"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
    </label>
  );
}

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}
export function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-[2px]">
      <span className="text-caption-regular text-text-muted">{label}</span>
      <span className="text-body-regular text-text-primary">{children}</span>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-[var(--space-sm)]">
      <h3 className="text-overline text-text-muted">{title}</h3>
      {children}
    </section>
  );
}
