import type { TTarsNotificationRule, TTarsNotificationEvent } from 'librechat-data-provider';
import {
  isEmail,
  toRuleForm,
  toRuleInput,
  outcomeTone,
  payloadTone,
  modeLabelKey,
  ruleProblems,
} from '../form';

const event: TTarsNotificationEvent = {
  code: 'kb_schedule.finished',
  category: 'knowledge_base',
  name: '知識庫排程執行結束',
  description: null,
  outcomes: [
    { value: 'success', label: '成功' },
    { value: 'warning', label: '警告' },
    { value: 'failed', label: '失敗' },
  ],
  variables: [],
  dynamic_recipients: [
    { value: 'kb_managers', label: '知識庫管理者' },
    { value: 'schedule_creator', label: '排程建立者' },
  ],
  scope_types: ['all', 'knowledge_base', 'schedule'],
  is_enabled: true,
  sort_order: 0,
  updated_at: null,
  updated_by: null,
  rule_count: 1,
  enabled_rule_count: 1,
};

const locked: TTarsNotificationEvent = {
  ...event,
  code: 'auth.account_locked',
  category: 'auth',
  name: '帳號被鎖定',
  outcomes: [{ value: 'locked', label: '已鎖定', tone: 'warning' }],
  dynamic_recipients: [
    { value: 'system_admins', label: '系統管理員' },
    { value: 'target_user', label: '帳號本人' },
  ],
  scope_types: ['all'],
  fixed_notify_mode: 'every',
};

const rule: TTarsNotificationRule = {
  id: 'r1',
  event_code: event.code,
  name: '同步失敗通知 IT',
  scope_type: 'knowledge_base',
  scope_id: 'kb-1',
  outcomes: ['failed'],
  notify_mode: 'every',
  send_email: true,
  teams_channel_ids: ['t1'],
  recipients: [],
  template_id: null,
  is_enabled: false,
  created_at: null,
  created_by: null,
  updated_at: null,
  updated_by: null,
  label: '同步失敗通知 IT',
  event_name: event.name,
  scope: { type: 'knowledge_base', id: 'kb-1', name: '人資規章', missing: false },
  recipients_display: [
    { type: 'user', id: 'u1', name: '王小明', email: 'u1@example.com', status: 'active' },
    { type: 'user', id: 'u2', name: null, status: 'missing' },
    { type: 'group', id: 'g1', name: 'IT', status: 'inactive' },
    { type: 'dynamic', id: 'kb_managers', name: '知識庫管理者', status: 'active' },
    { type: 'email', value: 'it@example.com', name: 'it@example.com', status: 'active' },
  ],
  teams_channels: [{ id: 't1', name: 'IT 維運', missing: false, is_enabled: true, verified: true }],
};

describe('notification rule form', () => {
  it('starts a new rule on problem results, on change, by email', () => {
    const { form, dropped } = toRuleForm(null, event);
    expect(dropped).toBe(0);
    expect(form).toMatchObject({
      scopeType: 'all',
      scopeId: null,
      outcomes: ['warning', 'failed'],
      notifyMode: 'on_change',
      sendEmail: true,
      isEnabled: true,
    });
  });

  it('splits saved recipients and drops users that no longer exist', () => {
    const { form, dropped } = toRuleForm(rule, event);
    expect(dropped).toBe(1);
    expect(form.people).toEqual([
      {
        principal_type: 'user',
        principal_id: 'u1',
        name: '王小明',
        email: 'u1@example.com',
        is_active: true,
      },
      { principal_type: 'group', principal_id: 'g1', name: 'IT', email: null, is_active: false },
    ]);
    expect(form.dynamic).toEqual(['kb_managers']);
    expect(form.emails).toEqual(['it@example.com']);
  });

  it('saves every field, with no scope id for every knowledge base', () => {
    const { form } = toRuleForm(rule, event);
    expect(toRuleInput(form, event.code)).toEqual({
      event_code: event.code,
      name: '同步失敗通知 IT',
      scope_type: 'knowledge_base',
      scope_id: 'kb-1',
      outcomes: ['failed'],
      notify_mode: 'every',
      send_email: true,
      recipients: [
        { type: 'user', id: 'u1' },
        { type: 'group', id: 'g1' },
        { type: 'dynamic', id: 'kb_managers' },
        { type: 'email', value: 'it@example.com' },
      ],
      teams_channel_ids: ['t1'],
      is_enabled: false,
    });
    expect(toRuleInput({ ...form, scopeType: 'all' }, event.code).scope_id).toBeNull();
  });

  it('takes the timing an event fixes, for new and saved rules alike', () => {
    expect(toRuleForm(null, locked).form).toMatchObject({
      outcomes: ['locked'],
      notifyMode: 'every',
    });
    const saved = { ...rule, event_code: locked.code, notify_mode: 'on_change' as const };
    expect(toRuleForm(saved, locked).form.notifyMode).toBe('every');
    expect(toRuleForm(saved, event).form.notifyMode).toBe('on_change');
    expect(modeLabelKey(locked, 'on_change')).toBe('com_ui_tars_notif_mode_fixed_every');
    expect(modeLabelKey(event, 'every')).toBe('com_ui_tars_notif_mode_every');
  });

  it('colors results from the event, else from the result itself', () => {
    expect(outcomeTone(locked.outcomes[0])).toBe('warning');
    expect(outcomeTone({ value: 'failed' })).toBe('error');
    expect(outcomeTone({ value: 'locked' })).toBe('neutral');
    expect(payloadTone({ status: 'failed', tone: 'success' }, 'failed')).toBe('error');
    expect(payloadTone({ tone: 'warning' }, 'locked')).toBe('warning');
    expect(payloadTone({}, 'success')).toBe('success');
    expect(payloadTone({ status: 'constructor' }, 'locked')).toBe('neutral');
  });

  it('asks for what pwc_tars would refuse', () => {
    const { form } = toRuleForm(null, event);
    expect(ruleProblems(form)).toEqual({
      recipients: 'com_ui_tars_notif_rule_recipients_required',
    });
    expect(
      ruleProblems({
        ...form,
        scopeType: 'knowledge_base',
        outcomes: [],
        sendEmail: false,
        name: 'x'.repeat(256),
      }),
    ).toEqual({
      name: 'com_ui_tars_notif_rule_name_too_long',
      scope: 'com_ui_tars_notif_rule_scope_required',
      outcomes: 'com_ui_tars_notif_rule_outcomes_required',
      delivery: 'com_ui_tars_notif_rule_delivery_required',
    });
    expect(ruleProblems({ ...form, dynamic: ['kb_managers'] })).toEqual({});
    expect(ruleProblems({ ...form, sendEmail: false, teams: ['t1'] })).toEqual({});
  });

  it('accepts only plausible addresses', () => {
    expect(isEmail('it@example.com')).toBe(true);
    expect(isEmail('it@example')).toBe(false);
    expect(isEmail('it example.com')).toBe(false);
  });
});
