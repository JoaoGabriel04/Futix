"use client";

import type { ReactNode } from "react";
import { BottomSheet } from "./BottomSheet";
import { Button } from "./Button";

interface ConfirmSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  loading?: boolean;
  loadingLabel?: string;
  onConfirm: () => void;
}

/**
 * Confirmation for actions that cannot be undone. It replaces the "are you sure?" toast: a toast
 * vanishes on its own, is easy to miss and carries low-contrast buttons, which is a poor guard for
 * something like canceling a room. This one stays until the person answers.
 */
export function ConfirmSheet({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  cancelLabel = "Voltar",
  loading = false,
  loadingLabel,
  onConfirm,
}: ConfirmSheetProps) {
  return (
    <BottomSheet open={open} onClose={() => (loading ? undefined : onClose())}>
      <p className="text-heading-h2 text-text-primary">{title}</p>
      <div className="text-body-regular text-text-secondary">{description}</div>
      <Button variant="Danger" size="Large" className="w-full" onClick={onConfirm} disabled={loading}>
        {loading ? (loadingLabel ?? "Aguarde...") : confirmLabel}
      </Button>
      <Button variant="Secondary" size="Large" className="w-full" onClick={onClose} disabled={loading}>
        {cancelLabel}
      </Button>
    </BottomSheet>
  );
}
