import type { TTarsNotificationLog, TTarsNotificationDispatch } from 'librechat-data-provider';
import {
  groupCount,
  rangeStart,
  sourceText,
  groupStatus,
  dispatchState,
  deliveryDetail,
} from '../helpers';

const dispatch = (overrides: Partial<TTarsNotificationDispatch>): TTarsNotificationDispatch => ({
  id: 'd1',
  event_code: 'schedule.finished',
  event_name: '排程執行完成',
  source_type: 'dataset_schedule',
  source_id: 's1',
  outcome: 'failed',
  title: '每日同步失敗',
  payload: {},
  context: null,
  status: 'done',
  status_message: null,
  wait_until: null,
  sent_count: 0,
  failed_count: 0,
  created_at: null,
  updated_at: null,
  completed_at: null,
  ...overrides,
});

const log = (detail: TTarsNotificationLog['response_detail']): TTarsNotificationLog => ({
  id: 'l1',
  dispatch_id: 'd1',
  event_code: 'schedule.finished',
  rule_ids: [],
  channel_id: null,
  channel_type: 'teams',
  recipient: 'IT 維運頻道',
  recipient_name: null,
  recipient_user_id: null,
  subject: null,
  status: 'sent',
  error_message: null,
  response_detail: detail,
  attempt_count: 1,
  is_test: false,
  created_at: null,
  created_by: null,
  sent_at: null,
  updated_at: null,
});

describe('notification record helpers', () => {
  it('reads a finished notification by how many deliveries got through', () => {
    expect(dispatchState(dispatch({ sent_count: 2 })).labelKey).toBe(
      'com_ui_tars_notif_dispatch_done',
    );
    expect(dispatchState(dispatch({ sent_count: 1, failed_count: 1 })).tone).toBe('warning');
    expect(dispatchState(dispatch({ failed_count: 2 })).labelKey).toBe(
      'com_ui_tars_notif_dispatch_failed',
    );
    expect(dispatchState(dispatch({ status: 'waiting', failed_count: 1 })).labelKey).toBe(
      'com_ui_tars_notif_dispatch_waiting',
    );
  });

  it('turns a status card into the statuses it covers and adds up their counts', () => {
    const summary = { waiting: 1, pending: 2, sending: 3, done: 4, skipped: 5 };
    expect(groupStatus('all')).toBeUndefined();
    expect(groupStatus('sending')).toBe('pending,sending');
    expect(groupCount(summary, 'sending')).toBe(5);
    expect(groupCount(summary, 'all')).toBe(15);
    expect(groupCount(undefined, 'done')).toBe(0);
  });

  it('starts a range on the first day it covers, counting today', () => {
    const today = new Date(2026, 11, 9, 15, 30);
    expect(rangeStart('7', today)).toBe('2026-12-03');
    expect(rangeStart('30', today)).toBe('2026-11-10');
    expect(rangeStart('all', today)).toBeUndefined();
  });

  it('names the source from the payload, skipping what is missing', () => {
    expect(
      sourceText(dispatch({ payload: { source_type_label: '排程', source_name: '每日同步' } })),
    ).toBe('排程：每日同步');
    expect(sourceText(dispatch({ payload: { source_name: '每日同步' } }))).toBe('每日同步');
  });

  it('lists what the server answered and the Teams run id, whatever the header case', () => {
    const { facts, hint } = deliveryDetail(
      log({
        status_code: 202,
        elapsed_ms: 812,
        headers: { 'X-MS-Workflow-Run-Id': 'run-1' },
        body: { ignored: true },
      }),
    );
    expect(facts.map((fact) => [fact.key, fact.value])).toEqual([
      ['status_code', '202'],
      ['elapsed_ms', '812'],
      ['run_id', 'run-1'],
    ]);
    expect(hint).toBeNull();
    expect(deliveryDetail(log({ hint: '檢查網址', code: 'http_404' })).hint).toBe('檢查網址');
    expect(deliveryDetail(log(null)).facts).toEqual([]);
  });
});
