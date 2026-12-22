import {
  Code,
  Globe,
  Loader,
  Server,
  Unlink,
  CircleX,
  CircleHelp,
  CircleCheck,
  CirclePause,
  CalendarCheck,
  TriangleAlert,
} from 'lucide-react';
import type { TTarsSchedule } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { Localize } from '../Knowledge/Detail/helpers';
import type { TranslationKeys } from '~/hooks';

/** What a schedule is doing now, as the list reads it. */
export type ScheduleState = 'running' | 'active' | 'stopped' | 'orphan';

export interface StateMeta {
  labelKey: TranslationKeys;
  icon: LucideIcon;
  tone: 'success' | 'info' | 'surface' | 'warning';
}

const STATE_META: Record<ScheduleState, StateMeta> = {
  active: { labelKey: 'com_ui_tars_sched_state_active', icon: CalendarCheck, tone: 'success' },
  running: { labelKey: 'com_ui_tars_sched_status_running', icon: Loader, tone: 'info' },
  stopped: { labelKey: 'com_ui_tars_sched_status_stopped', icon: CirclePause, tone: 'surface' },
  orphan: { labelKey: 'com_ui_tars_sched_state_orphan', icon: Unlink, tone: 'warning' },
};

export const stateMeta = (state: ScheduleState): StateMeta => STATE_META[state];

/**
 * How the last run ended. pwc_tars sends the stored outcome as `result_status`
 * because it rewrites `last_status` to `stopped` once `end_time` has passed;
 * `warning` is a run that finished with notices or was skipped.
 */
export type ScheduleResult = 'success' | 'warning' | 'failed' | 'running';

export interface ResultMeta {
  labelKey: TranslationKeys;
  icon: LucideIcon;
  className: string;
}

const RESULT_META: Record<ScheduleResult, ResultMeta> = {
  success: {
    labelKey: 'com_ui_tars_sched_status_success',
    icon: CircleCheck,
    className: 'text-status-success',
  },
  warning: {
    labelKey: 'com_ui_tars_sched_status_warning',
    icon: TriangleAlert,
    className: 'text-status-warning',
  },
  failed: {
    labelKey: 'com_ui_tars_sched_status_failed',
    icon: CircleX,
    className: 'text-status-error',
  },
  running: {
    labelKey: 'com_ui_tars_sched_status_running',
    icon: Loader,
    className: 'text-status-info',
  },
};

export const lastResult = (schedule: TTarsSchedule): ScheduleResult | null => {
  const status = schedule.result_status ?? schedule.last_status;
  return status != null && status in RESULT_META ? (status as ScheduleResult) : null;
};

export const resultMeta = (result: ScheduleResult): ResultMeta => RESULT_META[result];

export const isRunning = (schedule: TTarsSchedule): boolean => schedule.last_status === 'running';
export const isStopped = (schedule: TTarsSchedule): boolean => schedule.last_status === 'stopped';

/**
 * The names pwc_tars puts on a schedule whose dataset no longer exists, the only
 * sign of it the listing gives.
 */
const MISSING_DATASET_NAMES = new Set(['未知網站', '未知文檔群組', '未知API', '未知來源']);

/**
 * A schedule whose source is gone: its website or API dataset was deleted, or
 * the document-group import it belonged to was removed (no import points at it
 * any more, which pwc_tars reports as an `association_id` of `null`). pwc_tars
 * keeps such a schedule, but it has nothing left to refresh.
 */
export const isOrphan = (schedule: TTarsSchedule): boolean =>
  MISSING_DATASET_NAMES.has(schedule.dataset_name) ||
  (schedule.dataset_type === 'file_system' && schedule.association_id === null);

export const scheduleState = (schedule: TTarsSchedule): ScheduleState => {
  if (isOrphan(schedule)) {
    return 'orphan';
  }
  if (isRunning(schedule)) {
    return 'running';
  }
  return isStopped(schedule) ? 'stopped' : 'active';
};

const STATE_ORDER: Record<ScheduleState, number> = { running: 0, active: 1, stopped: 2, orphan: 3 };

const timeOf = (value: string | null | undefined): number | null => {
  const time = Date.parse(value ?? '');
  return Number.isNaN(time) ? null : time;
};

