import type {
  TTarsNotificationRule,
  TTarsScheduleNotification,
  TTarsNotificationRuleDefaults,
  TTarsScheduleNotificationOptions,
} from 'librechat-data-provider';
import {
  emailBlocker,
  teamsStillSends,
  deliveryBlockers,
  toNotificationValue,
  toNotificationInput,
  notificationChanged,
  notificationProblems,
} from '../form';

const settings = (rule: TTarsNotificationRule | null = null): TTarsScheduleNotification => ({
  schedule: {
    id: 's-1',
    name: 'HR 共用資料夾',
    knowledge_base_id: 'kb-1',
    knowledge_base_name: '人資規章',
    dataset_type: 'file-server',
    dataset_type_label: '文檔群組',
  },
  rule,
  event: {
    code: 'kb_schedule.finished',
    name: '知識庫排程執行結束',
    is_enabled: true,
    outcomes: [
      { value: 'success', label: '成功' },
      { value: 'warning', label: '警告' },
      { value: 'failed', label: '失敗' },
    ],
    dynamic_recipients: [
      { value: 'kb_managers', label: '知識庫管理者' },
      { value: 'schedule_creator', label: '排程建立者' },
    ],
  },
  notifications_enabled: true,
  email: { configured: true, is_enabled: true, verified: true },
  teams_channels: [{ id: 't-1', name: 'IT 維運', is_enabled: true, verified: true }],
  other_rules: [],
  can_add_external_email: false,
});

/** What pwc_tars suggests for a new schedule rule. */
const DEFAULTS: TTarsNotificationRuleDefaults = {
  outcomes: ['warning', 'failed'],
  notify_mode: 'on_change',
  send_email: true,
  recipients: [{ type: 'dynamic', id: 'schedule_creator' }],
  teams_channel_ids: [],
};

/** 新增排程: the same settings read by the knowledge base, before the schedule exists. */
const options = (): TTarsScheduleNotificationOptions => ({
  ...settings(),
  schedule: null,
  rule: null,
  defaults: DEFAULTS,
});

const rule: TTarsNotificationRule = {
  id: 'r-1',
  event_code: 'kb_schedule.finished',
  name: '排程：HR 共用資料夾',
  scope_type: 'schedule',
  scope_id: 's-1',
  outcomes: ['failed'],
  notify_mode: 'every',
  send_email: true,
  teams_channel_ids: ['t-1'],
  recipients: [
    { type: 'dynamic', id: 'kb_managers' },
    { type: 'email', value: 'ops@example.com' },
  ],
  template_id: null,
  is_enabled: true,
  created_at: null,
  created_by: 'admin',
  updated_at: null,
  updated_by: null,
  label: '排程：HR 共用資料夾',
  event_name: '知識庫排程執行結束',
  scope: { type: 'schedule', id: 's-1', name: 'HR 共用資料夾', missing: false },
  recipients_display: [
    { type: 'dynamic', id: 'kb_managers', name: '知識庫管理者', status: 'active' },
    { type: 'email', value: 'ops@example.com', name: 'ops@example.com', status: 'active' },
    { type: 'user', id: 'gone', name: null, status: 'missing' },
  ],
  teams_channels: [
    { id: 't-1', name: 'IT 維運', missing: false, is_enabled: true, verified: true },
  ],
};

