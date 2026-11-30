import Link from "next/link";
import { BadgeCheck, Users } from "lucide-react";

interface CommunityBadgeProps {
  name: string;
  slug: string;
  verified?: boolean;
  /** compact = one line chip (room screens); default = larger, for the community header */
  compact?: boolean;
}

/** Community name with its verification seal. The link goes to the community page, the fixed address of the group. */
export function CommunityBadge({ name, slug, verified = false, compact = false }: CommunityBadgeProps) {
  return (
    <Link
      href={`/comunidades/${slug}`}
      className={[
        "inline-flex items-center gap-[var(--space-xs)] rounded-full border border-border-default bg-bg-raised text-text-primary transition-colors hover:border-border-strong",
        compact ? "px-[var(--space-md)] py-[var(--space-xs)] text-caption-strong" : "px-[var(--space-lg)] py-[var(--space-sm)] text-body-strong",
      ].join(" ")}
    >
      <Users size={compact ? 14 : 16} className="text-accent-default" aria-hidden />
      <span className="truncate">{name}</span>
      {verified && <BadgeCheck size={compact ? 14 : 18} className="shrink-0 text-accent-default" aria-label="Comunidade verificada" />}
    </Link>
  );
}
