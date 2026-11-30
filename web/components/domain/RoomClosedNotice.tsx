import Link from "next/link";
import { ArrowLeft, XCircle } from "lucide-react";

interface RoomClosedNoticeProps {
  title: string;
  /** "page" replaces a whole screen (management/settings of a canceled room); "banner" sits on top of one */
  variant?: "page" | "banner";
}

/**
 * A canceled room still exists (its link keeps working and the history is kept), but nothing can
 * be done in it anymore. It used to look like a normal room that had merely lost some buttons,
 * with no word about why; this says it plainly.
 */
export function RoomClosedNotice({ title, variant = "banner" }: RoomClosedNoticeProps) {
  const content = (
    <div
      role="status"
      className="flex gap-[var(--space-sm)] rounded-[var(--radius-md)] border border-status-danger bg-status-danger-subtle p-[var(--space-md)]"
    >
      <XCircle size={18} className="mt-[1px] shrink-0 text-status-danger" aria-hidden />
      <div className="flex flex-col gap-[var(--space-xs)]">
        <p className="text-body-strong text-text-primary">Esta sala foi cancelada</p>
        <p className="text-caption-regular text-text-secondary">
          {title} não aceita mais pedidos, mudanças nem partidas. Para jogar, crie uma nova sala.
        </p>
      </div>
    </div>
  );

  if (variant === "banner") return content;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-[var(--space-lg)] p-[var(--space-lg)] lg:p-[var(--space-3xl)]">
      <Link
        href="/inicio"
        className="inline-flex items-center gap-[var(--space-sm)] self-start text-text-secondary transition-colors hover:text-text-primary"
      >
        <ArrowLeft size={18} aria-hidden />
        Voltar ao início
      </Link>
      {content}
    </div>
  );
}