describe('schedule notification form', () => {
  it('starts off with the suggested setup when pwc_tars sends no defaults', () => {
    const { value, dropped } = toNotificationValue(settings());
    expect(dropped).toBe(0);
    expect(value.enabled).toBe(false);
    expect(value.form).toMatchObject({
      outcomes: ['warning', 'failed'],
      notifyMode: 'on_change',
      sendEmail: true,
      dynamic: ['schedule_creator'],
      people: [],
      teams: [],
      scopeType: 'schedule',
      scopeId: null,
    });
    expect(toNotificationInput(value)).toEqual({ is_enabled: false });
  });

  it("starts from pwc_tars's defaults, leaving out what the settings no longer offer", () => {
    const { value } = toNotificationValue({
      ...settings(),
      defaults: {
        outcomes: ['failed'],
        notify_mode: 'every',
        send_email: false,
        recipients: [
          { type: 'dynamic', id: 'kb_managers' },
          { type: 'dynamic', id: 'retired' },
        ],
        teams_channel_ids: ['t-1', 'gone'],
      },
    });
    expect(value.enabled).toBe(false);
    expect(toNotificationInput({ ...value, enabled: true })).toEqual({
      is_enabled: true,
      outcomes: ['failed'],
      notify_mode: 'every',
      send_email: false,
      recipients: [{ type: 'dynamic', id: 'kb_managers' }],
      teams_channel_ids: ['t-1'],
    });
  });

  it('sends the suggested rule for a schedule about to be created', () => {
    const data = options();
    const { value, dropped } = toNotificationValue(data);
    expect(dropped).toBe(0);
    expect(value.enabled).toBe(false);
    const on = { ...value, enabled: true };
    expect(notificationProblems(on)).toEqual({});
    expect(toNotificationInput(on)).toEqual({ ...DEFAULTS, is_enabled: true });
    expect(notificationChanged(data, value, value)).toBe(false);
    expect(notificationChanged(data, value, on)).toBe(true);
  });

  it('reads an existing rule and leaves out people who no longer exist', () => {
    const { value, dropped } = toNotificationValue(settings(rule));
    expect(dropped).toBe(1);
    expect(value.enabled).toBe(true);
    expect(toNotificationInput(value)).toEqual({
      is_enabled: true,
      outcomes: ['failed'],
      notify_mode: 'every',
      send_email: true,
      recipients: [
        { type: 'dynamic', id: 'kb_managers' },
        { type: 'email', value: 'ops@example.com' },
      ],
      teams_channel_ids: ['t-1'],
    });
  });

  it('sends only the switch when turned off and checks nothing while off', () => {
    const { value } = toNotificationValue(settings(rule));
    const off = { ...value, enabled: false, form: { ...value.form, outcomes: [] } };
    expect(toNotificationInput(off)).toEqual({ is_enabled: false });
    expect(notificationProblems(off)).toEqual({});
    expect(notificationProblems({ ...off, enabled: true })).toHaveProperty('outcomes');
  });

  it('asks for a delivery when neither mail nor Teams is chosen', () => {
    const { value } = toNotificationValue(settings());
    const on = { enabled: true, form: { ...value.form, sendEmail: false } };
    expect(notificationProblems(on)).toHaveProperty('delivery');
    expect(notificationProblems({ ...on, form: { ...on.form, teams: ['t-1'] } })).toEqual({});
  });

  it('saves only when something would change', () => {
    const none = settings();
    const start = toNotificationValue(none).value;
    expect(notificationChanged(none, start, start)).toBe(false);
    expect(
      notificationChanged(none, start, { ...start, form: { ...start.form, teams: ['t-1'] } }),
    ).toBe(false);
    expect(notificationChanged(none, start, { ...start, enabled: true })).toBe(true);

    const existing = settings(rule);
    const saved = toNotificationValue(existing).value;
    expect(notificationChanged(existing, saved, saved)).toBe(false);
    expect(notificationChanged(existing, saved, { ...saved, enabled: false })).toBe(true);
    expect(
      notificationChanged(existing, saved, {
        ...saved,
        form: { ...saved.form, notifyMode: 'on_change' },
      }),
    ).toBe(true);
  });
});

describe('delivery blockers', () => {
  const ready = settings();

  it('finds none when everything can send', () => {
    expect(deliveryBlockers(ready, true)).toEqual([]);
  });

  it('lists the system and event switches whether or not the rule mails', () => {
    const off = {
      ...ready,
      notifications_enabled: false,
      event: { ...ready.event, is_enabled: false },
    };
    expect(deliveryBlockers(off, false)).toEqual(['master_off', 'event_off']);
    expect(deliveryBlockers(off, true)).toEqual(['master_off', 'event_off']);
  });

  it('counts a missing or disabled sender only for a rule that mails', () => {
    const missing = { ...ready, email: { configured: false, is_enabled: false, verified: false } };
    const disabled = { ...ready, email: { configured: true, is_enabled: false, verified: true } };
    expect(deliveryBlockers(missing, true)).toEqual(['email_missing']);
    expect(deliveryBlockers(disabled, true)).toEqual(['email_disabled']);
    expect(deliveryBlockers(missing, false)).toEqual([]);
  });

  it('does not count a sender that was never tested', () => {
    expect(emailBlocker({ configured: true, is_enabled: true, verified: false })).toBeNull();
  });

  it('says Teams still sends only when mail alone is held back and a picked channel is on', () => {
    const missing = { ...ready, email: { configured: false, is_enabled: false, verified: false } };
    expect(teamsStillSends(missing, ['email_missing'], ['t-1'])).toBe(true);
    expect(teamsStillSends(missing, ['email_missing'], [])).toBe(false);
    expect(teamsStillSends(missing, ['master_off', 'email_missing'], ['t-1'])).toBe(false);
    const channelOff = {
      ...missing,
      teams_channels: [{ id: 't-1', name: 'IT 維運', is_enabled: false, verified: true }],
    };
    expect(teamsStillSends(channelOff, ['email_missing'], ['t-1'])).toBe(false);
  });
});
