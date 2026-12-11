import type {
  TTarsJsonField,
  TTarsNotificationLog,
  TTarsNotificationDispatch,
  TTarsNotificationLogStatus,
  TTarsNotificationChannelType,
  TTarsNotificationRecordFilter,
  TTarsNotificationDispatchState,
  TTarsNotificationEventCounts,
  TTarsNotificationChannelCounts,
  TTarsNotificationDispatchStatus,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import type { ChipTone } from '../helpers';
import { toDateValue } from '../../Users/helpers';

type Status = { labelKey: TranslationKeys; tone: ChipTone };

export const DISPATCH_STATUSES: Record<TTarsNotificationDispatchStatus, Status> = {
  waiting: { labelKey: 'com_ui_tars_notif_dispatch_waiting', tone: 'info' },
  pending: { labelKey: 'com_ui_tars_notif_dispatch_pending', tone: 'info' },
  sending: { labelKey: 'com_ui_tars_notif_dispatch_sending', tone: 'info' },
  done: { labelKey: 'com_ui_tars_notif_dispatch_done', tone: 'success' },
  skipped: { labelKey: 'com_ui_tars_notif_dispatch_skipped', tone: 'neutral' },
};

export const LOG_STATUSES: Record<TTarsNotificationLogStatus, Status> = {
  pending: { labelKey: 'com_ui_tars_notif_log_pending', tone: 'info' },
  sent: { labelKey: 'com_ui_tars_notif_log_sent', tone: 'success' },
  failed: { labelKey: 'com_ui_tars_notif_log_failed', tone: 'error' },
  skipped: { labelKey: 'com_ui_tars_notif_log_skipped', tone: 'neutral' },
};

const ACTIVE_STATUSES = new Set<TTarsNotificationDispatchStatus>(['waiting', 'pending', 'sending']);

/** pwc_tars's grouping (`list_dispatches` `state`), for a record that comes without it: the detail. */
export function sendingState(dispatch: TTarsNotificationDispatch): TTarsNotificationDispatchState {
  if (dispatch.state != null) {
    return dispatch.state;
  }
  if (ACTIVE_STATUSES.has(dispatch.status)) {
    return 'active';
  }
  if (dispatch.status === 'done' && dispatch.failed_count > 0) {
    return 'failed';
  }
  return dispatch.status === 'done' && dispatch.sent_count > 0 ? 'sent' : 'skipped';
}

/**
 * How one notification's sending went, in words: still going (waiting or sending), reached
 * everyone, partly or wholly failed, or skipped. `sent` is what reached someone, through the
 * channel filtered on when there is one.
 */
export function dispatchState(
  dispatch: TTarsNotificationDispatch,
  sent: number = dispatch.sent_count,
): Status {
  switch (sendingState(dispatch)) {
    case 'active':
      return DISPATCH_STATUSES[dispatch.status] ?? DISPATCH_STATUSES.pending;
    case 'failed':
      return sent > 0
        ? { labelKey: 'com_ui_tars_notif_dispatch_partial', tone: 'warning' }
        : { labelKey: 'com_ui_tars_notif_dispatch_failed', tone: 'error' };
    case 'sent':
      return { labelKey: 'com_ui_tars_notif_sending_sent', tone: 'success' };
    default:
      return DISPATCH_STATUSES.skipped;
  }
}

/** The status cards over the notification list, after 全部. */
export const SENDING_STATES: {
  value: TTarsNotificationDispatchState;
  labelKey: TranslationKeys;
  tone: ChipTone;
}[] = [
  { value: 'sent', labelKey: 'com_ui_tars_notif_sending_sent', tone: 'success' },
  { value: 'failed', labelKey: 'com_ui_tars_notif_sending_failed', tone: 'error' },
  { value: 'skipped', labelKey: 'com_ui_tars_notif_sending_skipped', tone: 'neutral' },
  { value: 'active', labelKey: 'com_ui_tars_notif_sending_active', tone: 'info' },
];

/** 通知方式: everything, one channel type, or one Teams destination (`teams:<id>`). */
export type ChannelFilter = 'all' | TTarsNotificationChannelType | `teams:${string}`;

const TEAMS_PREFIX = 'teams:';

export const teamsFilter = (channelId: string): ChannelFilter => `${TEAMS_PREFIX}${channelId}`;

/** The `channel_type` / `channel_id` pwc_tars reads for a 通知方式 choice. */
export function channelQuery(
  filter: ChannelFilter,
): Pick<TTarsNotificationRecordFilter, 'channel_type' | 'channel_id'> {
  if (filter === 'all') {
    return {};
  }
  if (filter.startsWith(TEAMS_PREFIX)) {
    return { channel_type: 'teams', channel_id: filter.slice(TEAMS_PREFIX.length) };
  }
  return { channel_type: filter as TTarsNotificationChannelType };
}

/**
 * One channel's deliveries as a row shows them: how many it was meant to reach (skipped ones
 * aside) and the tone of how that went.
 */
export function channelTally(counts: TTarsNotificationChannelCounts): {
  reached: number;
  tone: ChipTone;
} {
  const reached = counts.sent + counts.failed + counts.pending;
  if (counts.failed > 0) {
    return { reached, tone: 'error' };
  }
  if (reached === 0) {
    return { reached, tone: 'neutral' };
  }
  return { reached, tone: counts.pending > 0 ? 'info' : 'success' };
}

/** A state's word in a list row, colored by tone. */
export const TONE_TEXT: Record<ChipTone, string> = {
  success: 'text-status-success',
  error: 'text-status-error',
  warning: 'text-status-warning',
  info: 'text-status-info',
  neutral: 'text-text-tertiary',
};

/** A card's square behind the icon and the icon's color, by tone. */
export const TONE_TINTS: Record<ChipTone, readonly [string, string]> = {
  info: ['bg-status-info-subtle', 'text-status-info'],
  success: ['bg-status-success-subtle', 'text-status-success'],
  warning: ['bg-status-warning-subtle', 'text-status-warning'],
  error: ['bg-status-error-subtle', 'text-status-error'],
  neutral: ['bg-surface-tertiary', 'text-text-secondary'],
};

/** What raised the notification, as its payload names it: 「排程：每日同步」. */
export function sourceText(dispatch: TTarsNotificationDispatch): string {
  return [dispatch.payload.source_type_label, dispatch.payload.source_name]
    .filter((part) => typeof part === 'string' && part !== '')
    .join('：');
}

export type RecordRange = '7' | '30' | '90' | 'all';

/** The filters both record lists share, kept by the tab so switching lists keeps them. */
export type RecordFilters = { event: string; channel: ChannelFilter; range: RecordRange };

export type LogStatusFilter = 'all' | TTarsNotificationLogStatus;
export type LogKindFilter = 'all' | 'live' | 'test';

/**
 * A summary card's way into the tab: 收件明細 of live sends with one status over its period.
 * `nonce` tells two clicks on the same card apart, so each one opens the tab afresh.
 */
export type RecordJump = { status: TTarsNotificationLogStatus; range: RecordRange; nonce: number };

/** What the tab hands either list: the shared filters, and where to report the event counts. */
export type RecordListProps = {
  filters: RecordFilters;
  onFilters: (patch: Partial<RecordFilters>) => void;
  onCounts: (counts: TTarsNotificationEventCounts | undefined) => void;
  onOpen: (dispatchId: string) => void;
};

export const RECORD_RANGES: { value: RecordRange; labelKey: TranslationKeys }[] = [
  { value: '7', labelKey: 'com_ui_tars_notif_range_7' },
  { value: '30', labelKey: 'com_ui_tars_notif_range_30' },
  { value: '90', labelKey: 'com_ui_tars_notif_range_90' },
  { value: 'all', labelKey: 'com_ui_tars_notif_range_all' },
];

/** The first day a range covers, as the `start` pwc_tars reads (a Taipei date); none for all. */
export function rangeStart(range: RecordRange, today: Date = new Date()): string | undefined {
  if (range === 'all') {
    return undefined;
  }
  const start = new Date(today);
  start.setDate(today.getDate() - Number(range) + 1);
  return toDateValue(start);
}

const isRecord = (value: TTarsJsonField): value is { [key: string]: TTarsJsonField } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A scalar the page can print; objects and lists are left out. */
const printable = (value: TTarsJsonField | undefined): string | null =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : null;

export type DeliveryFact = { key: string; labelKey: TranslationKeys; value: string };

const DELIVERY_FACTS: { key: string; labelKey: TranslationKeys }[] = [
  { key: 'response', labelKey: 'com_ui_tars_notif_fact_response' },
  { key: 'message_id', labelKey: 'com_ui_tars_notif_info_message_id' },
  { key: 'status_code', labelKey: 'com_ui_tars_notif_info_status_code' },
  { key: 'code', labelKey: 'com_ui_tars_notif_fact_code' },
  { key: 'step', labelKey: 'com_ui_tars_notif_fact_step' },
  { key: 'elapsed_ms', labelKey: 'com_ui_tars_notif_fact_elapsed' },
];

/**
 * What the mail server or Teams answered for one delivery (SMTP reply and Message-ID,
 * or the HTTP status), plus pwc_tars's hint when it failed.
 */
export function deliveryDetail(log: TTarsNotificationLog): {
  facts: DeliveryFact[];
  hint: string | null;
} {
  const detail = isRecord(log.response_detail) ? log.response_detail : {};
  const facts = DELIVERY_FACTS.flatMap(({ key, labelKey }) => {
    const value = printable(detail[key]);
    return value == null || value === '' ? [] : [{ key, labelKey, value }];
  });
  const headers = detail.headers;
  const runKey = isRecord(headers)
    ? Object.keys(headers).find((key) => key.toLowerCase() === 'x-ms-workflow-run-id')
    : undefined;
  const runId = runKey != null && isRecord(headers) ? printable(headers[runKey]) : null;
  if (runId != null && runId !== '') {
    facts.push({ key: 'run_id', labelKey: 'com_ui_tars_notif_info_run_id', value: runId });
  }
  const hint = printable(detail.hint);
  return { facts, hint: hint != null && hint !== '' ? hint : null };
}

/** The payload fields worth a line in the record, in the template's own order. */
export function payloadRows(
  payload: Record<string, TTarsJsonField>,
): { key: string; value: string }[] {
  return Object.entries(payload).flatMap(([key, value]) => {
    if (Array.isArray(value)) {
      const items = value.map((item) => printable(item)).filter((item) => item != null);
      return items.length > 0 ? [{ key, value: items.join('、') }] : [];
    }
    const text = printable(value);
    return text == null || text === '' ? [] : [{ key, value: text }];
  });
}
