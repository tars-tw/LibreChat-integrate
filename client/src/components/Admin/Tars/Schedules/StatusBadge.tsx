import { Chip } from '@librechat/client';
import type { TTarsSchedule } from 'librechat-data-provider';
import { scheduleState, stateMeta } from './helpers';
import { useLocalize } from '~/hooks';

/** Whether a schedule is on, mid-run, stopped, or left behind by a removed source. */
export default function ScheduleStatusBadge({ schedule }: { schedule: TTarsSchedule }) {
  const localize = useLocalize();
  const state = scheduleState(schedule);
  const meta = stateMeta(state);
  const Icon = meta.icon;

  return (
    <Chip
      tone={meta.tone}
      className="whitespace-nowrap"
      title={state === 'orphan' ? localize('com_ui_tars_sched_state_orphan_hint') : undefined}
      leading={
        /* Running is the only state that is still changing, so it is the only one that
           animates — colour alone does not say "in progress". */
        <Icon
          className={`size-3.5 ${state === 'running' ? 'animate-spin motion-reduce:animate-none' : ''}`}
          aria-hidden
        />
      }
    >
      {localize(meta.labelKey)}
    </Chip>
  );
}
