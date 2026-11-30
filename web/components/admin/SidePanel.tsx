"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}

/** Slide-over for the details of a table row. A footer slot is ready for the actions to come. */
export function SidePanel({ open, onClose, title, children, footer }: SidePanelProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden />
      <aside role="dialog" aria-modal="true" aria-label={title} className="relative z-50 flex h-full w-[480px] max-w-full flex-col border-l border-border-default bg-bg-app shadow-xl">
        <header className="flex items-center justify-between gap-[var(--space-md)] border-b border-border-default px-[var(--space-xl)] py-[var(--space-lg)]">
          <h2 className="min-w-0 truncate text-heading-h2 text-text-primary">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="flex size-9 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-bg-raised hover:text-text-primary">
            <X size={18} />
          </button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-[var(--space-xl)] overflow-y-auto px-[var(--space-xl)] py-[var(--space-lg)]">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-[var(--space-sm)] border-t border-border-default px-[var(--space-xl)] py-[var(--space-md)]">{footer}</footer>}
      </aside>
    </div>
  );
}
