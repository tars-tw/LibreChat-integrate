import type { LucideIcon } from 'lucide-react';
import { cn } from '~/utils';

/** One headline number: what it counts, its value, and the tint of its icon. */
export interface Tile {
  key: string;
  label: string;
  value: string;
  icon: LucideIcon;
  /** The icon tile's classes: a categorical `series-*` tint or a status role. */
  tint: string;
  /** A line under the value, e.g. which day a peak fell on. */
  hint?: string;
}

/**
 * A row of headline numbers, shared by the audit reports so they read alike.
 * The icon tiles drop out on a phone, where the numbers need the width.
 */
export default function Tiles({
  tiles,
  label,
  className = 'grid-cols-3 xl:grid-cols-6',
  loading = false,
}: {
  tiles: Tile[];
  /** What the row sums up, for screen readers. */
  label: string;
  /** The grid's column classes. */
  className?: string;
  loading?: boolean;
}) {
  return (
    <ul aria-label={label} className={cn('grid gap-2 sm:gap-3', className)}>
      {tiles.map(({ key, label: tileLabel, value, icon: Icon, tint, hint }) => (
        <li
          key={key}
          className="border-border-light bg-surface-primary flex items-center gap-3 rounded-xl border p-2.5 sm:p-3"
        >
          <span
            aria-hidden="true"
            className={cn(
              'hidden size-9 shrink-0 items-center justify-center rounded-lg sm:flex',
              tint,
            )}
          >
            <Icon className="size-4.5" />
          </span>
          <div className="min-w-0">
            <p className="text-text-secondary truncate text-xs">{tileLabel}</p>
            <p className="text-text-primary truncate text-xl leading-tight font-semibold tabular-nums">
              {loading ? '—' : value}
            </p>
            {hint != null && !loading && (
              <p className="text-text-secondary truncate text-xs">{hint}</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