/** Earlier first with `direction` 1, later first with -1; a missing time always last. */
const byTime = (a: number | null, b: number | null, direction: 1 | -1): number => {
  if (a === b) {
    return 0;
  }
  if (a == null) {
    return 1;
  }
  if (b == null) {
    return -1;
  }
  return (a - b) * direction;
};

/**
 * What needs attention first: running and active schedules by when they run
 * next, then stopped ones and those whose source is gone, most recently run
 * first.
 */
export const sortSchedules = (schedules: TTarsSchedule[]): TTarsSchedule[] =>
  schedules
    .map((schedule) => ({
      schedule,
      order: STATE_ORDER[scheduleState(schedule)],
      next: timeOf(schedule.next_execute_time),
      last: timeOf(schedule.last_execute_time),
    }))
    .sort(
      (a, b) =>
        a.order - b.order ||
        (a.order <= STATE_ORDER.active ? byTime(a.next, b.next, 1) : 0) ||
        byTime(a.last, b.last, -1),
    )
    .map((entry) => entry.schedule);

/** The slices of the list the summary cards count and narrow to. */
export const SCHEDULE_VIEWS = ['all', 'active', 'soon', 'failed', 'stopped', 'orphan'] as const;
export type ScheduleView = (typeof SCHEDULE_VIEWS)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

/** Which slices one schedule falls in; `all` always, the others as they apply. */
const viewsOf = (schedule: TTarsSchedule, now: number): ScheduleView[] => {
  const state = scheduleState(schedule);
  const views: ScheduleView[] = ['all'];
  if (state === 'active' || state === 'running') {
    views.push('active');
    const next = timeOf(schedule.next_execute_time);
    if (next != null && next >= now && next - now <= DAY_MS) {
      views.push('soon');
    }
  }
  if (state === 'stopped' || state === 'orphan') {
    views.push(state);
  }
  if (lastResult(schedule) === 'failed') {
    views.push('failed');
  }
  return views;
};

export const inView = (schedule: TTarsSchedule, view: ScheduleView, now: number): boolean =>
  view === 'all' || viewsOf(schedule, now).includes(view);

/** How many schedules each slice holds, in one pass. */
export const countViews = (
  schedules: TTarsSchedule[],
  now: number,
): Record<ScheduleView, number> => {
  const counts = Object.fromEntries(SCHEDULE_VIEWS.map((view) => [view, 0])) as Record<
    ScheduleView,
    number
  >;
  for (const schedule of schedules) {
    for (const view of viewsOf(schedule, now)) {
      counts[view] += 1;
    }
  }
  return counts;
};

/**
 * pwc_tars appends the import's folder to a document group's name
 * (`群組（/folder）`); the list shows the folder on its own line instead.
 */
export const sourceName = (schedule: TTarsSchedule): string => {
  const folder = schedule.directory_path;
  const suffix = folder != null && folder !== '' ? `（${folder}）` : '';
  return suffix !== '' && schedule.dataset_name.endsWith(suffix)
    ? schedule.dataset_name.slice(0, -suffix.length)
    : schedule.dataset_name;
};

/** The codes pwc_tars writes in place of a sentence. */
const MESSAGE_KEYS: Record<string, TranslationKeys> = {
  stop_scheduled_job: 'com_ui_tars_sched_msg_stopped',
};

/**
 * The last message as a sentence. pwc_tars stores a few as codes and prefixes
 * a website's crawl failure with its category (`timeout: 網站回應逾時…`), the
 * sentence after it already written for people.
 */
export const scheduleMessage = (localize: Localize, message: string | null): string | null => {
  const text = message?.trim() ?? '';
  if (text === '') {
    return null;
  }
  const key = MESSAGE_KEYS[text];
  if (key != null) {
    return localize(key);
  }
  const reason = /^[a-z_]+: ([\s\S]+)$/.exec(text);
  return reason != null ? reason[1] : text;
};

/** A run's length from pwc_tars's seconds, to the second under an hour and the minute above. */
/**
 * Who created the schedule. pwc_tars sends `null` for an account deleted since; an older
 * pwc_tars sends no name at all, which shows as nothing rather than as deleted.
 */
export const creatorText = (
  localize: Localize,
  schedule: Pick<TTarsSchedule, 'created_by' | 'created_by_name'>,
): string | null => {
  if (schedule.created_by_name != null && schedule.created_by_name !== '') {
    return schedule.created_by_name;
  }
  if (
    schedule.created_by_name === null &&
    schedule.created_by != null &&
    schedule.created_by !== ''
  ) {
    return localize('com_ui_tars_sched_creator_deleted');
  }
  return null;
};

