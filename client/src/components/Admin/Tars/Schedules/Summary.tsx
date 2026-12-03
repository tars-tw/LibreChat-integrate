import { Clock, Unlink, CircleX, ListChecks, CirclePause, CalendarCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import type { ScheduleView } from './helpers';
import { CountCard } from '../Operations/Summary';
import { useLocalize } from '~/hooks';

const CARDS: {
  view: ScheduleView;
  labelKey: TranslationKeys;
  icon: LucideIcon;
  tint: string;
  iconClassName: string;
}[] = [
  {
    view: 'all',
    labelKey: 'com_ui_tars_sched_view_all',
    icon: ListChecks,
    tint: 'bg-surface-tertiary',
    iconClassName: 'text-text-primary',
  },
  {
    view: 'active',
    labelKey: 'com_ui_tars_sched_state_active',
    icon: CalendarCheck,
    tint: 'bg-status-success-subtle',
    iconClassName: 'text-status-success',
  },
  {
    view: 'soon',
    labelKey: 'com_ui_tars_sched_view_soon',
    icon: Clock,
    tint: 'bg-series-2/15',
    iconClassName: 'text-series-2',
  },
  {
    view: 'failed',
    labelKey: 'com_ui_tars_sched_view_failed',
    icon: CircleX,
    tint: 'bg-status-error-subtle',
    iconClassName: 'text-status-error',
  },
  {
    view: 'stopped',
    labelKey: 'com_ui_tars_sched_status_stopped',
    icon: CirclePause,
    tint: 'bg-surface-tertiary',
    iconClassName: 'text-text-secondary',
  },
  {
    view: 'orphan',
    labelKey: 'com_ui_tars_sched_state_orphan',
    icon: Unlink,
    tint: 'bg-status-warning-subtle',
    iconClassName: 'text-status-warning',
  },
];

/**
 * Counts of the list as the other filters leave it, one card per slice.
 * Pressing a card narrows the list to it and pressing it again returns to all,
 * so what needs a look — a failed run, schedules whose source is gone — is a
 * click away. Like the audit pages, the row scrolls sideways on a phone.
 */
export default function ScheduleSummary({
  counts,
  view,
  loading,
  onChange,
}: {
  counts: Record<ScheduleView, number>;
  view: ScheduleView;
  loading: boolean;
  onChange: (view: ScheduleView) => void;
}) {
  const localize = useLocalize();

  return (
    <div
      role="group"
      aria-label={localize('com_ui_tars_sched_summary_label')}
      className="grid auto-cols-[9rem] grid-flow-col gap-2 overflow-x-auto pb-1 sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-3 sm:gap-3 sm:overflow-visible sm:pb-0 xl:grid-cols-6"
    >
      {CARDS.map((card) => (
        <CountCard
          key={card.view}
          label={localize(card.labelKey)}
          value={counts[card.view]}
          icon={card.icon}
          tint={card.tint}
          iconClassName={card.iconClassName}
          pressed={view === card.view}
          loading={loading}
          onClick={() => onChange(view === card.view ? 'all' : card.view)}
        />
      ))}
    </div>
  );
}
