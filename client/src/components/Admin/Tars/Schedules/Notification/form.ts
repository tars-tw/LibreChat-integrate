import type {
  TTarsScopedNotification,
  TTarsNotificationRuleDefaults,
  TTarsScheduleNotificationInput,
} from 'librechat-data-provider';
import type { RuleForm, RuleProblem } from '../../Notifications/Rules/form';
import type { TranslationKeys } from '~/hooks';
import { toRuleForm, recipientsOf, ruleProblems } from '../../Notifications/Rules/form';

/** Who hears about a schedule when pwc_tars sends no defaults (one older than 新增排程's step). */
const FALLBACK_RECIPIENT = 'schedule_creator';

/** The parts of the rule a schedule's dialogs edit; its name and scope are pwc_tars's to set. */
const EDITABLE_PROBLEMS: readonly RuleProblem[] = ['outcomes', 'recipients', 'delivery'];

/** Whether the schedule notifies, and the rule it would use; kept while it is off. */
export type NotificationValue = { enabled: boolean; form: RuleForm };

/**
 * A new rule as pwc_tars suggests it. Only dynamic recipients are suggested, so no names
 * need looking up; a recipient or Teams destination the settings no longer offer is left out.
 */
function withDefaults(
  form: RuleForm,
  defaults: TTarsNotificationRuleDefaults,
  data: TTarsScopedNotification,
): RuleForm {
  const offered = new Set(data.event.dynamic_recipients.map((option) => option.value));
  const channels = new Set(data.teams_channels.map((channel) => channel.id));
  return {
    ...form,
    outcomes: defaults.outcomes,
    notifyMode: defaults.notify_mode,
    sendEmail: defaults.send_email,
    dynamic: defaults.recipients.flatMap((recipient) =>
      recipient.type === 'dynamic' && offered.has(recipient.id) ? [recipient.id] : [],
    ),
    teams: defaults.teams_channel_ids.filter((id) => channels.has(id)),
  };
}

/**
 * The value a schedule's settings start from. With no rule yet it is off, and turning it
 * on offers what pwc_tars suggests: the warning and failed results, only on a change, mail
 * to the schedule's creator. People who no longer exist are left out and counted, as the
 * rule dialog does.
 */
export function toNotificationValue(data: TTarsScopedNotification): {
  value: NotificationValue;
  dropped: number;
} {
  const { form, dropped } = toRuleForm(data.rule, data.event);
  const scoped: RuleForm = { ...form, scopeType: 'schedule', scopeId: data.rule?.scope_id ?? null };
  if (data.rule != null) {
    return { dropped, value: { enabled: data.rule.is_enabled, form: scoped } };
  }
  if (data.defaults != null) {
    return { dropped, value: { enabled: false, form: withDefaults(scoped, data.defaults, data) } };
  }
  const offered = data.event.dynamic_recipients.some(
    (option) => option.value === FALLBACK_RECIPIENT,
  );
  return {
    dropped,
    value: {
      enabled: false,
      form: { ...scoped, dynamic: offered ? [FALLBACK_RECIPIENT] : [] },
    },
  };
}

/** Off sends the switch alone, so a half-filled form never stands in the way of turning it off. */
export function toNotificationInput({
  enabled,
  form,
}: NotificationValue): TTarsScheduleNotificationInput {
  if (!enabled) {
    return { is_enabled: false };
  }
  return {
    is_enabled: true,
    outcomes: form.outcomes,
    notify_mode: form.notifyMode,
    send_email: form.sendEmail,
    recipients: recipientsOf(form),
    teams_channel_ids: form.teams,
  };
}

/**
 * The checks pwc_tars makes on save, for the parts the dialog shows; none while
 * notifications are off. The scope is the schedule, which may not exist yet.
 */
export function notificationProblems(
  value: NotificationValue,
): Partial<Record<RuleProblem, TranslationKeys>> {
  if (!value.enabled) {
    return {};
  }
  const found = ruleProblems(value.form);
  const problems: Partial<Record<RuleProblem, TranslationKeys>> = {};
  for (const key of EDITABLE_PROBLEMS) {
    const problem = found[key];
    if (problem != null) {
      problems[key] = problem;
    }
  }
  return problems;
}

/**
 * Whether saving would change anything: never for a schedule that has no rule and stays
 * off, otherwise when what would be sent differs from what the settings started as.
 */
export function notificationChanged(
  data: Pick<TTarsScopedNotification, 'rule'>,
  initial: NotificationValue,
  current: NotificationValue,
): boolean {
  if (data.rule == null && !current.enabled) {
    return false;
  }
  return (
    JSON.stringify(toNotificationInput(initial)) !== JSON.stringify(toNotificationInput(current))
  );
}

/** What keeps a rule that is on from sending, or from sending mail. */
export type DeliveryBlocker = 'master_off' | 'event_off' | 'email_missing' | 'email_disabled';

export const BLOCKER_KEYS: Record<DeliveryBlocker, TranslationKeys> = {
  master_off: 'com_ui_tars_sched_notif_master_off',
  event_off: 'com_ui_tars_sched_notif_event_off',
  email_missing: 'com_ui_tars_sched_notif_email_missing',
  email_disabled: 'com_ui_tars_notif_rule_email_disabled',
};

/** A sender that is missing or turned off; one not yet tested still sends, so it is not one. */
export function emailBlocker(email: TTarsScopedNotification['email']): DeliveryBlocker | null {
  if (!email.configured) {
    return 'email_missing';
  }
  return email.is_enabled ? null : 'email_disabled';
}

/**
 * Why a rule that is on would send nothing whatever it says: the system's switch and the
 * event's, then for a rule that mails, its sender.
 */
export function deliveryBlockers(
  data: Pick<TTarsScopedNotification, 'notifications_enabled' | 'event' | 'email'>,
  sendEmail: boolean,
): DeliveryBlocker[] {
  const blockers: DeliveryBlocker[] = [];
  if (!data.notifications_enabled) {
    blockers.push('master_off');
  }
  if (!data.event.is_enabled) {
    blockers.push('event_off');
  }
  const email = sendEmail ? emailBlocker(data.email) : null;
  if (email != null) {
    blockers.push(email);
  }
  return blockers;
}

/** Whether only mail is held back while a Teams destination the rule picked still delivers. */
export function teamsStillSends(
  data: Pick<TTarsScopedNotification, 'teams_channels'>,
  blockers: DeliveryBlocker[],
  teams: string[],
): boolean {
  if (blockers.some((blocker) => blocker === 'master_off' || blocker === 'event_off')) {
    return false;
  }
  const picked = new Set(teams);
  return data.teams_channels.some((channel) => picked.has(channel.id) && channel.is_enabled);
}
