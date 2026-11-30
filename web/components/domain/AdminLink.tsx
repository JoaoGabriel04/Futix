"use client";

import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { useAdmin } from "../../hooks/useAdmin";

/** Shortcut to the admin area. Renders nothing for anyone who is not a Futix administrator. */
export function AdminLink() {
  const { isAdmin } = useAdmin();
  if (!isAdmin) return null;
  return (
    <Link
      href="/admin"
      className="flex h-[52px] w-full items-center justify-center gap-[var(--space-sm)] rounded-md border border-border-default bg-bg-raised text-body-strong text-text-primary transition-colors hover:border-border-strong"
    >
      <ShieldCheck size={18} className="text-accent-default" aria-hidden />
      Painel do admin
    </Link>
  );
}
