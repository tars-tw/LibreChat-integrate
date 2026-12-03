import { useMemo, useState } from 'react';
import { Checkbox } from '@librechat/client';
import type { TTarsSchedule } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import type { TranslationKeys } from '~/hooks';
import {
  sourceName,
  lastResult,
  resultMeta,
  cadenceText,
  sortSchedules,
  scheduleState,
  datasetTypeKey,
  datasetTypeIcon,
} from './helpers';
import Pagination, { usePagination } from '../Knowledge/Pagination';
import { relativeTime, shortDateTime } from '../Audit/helpers';
import { formatDateTime } from '../Users/helpers';
import ScheduleStatusBadge from './StatusBadge';
import { useLocalize } from '~/hooks';
import RowActions from './RowActions';
import BulkBar from './Bulk';
import { cn } from '~/utils';

/** The list's columns once it is wide enough; below that each schedule is a card. */
const WIDE_GRID =
  '@4xl:grid @4xl:grid-cols-[2.5rem_minmax(15rem,2.4fr)_minmax(5.5rem,0.6fr)_8rem_minmax(8rem,1fr)_minmax(8rem,1fr)_11rem] @4xl:items-center';
const CELL = '@4xl:order-none @4xl:px-3 @4xl:py-2.5';

const HEADERS: TranslationKeys[] = [
  'com_ui_tars_sched_source',
  'com_ui_tars_sched_cadence',
  'com_ui_tars_sched_state',
  'com_ui_tars_sched_last_run',
  'com_ui_tars_sched_next_run',
];

/** A value with its name above it on a card; the column header names it once the list is wide. */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-[7rem]">
      <span className="text-text-tertiary block text-xs @4xl:hidden">{label}</span>
      {children}
    </div>
  );
}

/** A time to the minute, how far it is from now underneath, and the full time on hover. */
function When({
  value,
  locale,
  now,
  future = false,
}: {
  value: string;
  locale: string;
  now: Date;
  future?: boolean;
}) {
  const ago = relativeTime(value, locale, now.getTime(), future);
  return (
    <time dateTime={value} title={formatDateTime(value, locale)} className="block">
      <span className="text-text-primary block tabular-nums">
        {shortDateTime(value, locale, now)}
      </span>
      {ago !== '' && <span className="text-text-secondary block text-xs">{ago}</span>}
    </time>
  );
}

/**
 * The schedule list, shared by the standalone page and a knowledge base's own
 * schedules tab.
 *
 * Six columns that fit beside the side menu without scrolling sideways, cards
 * when the space is narrower. The cells follow the columns in the markup; on a
 * card `order` moves the status up beside the name and breaks the line after it. A row opens the schedule; its most likely action
 * sits on the row itself. Rows are ordered by what needs attention: running and
 * active ones by their next run, then stopped ones and those whose source is gone.
 */
