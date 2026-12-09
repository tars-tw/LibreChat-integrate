import type {
  TTarsJsonField,
  TTarsNotificationLog,
  TTarsNotificationDispatch,
  TTarsNotificationLogStatus,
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

/**
 * How one notification ended, as the list shows it: a finished one that reached only
 * some of its recipients reads as partly failed, one that reached none as failed.
 */
export function dispatchState(dispatch: TTarsNotificationDispatch): Status {
  if (dispatch.status === 'done' && dispatch.failed_count > 0) {
    return dispatch.sent_count > 0
      ? { labelKey: 'com_ui_tars_notif_dispatch_partial', tone: 'warning' }
      : { labelKey: 'com_ui_tars_notif_dispatch_failed', tone: 'error' };
  }
  return DISPATCH_STATUSES[dispatch.status] ?? DISPATCH_STATUSES.pending;
}

/** The status cards over the notification list; one card can cover several statuses. */
export type DispatchGroup = 'all' | 'waiting' | 'sending' | 'done' | 'skipped';

export const DISPATCH_GROUPS: {
  value: Exclude<DispatchGroup, 'all'>;
  labelKey: TranslationKeys;
  tone: ChipTone;
  statuses: TTarsNotificationDispatchStatus[];
}[] = [
  {
    value: 'waiting',
    labelKey: 'com_ui_tars_notif_dispatch_waiting',
    tone: 'info',
    statuses: ['waiting'],
  },
  {
    value: 'sending',
    labelKey: 'com_ui_tars_notif_dispatch_sending',
    tone: 'warning',
    statuses: ['pending', 'sending'],
  },
  {
    value: 'done',
    labelKey: 'com_ui_tars_notif_dispatch_done',
    tone: 'success',
    statuses: ['done'],
  },
  {
    value: 'skipped',
    labelKey: 'com_ui_tars_notif_dispatch_skipped',
    tone: 'neutral',
    statuses: ['skipped'],
  },
];

/** The `status` pwc_tars reads for a card: its statuses comma-separated, none for all. */
export function groupStatus(group: DispatchGroup): string | undefined {
  return DISPATCH_GROUPS.find((entry) => entry.value === group)?.statuses.join(',');
}

/** How many a card counts, from pwc_tars's per-status summary; all adds every status up. */
export function groupCount(
  summary: Partial<Record<TTarsNotificationDispatchStatus, number>> | undefined,
  group: DispatchGroup,
): number {
  const statuses =
    group === 'all'
      ? (Object.keys(DISPATCH_STATUSES) as TTarsNotificationDispatchStatus[])
      : (DISPATCH_GROUPS.find((entry) => entry.value === group)?.statuses ?? []);
  return statuses.reduce((sum, status) => sum + (summary?.[status] ?? 0), 0);
}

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
