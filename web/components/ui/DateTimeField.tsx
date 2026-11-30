"use client";

import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { BottomSheet } from "./BottomSheet";
import { Button } from "./Button";

interface DateTimeFieldProps {
  id?: string;
  /** "YYYY-MM-DDTHH:mm" in local time (same format a datetime-local input uses), or "" */
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];
const WEEKDAYS_LONG = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const QUICK_TIMES = ["18:00", "19:00", "20:00", "21:00", "22:00"];

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function parse(value: string): { date: Date; time: string } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  return { date: new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), time: `${m[4]}:${m[5]}` };
}

function describe(value: string): string | null {
  const p = parse(value);
  if (!p) return null;
  const d = p.date;
  return `${WEEKDAYS_LONG[d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()} · ${p.time}`;
}

/**
 * Date and time picker. The browser's own datetime-local popup is tiny, white on a dark app, with
 * a barely visible icon and a clumsy time column; this one is large, readable, touch friendly and
 * offers the shortcuts people actually use (today, tomorrow, usual game times).
 */
export function DateTimeField({ id, value, onChange, invalid }: DateTimeFieldProps) {
  const [open, setOpen] = useState(false);
  const parsed = parse(value);
  const today = new Date();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  const [view, setView] = useState(() => {
    const base = parsed?.date ?? todayStart;
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });
  const [draftDate, setDraftDate] = useState<Date | null>(parsed?.date ?? null);
  const [draftTime, setDraftTime] = useState(parsed?.time ?? "20:00");

  function openSheet() {
    const p = parse(value);
    setDraftDate(p?.date ?? null);
    setDraftTime(p?.time ?? "20:00");
    const base = p?.date ?? todayStart;
    setView(new Date(base.getFullYear(), base.getMonth(), 1));
    setOpen(true);
  }

  function pickDate(d: Date) {
    setDraftDate(d);
    setView(new Date(d.getFullYear(), d.getMonth(), 1));
  }

  function shiftTime(deltaMinutes: number) {
    const [h, m] = draftTime.split(":").map(Number);
    const total = ((((h ?? 0) * 60 + (m ?? 0) + deltaMinutes) % 1440) + 1440) % 1440;
    setDraftTime(`${pad(Math.floor(total / 60))}:${pad(total % 60)}`);
  }

  function confirm() {
    if (!draftDate) return;
    onChange(`${ymd(draftDate)}T${draftTime}`);
    setOpen(false);
  }

  // Month grid: leading blanks, then the days
  const first = new Date(view.getFullYear(), view.getMonth(), 1);
  const daysInMonth = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = [
    ...Array.from({ length: first.getDay() }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => new Date(view.getFullYear(), view.getMonth(), i + 1)),
  ];

  const tomorrow = new Date(todayStart);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const saturday = new Date(todayStart);
  saturday.setDate(saturday.getDate() + (((6 - saturday.getDay() + 7) % 7) || 7));
  const shortcuts: [string, Date][] = [
    ["Hoje", todayStart],
    ["Amanhã", tomorrow],
    ["Sábado", saturday],
  ];

  const label = describe(value);

  return (
    <>
      <button
        id={id}
        type="button"
        onClick={openSheet}
        aria-invalid={invalid || undefined}
        className="flex h-[52px] w-full items-center justify-between gap-[var(--space-md)] rounded-md border border-border-default bg-bg-surface px-[var(--space-lg)] text-left text-body-regular outline-none transition-colors hover:border-border-strong focus-visible:border-2 focus-visible:border-accent-default"
      >
        <span className={label ? "text-text-primary" : "text-text-muted"}>{label ?? "Escolher data e hora"}</span>
        <CalendarDays size={22} className="shrink-0 text-accent-default" aria-hidden />
      </button>

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        footer={
          <Button variant="Primary" size="Large" className="w-full" onClick={confirm} disabled={!draftDate}>
            {draftDate ? `Confirmar · ${draftDate.getDate()}/${pad(draftDate.getMonth() + 1)} às ${draftTime}` : "Escolha um dia"}
          </Button>
        }
      >
        <p className="text-heading-h2 text-text-primary">Data e hora</p>

        <div className="flex gap-[var(--space-sm)]">
          {shortcuts.map(([name, d]) => (
            <button
              key={name}
              type="button"
              onClick={() => pickDate(d)}
              className={[
                "flex-1 rounded-full border px-[var(--space-md)] py-[var(--space-sm)] text-caption-strong transition-colors",
                draftDate && ymd(draftDate) === ymd(d)
                  ? "border-accent-default bg-accent-default text-text-on-accent"
                  : "border-border-default bg-bg-raised text-text-primary hover:border-border-strong",
              ].join(" ")}
            >
              {name}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-[var(--space-sm)]">
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label="Mês anterior"
              onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}
              className="flex h-[44px] w-[44px] items-center justify-center rounded-full bg-bg-raised text-text-primary"
            >
              <ChevronLeft size={20} />
            </button>
            <p className="text-body-strong text-text-primary first-letter:uppercase">
              {MONTHS[view.getMonth()]} de {view.getFullYear()}
            </p>
            <button
              type="button"
              aria-label="Próximo mês"
              onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}
              className="flex h-[44px] w-[44px] items-center justify-center rounded-full bg-bg-raised text-text-primary"
            >
              <ChevronRight size={20} />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-y-[2px] text-center">
            {WEEKDAYS.map((w, i) => (
              <span key={i} className="py-[var(--space-xs)] text-caption-strong text-text-muted">
                {w}
              </span>
            ))}
            {cells.map((d, i) => {
              if (!d) return <span key={`b${i}`} />;
              const selected = draftDate && ymd(d) === ymd(draftDate);
              const isToday = ymd(d) === ymd(todayStart);
              const past = d < todayStart;
              return (
                <button
                  key={ymd(d)}
                  type="button"
                  onClick={() => pickDate(d)}
                  aria-pressed={!!selected}
                  className={[
                    "mx-auto flex h-[42px] w-[42px] items-center justify-center rounded-full text-body-regular transition-colors",
                    selected
                      ? "bg-accent-default font-semibold text-text-on-accent"
                      : isToday
                        ? "border border-accent-default text-text-primary"
                        : past
                          ? "text-text-muted hover:bg-bg-raised"
                          : "text-text-primary hover:bg-bg-raised",
                  ].join(" ")}
                >
                  {d.getDate()}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-[var(--space-sm)]">
          <div className="flex items-center gap-[var(--space-sm)] text-text-secondary">
            <Clock size={16} aria-hidden />
            <span className="text-caption-strong">Horário</span>
          </div>
          <div className="flex items-center justify-between gap-[var(--space-md)] rounded-md border border-border-default bg-bg-raised p-[var(--space-sm)]">
            <button
              type="button"
              onClick={() => shiftTime(-30)}
              className="h-[44px] rounded-md px-[var(--space-md)] text-caption-strong text-text-primary hover:bg-bg-surface"
            >
              −30 min
            </button>
            <span className="text-heading-h2 tabular-nums text-text-primary">{draftTime}</span>
            <button
              type="button"
              onClick={() => shiftTime(30)}
              className="h-[44px] rounded-md px-[var(--space-md)] text-caption-strong text-text-primary hover:bg-bg-surface"
            >
              +30 min
            </button>
          </div>
          <div className="flex flex-wrap gap-[var(--space-sm)]">
            {QUICK_TIMES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setDraftTime(t)}
                className={[
                  "rounded-full border px-[var(--space-md)] py-[var(--space-xs)] text-caption-strong tabular-nums transition-colors",
                  draftTime === t
                    ? "border-accent-default bg-accent-default text-text-on-accent"
                    : "border-border-default bg-bg-raised text-text-primary hover:border-border-strong",
                ].join(" ")}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

      </BottomSheet>
    </>
  );
}
