import type { TTarsNotificationLog, TTarsNotificationDispatch } from 'librechat-data-provider';
import {
  rangeStart,
  sourceText,
  teamsFilter,
  channelQuery,
  channelTally,
  sendingState,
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
      'com_ui_tars_notif_sending_sent',
    );
    expect(dispatchState(dispatch({ sent_count: 1, failed_count: 1 })).tone).toBe('warning');
    expect(dispatchState(dispatch({ failed_count: 2 })).labelKey).toBe(
      'com_ui_tars_notif_dispatch_failed',
    );
    expect(dispatchState(dispatch({ status: 'waiting', failed_count: 1 })).labelKey).toBe(
      'com_ui_tars_notif_dispatch_waiting',
    );
  });

  it('reads the state pwc_tars sends, else works it out from the status and counts', () => {
    expect(sendingState(dispatch({ state: 'failed', sent_count: 3 }))).toBe('failed');
    expect(sendingState(dispatch({ status: 'sending' }))).toBe('active');
    expect(sendingState(dispatch({ sent_count: 1, failed_count: 1 }))).toBe('failed');
    expect(sendingState(dispatch({ sent_count: 1 }))).toBe('sent');
    expect(sendingState(dispatch({}))).toBe('skipped');
  });

  it('judges a filtered notification by what reached people through that channel', () => {
    const partly = dispatch({ state: 'failed', sent_count: 2, failed_count: 1 });
    expect(dispatchState(partly).labelKey).toBe('com_ui_tars_notif_dispatch_partial');
    expect(dispatchState(partly, 0).labelKey).toBe('com_ui_tars_notif_dispatch_failed');
  });

  it('turns a 通知方式 choice into the query pwc_tars reads', () => {
    expect(channelQuery('all')).toEqual({});
    expect(channelQuery('email')).toEqual({ channel_type: 'email' });
    expect(channelQuery(teamsFilter('c1'))).toEqual({ channel_type: 'teams', channel_id: 'c1' });
  });

  it('tallies a channel against those it was meant to reach', () => {
    expect(channelTally({ sent: 2, failed: 1, skipped: 4, pending: 0 })).toEqual({
      reached: 3,
      tone: 'error',
    });
    expect(channelTally({ sent: 0, failed: 0, skipped: 2, pending: 0 })).toEqual({
      reached: 0,
      tone: 'neutral',
    });
    expect(channelTally({ sent: 1, failed: 0, skipped: 0, pending: 1 }).tone).toBe('info');
    expect(channelTally({ sent: 2, failed: 0, skipped: 0, pending: 0 }).tone).toBe('success');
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
