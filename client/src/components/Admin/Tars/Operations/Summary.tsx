import { ListChecks } from 'lucide-react';
import type { TTarsActionLogSummary } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import { ACTION_ORDER, actionConfig, actionTint } from './helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** One count card; pressing it narrows the list below to what it counts. */
export function CountCard({
  label,
  value,
  icon: Icon,
  tint,
  iconClassName,
  pressed,
  loading,
  onClick,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
  tint: string;
  iconClassName: string;
  pressed: boolean;
  loading: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      title={label}
      className={cn(
        'bg-surface-primary hover:bg-surface-secondary focus-visible:ring-ring-primary flex min-w-0 items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none',
        pressed
          ? 'border-accent-primary bg-accent-primary/5 ring-accent-primary ring-1'
          : 'border-border-light',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'hidden size-9 shrink-0 items-center justify-center rounded-lg sm:flex',
          tint,
        )}
      >
        <Icon className={cn('size-4.5', iconClassName)} />
      </span>
      <span className="min-w-0">
        <span className="text-text-secondary block truncate text-xs">{label}</span>
        <span
          className={cn(
            'block text-xl leading-tight font-semibold tabular-nums',
            value === 0 ? 'text-text-tertiary' : 'text-text-primary',
          )}
        >
          {loading ? '—' : value.toLocaleString()}
        </span>
      </span>
    </button>
  );
}

/**
 * Counts per action verb for the whole filtered set — pwc_tars recomputes them
 * against the same filters, so these describe the query, not the visible page.
 * Each card narrows the trail to its verb, which is the question the number
 * usually prompts; "all" clears that narrowing again.
 */
export default function Summary({
  summary,
  selected,
  loading,
  onToggle,
  onClear,
}: {
  summary: TTarsActionLogSummary;
  selected: string[];
  loading: boolean;
  onToggle: (action: string) => void;
  onClear: () => void;
}) {
  const localize = useLocalize();

  return (
    <div
      role="group"
      aria-label={localize('com_ui_tars_ops_summary_label')}
      className="grid auto-cols-[9rem] grid-flow-col gap-2 overflow-x-auto pb-1 sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-5 sm:gap-3 sm:overflow-visible sm:pb-0"
    >
      <CountCard
        label={localize('com_ui_tars_ops_summary_total')}
        value={summary.total}
        icon={ListChecks}
        tint="bg-surface-tertiary"
        iconClassName="text-text-primary"
        pressed={selected.length === 0}
        loading={loading}
        onClick={onClear}
      />
      {ACTION_ORDER.map((action) => {
        const config = actionConfig(action);
        if (config == null) {
          return null;
        }
        const { tint, icon } = actionTint(config.tone);
        return (
          <CountCard
            key={action}
            label={localize(config.labelKey)}
            value={summary[config.summaryKey]}
            icon={config.icon}
            tint={tint}
            iconClassName={icon}
            pressed={selected.includes(action)}
            loading={loading}
            onClick={() => onToggle(action)}
          />
        );
      })}
    </div>
  );
}
