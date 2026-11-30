import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { formatRoomDateTime } from "../../lib/format";

interface PastDateNoticeProps {
  startsAt: string;
  status: string;
  /** When set, the notice offers a way to fix the date (organizers only) */
  fixHref?: string;
}

/**
 * Rooms are created with a future date, but nothing stops the day from passing. A past date used
 * to be shown as if nothing was wrong, which confuses the people who open the link ("is this
 * today's game?"). Only rooms still taking players or waiting for the draw are flagged; a match in
 * progress (or a finished room) naturally has a date in the past.
 */
export function PastDateNotice({ startsAt, status, fixHref }: PastDateNoticeProps) {
  const open = status === "OPEN" || status === "LOCKED" || status === "DRAWN";
  if (!open || new Date(startsAt).getTime() > Date.now()) return null;

  return (
    <div
      role="alert"
      className="flex gap-[var(--space-sm)] rounded-[var(--radius-md)] border border-status-warning bg-status-warning-subtle p-[var(--space-md)]"
    >
      <AlertTriangle size={18} className="mt-[1px] shrink-0 text-status-warning" aria-hidden />
      <div className="flex flex-col gap-[var(--space-xs)]">
        <p className="text-body-strong text-text-primary">A data desta sala já passou</p>
        <p className="text-caption-regular text-text-secondary">
          Ela estava marcada para {formatRoomDateTime(startsAt)}. Confira se o racha é mesmo hoje.
          {fixHref ? " Atualize a data para ninguém se confundir." : " O organizador pode atualizar a data."}
        </p>
        {fixHref && (
          <Link href={fixHref} className="text-caption-strong font-semibold text-accent-default">
            Atualizar data
          </Link>
        )}
      </div>
    </div>
  );
}
