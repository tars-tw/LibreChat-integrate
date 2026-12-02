import { useId, useState } from 'react';
import { Button, Switch } from '@librechat/client';
import type { ReactNode } from 'react';
import { formatTokens, percentOf } from './helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export interface RankedItem {
  key: string;
  label: string;
  value: number;
  /** A pre-computed share, for series whose percentage pwc_tars already returns. */
  share?: number;
}

/**
 * A ranked breakdown: rank, label, share and value, and a bar relative to the
 * leader in the panel's own tint. Long lists show their head and fold the rest
 * behind "show all" (or hand off to a fuller view with `onShowAll`); items with
 * no usage can be folded away too, since a list of zeros buries the ones that
 * matter.
 */
export default function Ranked({
  title,
  items,
  emptyHint,
  barClassName = 'bg-series-8',
  icon,
  preview,
  onShowAll,
  showAllLabel,
  foldEmpty = false,
}: {
  title: string;
  items: RankedItem[];
  emptyHint?: string;
  /** The bar's tint, a static `bg-series-*` class. */
  barClassName?: string;
  /** A tinted icon beside the title. */
  icon?: ReactNode;
  /** How many rows show before the rest are folded; all when unset. */
  preview?: number;
  /** Replaces the inline expansion with a jump to a fuller view. */
  onShowAll?: () => void;
  showAllLabel?: string;
  /** Hide the items with no usage behind a switch. */
  foldEmpty?: boolean;
}) {
  const localize = useLocalize();
  const switchId = useId();
  const [expanded, setExpanded] = useState(false);
  const [showEmpty, setShowEmpty] = useState(false);

  const ranked = [...items].sort((a, b) => b.value - a.value);
  const total = ranked.reduce((sum, item) => sum + item.value, 0);
  const leader = ranked[0]?.value ?? 0;
  const emptyCount = ranked.filter((item) => item.value === 0).length;
  const visible = foldEmpty && !showEmpty ? ranked.filter((item) => item.value > 0) : ranked;
  const limited = preview != null && !expanded && visible.length > preview;
  const shown = limited ? visible.slice(0, preview) : visible;

  return (
    <section
      aria-label={title}
      className="border-border-light bg-surface-primary min-w-0 rounded-xl border"
    >
      <header className="border-border-light flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
        <h3 className="text-text-primary flex items-center gap-2 text-sm font-semibold">
          {icon}
          {title}
        </h3>
        {foldEmpty && emptyCount > 0 && (
          <div className="flex items-center gap-2">
            <Switch
              id={switchId}
              aria-labelledby={`${switchId}-label`}
              checked={showEmpty}
              onCheckedChange={setShowEmpty}
            />
            <label
              id={`${switchId}-label`}
              htmlFor={switchId}
              className="text-text-secondary cursor-pointer text-xs"
            >
              {localize('com_ui_tars_report_show_empty', { 0: String(emptyCount) })}
            </label>
          </div>
        )}
      </header>
      {shown.length === 0 ? (
        <p className="text-text-secondary px-4 py-6 text-center text-sm">
          {emptyHint ?? localize('com_ui_tars_audit_no_data')}
        </p>
      ) : (
        <ol className="space-y-3 p-4">
          {shown.map((item, index) => {
            const share = item.share ?? percentOf(item.value, total);
            return (
              <li key={item.key} className="space-y-1">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="text-text-tertiary w-5 shrink-0 text-right text-xs tabular-nums">
                      {index + 1}
                    </span>
                    <span
                      className={cn(
                        'truncate',
                        item.value === 0 ? 'text-text-tertiary' : 'text-text-primary',
                      )}
                      title={item.label}
                    >
                      {item.label}
                    </span>
                  </span>
                  <span className="text-text-secondary shrink-0 text-xs tabular-nums">
                    <span className="text-text-primary text-sm font-medium">
                      {formatTokens(item.value)}
                    </span>
                    {` · ${share}%`}
                  </span>
                </div>
                <div className="bg-surface-tertiary ml-7 h-1.5 overflow-hidden rounded-full">
                  <div
                    className={cn('h-full rounded-full', barClassName)}
                    style={{ width: `${leader === 0 ? 0 : (item.value / leader) * 100}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {(limited || (expanded && preview != null && visible.length > preview)) && (
        <div className="border-border-light border-t px-4 py-2.5">
          <Button
            type="button"
            variant="link-accent"
            size="bare-xs"
            aria-expanded={onShowAll == null ? expanded : undefined}
            onClick={() => (onShowAll != null ? onShowAll() : setExpanded((value) => !value))}
          >
            {expanded
              ? localize('com_ui_show_less')
              : (showAllLabel ??
                localize('com_ui_tars_audit_stats_show_all', { 0: String(visible.length) }))}
          </Button>
        </div>
      )}
    </section>
  );
}
