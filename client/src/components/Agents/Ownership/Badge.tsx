import { ShieldAlert, UserRound, Users } from 'lucide-react';
import type { TTarsAgentOwnership } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import { OWNERSHIP_SECTION_LABELS } from './ownership';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** One color and icon per kind, so a mixed list reads at a glance. */
const OWNERSHIP_STYLES: Record<
  TTarsAgentOwnership,
  { Icon: LucideIcon; ink: string; badge: string }
> = {
  mine: {
    Icon: UserRound,
    ink: 'text-status-neutral',
    badge: 'bg-status-neutral-subtle text-status-neutral',
  },
  shared: { Icon: Users, ink: 'text-status-info', badge: 'bg-status-info-subtle text-status-info' },
  other: {
    Icon: ShieldAlert,
    ink: 'text-status-warning',
    badge: 'bg-status-warning-subtle text-status-warning',
  },
};

/** The kind's round icon, leading each agent row. */
export function OwnershipIcon({
  ownership,
  className,
}: {
  ownership: TTarsAgentOwnership;
  className?: string;
}) {
  const { Icon, badge } = OWNERSHIP_STYLES[ownership];
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-full',
        badge,
        className,
      )}
    >
      <Icon className="size-4" />
    </span>
  );
}

/** A section heading in the kind's color, with how many agents it holds. */
export function OwnershipHeading({
  ownership,
  count,
}: {
  ownership: TTarsAgentOwnership;
  count: number;
}) {
  const localize = useLocalize();
  const { Icon, ink, badge } = OWNERSHIP_STYLES[ownership];
  return (
    <span className={cn('flex min-w-0 items-center gap-1.5 font-semibold', ink)}>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{localize(OWNERSHIP_SECTION_LABELS[ownership])}</span>
      <span className={cn('text-2xs rounded-full px-1.5 leading-4 font-medium', badge)}>
        {count}
      </span>
    </span>
  );
}
