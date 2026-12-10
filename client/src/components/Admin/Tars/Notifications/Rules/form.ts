import type {
  TTarsJsonField,
  TTarsPrincipalInfo,
  TTarsNotificationRule,
  TTarsNotificationEvent,
  TTarsNotificationOutcome,
  TTarsNotificationRecipient,
  TTarsNotificationRuleInput,
  TTarsNotificationScopeType,
  TTarsNotificationNotifyMode,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import type { ChipTone } from '../helpers';

/** pwc_tars's `NAME_LIMIT` for a rule name. */
export const RULE_NAME_LIMIT = 255;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isEmail = (value: string): boolean => EMAIL_PATTERN.test(value);

/** pwc_tars's notification colors as chip tones. */
const TONE_CHIPS = new Map<string, ChipTone>([
  ['success', 'success'],
  ['warning', 'warning'],
  ['failed', 'error'],
  ['info', 'info'],
]);

const chipOf = (tone: TTarsJsonField | undefined): ChipTone | undefined =>
  typeof tone === 'string' ? TONE_CHIPS.get(tone.toLowerCase()) : undefined;

/** A result's chip: the color its event gives it, else the one its value names (older pwc_tars). */
export const outcomeTone = (outcome: Pick<TTarsNotificationOutcome, 'value' | 'tone'>): ChipTone =>
  chipOf(outcome.tone) ?? chipOf(outcome.value) ?? 'neutral';

/**
 * The color a notification went out in: pwc_tars reads the `status` variable first, then `tone`;
 * a record from before results had colors falls back to its result.
 */
export const payloadTone = (
  payload: Record<string, TTarsJsonField>,
  outcome: string | null,
): ChipTone =>
  chipOf(payload.status) ?? chipOf(payload.tone) ?? chipOf(outcome ?? undefined) ?? 'neutral';

type RuleEvent = Pick<TTarsNotificationEvent, 'outcomes' | 'fixed_notify_mode'>;

/** When the event decides when its rules notify (a single result never changes); else `null`. */
export const fixedNotifyMode = (event: RuleEvent): TTarsNotificationNotifyMode | null =>
  event.fixed_notify_mode ?? null;

/** How a rule's timing reads: an event that fixes it says so in its own words. */
export function modeLabelKey(event: RuleEvent, mode: TTarsNotificationNotifyMode): TranslationKeys {
  const fixed = fixedNotifyMode(event);
  return fixed != null ? FIXED_MODE_LABEL_KEYS[fixed] : MODE_LABEL_KEYS[mode];
}

export const SCOPE_LABEL_KEYS: Record<TTarsNotificationScopeType, TranslationKeys> = {
  all: 'com_ui_tars_notif_scope_all',
  knowledge_base: 'com_ui_tars_notif_scope_kb',
  schedule: 'com_ui_tars_notif_scope_schedule',
};

export const MODE_LABEL_KEYS: Record<TTarsNotificationNotifyMode, TranslationKeys> = {
  on_change: 'com_ui_tars_notif_mode_on_change',
  every: 'com_ui_tars_notif_mode_every',
};

const FIXED_MODE_LABEL_KEYS: Record<TTarsNotificationNotifyMode, TranslationKeys> = {
  on_change: 'com_ui_tars_notif_mode_on_change',
  every: 'com_ui_tars_notif_mode_fixed_every',
};

/** What the rule dialog edits; people are users and groups from the directory. */
export type RuleForm = {
  name: string;
  scopeType: TTarsNotificationScopeType;
  scopeId: string | null;
  outcomes: string[];
  notifyMode: TTarsNotificationNotifyMode;
  sendEmail: boolean;
  people: TTarsPrincipalInfo[];
  dynamic: string[];
  emails: string[];
  teams: string[];
  isEnabled: boolean;
};

/** A new rule reports problems only: a run that goes from failed back to success still notifies. */
export const defaultOutcomes = (event: Pick<TTarsNotificationEvent, 'outcomes'>): string[] => {
  const all = event.outcomes.map((outcome) => outcome.value);
  const problems = all.filter((value) => value !== 'success');
  return problems.length > 0 ? problems : all;
};

/**
 * The form for a rule, or a new one. Users and groups that no longer exist are left out
 * (pwc_tars refuses a save naming them) and counted, so the dialog can say they will go.
 */
export function toRuleForm(
  rule: TTarsNotificationRule | null,
  event: RuleEvent,
): { form: RuleForm; dropped: number } {
  const fixedMode = fixedNotifyMode(event);
  if (rule == null) {
    return {
      dropped: 0,
      form: {
        name: '',
        scopeType: 'all',
        scopeId: null,
        outcomes: defaultOutcomes(event),
        notifyMode: fixedMode ?? 'on_change',
        sendEmail: true,
        people: [],
        dynamic: [],
        emails: [],
        teams: [],
        isEnabled: true,
      },
    };
  }

  const people: TTarsPrincipalInfo[] = [];
  const dynamic: string[] = [];
  const emails: string[] = [];
  let dropped = 0;
  for (const item of rule.recipients_display) {
    if (item.type === 'dynamic' && item.id != null) {
      dynamic.push(item.id);
    } else if (item.type === 'email' && item.value != null) {
      emails.push(item.value);
    } else if (item.status === 'missing' || item.id == null) {
      dropped += 1;
    } else if (item.type === 'user' || item.type === 'group') {
      people.push({
        principal_type: item.type,
        principal_id: item.id,
        name: item.name ?? item.id,
        email: item.email ?? null,
        is_active: item.status === 'active',
      });
    }
  }

  return {
    dropped,
    form: {
      name: rule.name ?? '',
      scopeType: rule.scope_type,
      scopeId: rule.scope_id,
      outcomes: rule.outcomes,
      notifyMode: fixedMode ?? rule.notify_mode,
      sendEmail: rule.send_email,
      people,
      dynamic,
      emails,
      teams: rule.teams_channel_ids,
      isEnabled: rule.is_enabled,
    },
  };
}

export const recipientsOf = (form: RuleForm): TTarsNotificationRecipient[] => [
  ...form.people.map(({ principal_type, principal_id }) => ({
    type: principal_type,
    id: principal_id,
  })),
  ...form.dynamic.map((id) => ({ type: 'dynamic' as const, id })),
  ...form.emails.map((value) => ({ type: 'email' as const, value })),
];

/** The whole rule: the dialog always saves every field it shows. */
export const toRuleInput = (form: RuleForm, eventCode: string): TTarsNotificationRuleInput => ({
  event_code: eventCode,
  name: form.name.trim(),
  scope_type: form.scopeType,
  scope_id: form.scopeType === 'all' ? null : form.scopeId,
  outcomes: form.outcomes,
  notify_mode: form.notifyMode,
  send_email: form.sendEmail,
  recipients: recipientsOf(form),
  teams_channel_ids: form.teams,
  is_enabled: form.isEnabled,
});

export type RuleProblem = 'name' | 'scope' | 'outcomes' | 'recipients' | 'delivery';

/** The checks pwc_tars makes on save, so the dialog can say so before sending. */
export function ruleProblems(form: RuleForm): Partial<Record<RuleProblem, TranslationKeys>> {
  const problems: Partial<Record<RuleProblem, TranslationKeys>> = {};
  if (form.name.trim().length > RULE_NAME_LIMIT) {
    problems.name = 'com_ui_tars_notif_rule_name_too_long';
  }
  if (form.scopeType !== 'all' && (form.scopeId == null || form.scopeId === '')) {
    problems.scope = 'com_ui_tars_notif_rule_scope_required';
  }
  if (form.outcomes.length === 0) {
    problems.outcomes = 'com_ui_tars_notif_rule_outcomes_required';
  }
  if (form.sendEmail && recipientsOf(form).length === 0) {
    problems.recipients = 'com_ui_tars_notif_rule_recipients_required';
  }
  if (!form.sendEmail && form.teams.length === 0) {
    problems.delivery = 'com_ui_tars_notif_rule_delivery_required';
  }
  return problems;
}