export default function ScheduleTable({
  schedules,
  locale,
  showKnowledgeBase,
  onSelect,
}: {
  schedules: TTarsSchedule[];
  locale: string;
  /** Names each row's knowledge base, for a list that spans more than one. */
  showKnowledgeBase?: boolean;
  onSelect: (schedule: TTarsSchedule) => void;
}) {
  const localize = useLocalize();
  const sorted = useMemo(() => sortSchedules(schedules), [schedules]);
  const paged = usePagination(sorted);
  const now = new Date();

  /** Picked ids; read through the list, so a row filtered away or deleted drops out by itself. */
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const { selectable, selected } = useMemo(() => {
    const open: TTarsSchedule[] = [];
    const chosen: TTarsSchedule[] = [];
    for (const schedule of sorted) {
      if (scheduleState(schedule) === 'running') {
        continue;
      }
      open.push(schedule);
      if (picked.has(schedule.id)) {
        chosen.push(schedule);
      }
    }
    return { selectable: open, selected: chosen };
  }, [sorted, picked]);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });

  const subtitle = (schedule: TTarsSchedule) => {
    const typeKey = datasetTypeKey(schedule.dataset_type);
    return [
      showKnowledgeBase === true ? schedule.knowledge_base_name : null,
      typeKey != null ? localize(typeKey) : schedule.dataset_type,
      schedule.directory_path,
    ]
      .filter((part) => part != null && part !== '')
      .join(' · ');
  };

  const lastRun = (schedule: TTarsSchedule) => {
    if (schedule.last_execute_time == null) {
      return (
        <span className="text-text-tertiary">{localize('com_ui_tars_sched_status_idle')}</span>
      );
    }
    const result = lastResult(schedule);
    if (result == null) {
      return <When value={schedule.last_execute_time} locale={locale} now={now} />;
    }
    const meta = resultMeta(result);
    const Icon = meta.icon;
    const ago = relativeTime(schedule.last_execute_time, locale, now.getTime());
    return (
      <div title={formatDateTime(schedule.last_execute_time, locale)}>
        <span className="text-text-primary flex items-center gap-1.5">
          <Icon
            className={cn(
              'size-3.5 shrink-0',
              meta.className,
              result === 'running' && 'animate-spin motion-reduce:animate-none',
            )}
            aria-hidden
          />
          {localize(meta.labelKey)}
        </span>
        <span className="text-text-secondary block text-xs tabular-nums">
          {ago !== '' ? ago : shortDateTime(schedule.last_execute_time, locale, now)}
        </span>
      </div>
    );
  };

  const nextRun = (schedule: TTarsSchedule) => {
    const state = scheduleState(schedule);
    if (state === 'stopped' || state === 'orphan' || schedule.next_execute_time == null) {
      return <span className="text-text-tertiary">—</span>;
    }
    return <When value={schedule.next_execute_time} locale={locale} now={now} future />;
  };

  return (
    <div className="space-y-3">
      <BulkBar
        selectable={selectable.length}
        selected={selected}
        onSelectAll={() => setPicked(new Set(selectable.map((schedule) => schedule.id)))}
        onClear={() => setPicked(new Set())}
      />

      <div className="@container">
        <div className="border-border-light overflow-hidden rounded-lg border">
          <div
            aria-hidden="true"
            className={cn(
              'bg-surface-secondary text-text-secondary border-border-light hidden border-b text-sm font-medium',
              WIDE_GRID,
            )}
          >
            <span />
            {HEADERS.map((key) => (
              <span key={key} className="px-3 py-2 whitespace-nowrap">
                {localize(key)}
              </span>
            ))}
            <span className="px-3 py-2 text-right whitespace-nowrap">
              {localize('com_ui_actions')}
            </span>
          </div>

          <ul aria-label={localize('com_ui_tars_sched_list')}>
            {paged.rows.map((schedule) => {
              const Icon = datasetTypeIcon(schedule.dataset_type);
              const name = sourceName(schedule);
              const detail = subtitle(schedule);
              const running = scheduleState(schedule) === 'running';
              return (
                <li key={schedule.id} className="border-border-light border-t first:border-t-0">
                  <div
                    onClick={() => {
                      if (window.getSelection()?.isCollapsed === false) {
                        return;
                      }
                      onSelect(schedule);
                    }}
                    className={cn(
                      'hover:bg-surface-hover flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-3 px-3 py-3 text-sm @4xl:gap-0 @4xl:p-0',
                      WIDE_GRID,
                      picked.has(schedule.id) && !running && 'bg-surface-secondary',
                    )}
                  >
                    <div
                      className={cn('order-1 flex items-center @4xl:justify-center', CELL)}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <Checkbox
                        checked={picked.has(schedule.id) && !running}
                        disabled={running}
                        onCheckedChange={() => toggle(schedule.id)}
                        aria-label={localize('com_ui_tars_kb_ds_select_item', { 0: name })}
                        title={running ? localize('com_ui_tars_sched_running_note') : undefined}
                      />
                    </div>

                    <div className={cn('order-1 flex min-w-0 flex-1 items-center gap-3', CELL)}>
                      <span
                        className="bg-surface-secondary text-text-secondary flex size-8 shrink-0 items-center justify-center rounded-md"
                        aria-hidden
                      >
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          onClick={(event) => {
                            event.stopPropagation();
                            onSelect(schedule);
                          }}
                          title={name}
                          className="text-text-primary focus-visible:ring-focus-control block max-w-full truncate rounded-sm text-left font-medium underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none"
                        >
                          {name}
                        </button>
                        <span className="text-text-secondary block truncate text-xs" title={detail}>
                          {detail}
                        </span>
                      </div>
                    </div>

                    <div className={cn('order-4', CELL)}>
                      <Field label={localize('com_ui_tars_sched_cadence')}>
                        <span className="text-text-primary whitespace-nowrap">
                          {cadenceText(localize, schedule.frequency, schedule.frequency_unit)}
                        </span>
                      </Field>
                    </div>

                    <div className={cn('order-2', CELL)}>
                      <ScheduleStatusBadge schedule={schedule} />
                    </div>

                    <span className="order-3 basis-full @4xl:hidden" aria-hidden />

                    <div className={cn('order-5', CELL)}>
                      <Field label={localize('com_ui_tars_sched_last_run')}>
                        {lastRun(schedule)}
                      </Field>
                    </div>

                    <div className={cn('order-6', CELL)}>
                      <Field label={localize('com_ui_tars_sched_next_run')}>
                        {nextRun(schedule)}
                      </Field>
                    </div>

                    <div className={cn('order-7 ml-auto', CELL)}>
                      <RowActions schedule={schedule} onOpen={() => onSelect(schedule)} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <Pagination state={paged} />
    </div>
  );
}
