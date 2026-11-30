"use client";

import { useEffect, type ReactNode } from "react";
import { Button } from "../ui/Button";

interface AdminConfirmProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  tone?: "primary" | "danger";
  loading?: boolean;
  onConfirm: () => void;
}

/** Centered confirmation for admin actions (the app's bottom sheet is a phone pattern). Every admin action asks first. */
export function AdminConfirm({ open, onClose, title, description, confirmLabel, tone = "primary", loading = false, onConfirm }: AdminConfirmProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !loading) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, loading]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-[var(--space-lg)]">
      <div className="absolute inset-0 bg-black/70" onClick={loading ? undefined : onClose} aria-hidden />
      <div role="alertdialog" aria-modal="true" aria-label={title} className="relative flex w-[440px] max-w-full flex-col gap-[var(--space-md)] rounded-[var(--radius-lg)] border border-border-default bg-bg-surface p-[var(--space-xl)] shadow-xl">
        <h2 className="text-heading-h2 text-text-primary">{title}</h2>
        <div className="text-body-regular text-text-secondary">{description}</div>
        <div className="mt-[var(--space-sm)] flex justify-end gap-[var(--space-sm)]">
          <Button variant="Secondary" size="Small" onClick={onClose} disabled={loading}>Cancelar</Button>
          <Button variant={tone === "danger" ? "Danger" : "Primary"} size="Small" onClick={onConfirm} disabled={loading}>
            {loading ? "Aguarde..." : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