export const durationText = (localize: Localize, seconds: number | null): string | null => {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) {
    return null;
  }
  const total = Math.round(seconds);
  if (total < 60) {
    return localize('com_ui_tars_sched_duration_seconds', { 0: String(total) });
  }
  if (total < 3600) {
    return localize('com_ui_tars_sched_duration_minutes', {
      0: String(Math.floor(total / 60)),
      1: String(total % 60),
    });
  }
  return localize('com_ui_tars_sched_duration_hours', {
    0: String(Math.floor(total / 3600)),
    1: String(Math.floor((total % 3600) / 60)),
  });
};

/** Only document-group schedules carry the sync-all flag. */
export const hasSyncAll = (schedule: TTarsSchedule): boolean =>
  schedule.dataset_type === 'file_system';

const DATASET_TYPE_KEYS: Record<string, TranslationKeys> = {
  website: 'com_ui_tars_kb_stat_websites',
  file_system: 'com_ui_tars_kb_stat_file_systems',
  api: 'com_ui_tars_kb_stat_apis',
};

export const datasetTypeKey = (type: string): TranslationKeys | null =>
  DATASET_TYPE_KEYS[type] ?? null;

/** The same icons the knowledge-base list counts each kind with. */
const DATASET_TYPE_ICONS: Record<string, LucideIcon> = {
  website: Globe,
  file_system: Server,
  api: Code,
};

export const datasetTypeIcon = (type: string): LucideIcon => DATASET_TYPE_ICONS[type] ?? CircleHelp;

export const FREQUENCY_UNITS = ['minute', 'hour', 'day', 'week', 'month'] as const;
export type FrequencyUnit = (typeof FREQUENCY_UNITS)[number];

const UNIT_KEYS: Record<string, TranslationKeys> = {
  minute: 'com_ui_tars_sched_unit_minute',
  hour: 'com_ui_tars_sched_unit_hour',
  day: 'com_ui_tars_sched_unit_day',
  week: 'com_ui_tars_sched_unit_week',
  month: 'com_ui_tars_sched_unit_month',
};

export const unitKey = (unit: string): TranslationKeys | null => UNIT_KEYS[unit] ?? null;

/** A cadence of one unit reads as a word of its own: 每天, not 每 1 天. */
const SINGLE_UNIT_KEYS: Record<string, TranslationKeys> = {
  hour: 'com_ui_tars_sched_hourly',
  day: 'com_ui_tars_sched_daily',
  week: 'com_ui_tars_sched_weekly',
  month: 'com_ui_tars_sched_monthly',
};

export const cadenceText = (localize: Localize, frequency: number, unit: string): string => {
  const single = frequency === 1 ? SINGLE_UNIT_KEYS[unit] : undefined;
  if (single != null) {
    return localize(single);
  }
  const key = unitKey(unit);
  return localize('com_ui_tars_sched_every', {
    0: String(frequency),
    1: key != null ? localize(key) : unit,
  });
};

/**
 * pwc_tars stores these as `YYYY-MM-DDTHH:MM:SS` with no zone, while a
 * `datetime-local` input wants `YYYY-MM-DDTHH:MM`. Trimming beats parsing:
 * feeding the string through `Date` would shift it by the viewer's offset.
 */
export const toLocalInput = (value: string | null | undefined): string =>
  value == null ? '' : value.slice(0, 16);

const pad = (part: number) => String(part).padStart(2, '0');

/** A date as the `YYYY-MM-DDTHH:MM` a `datetime-local` input holds, in the viewer's own time. */
export const formatLocalInput = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;

/** One hour from now, rounded to the minute — a sane default start. */
export const defaultStart = (): string => {
  const start = new Date(Date.now() + 60 * 60 * 1000);
  start.setSeconds(0, 0);
  return formatLocalInput(start);
};

/** A month after `value`, for an end time switched on with nothing typed yet. */
export const monthAfter = (value: string): string => {
  const date = new Date(value === '' ? Date.now() : value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  date.setMonth(date.getMonth() + 1);
  return formatLocalInput(date);
};

/** A `datetime-local` value for reading, to the minute. */
export const formatLocalDisplay = (value: string, locale: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
};
