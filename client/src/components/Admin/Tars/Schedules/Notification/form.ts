import type {
  TTarsScheduleNotification,
  TTarsScheduleNotificationInput,
} from 'librechat-data-provider';
import type { RuleForm, RuleProblem } from '../../Notifications/Rules/form';
import type { TranslationKeys } from '~/hooks';
import { toRuleForm, recipientsOf, ruleProblems } from '../../Notifications/Rules/form';

/** The person who set the schedule up hears about it unless someone chooses otherwise. */
const DEFAULT_RECIPIENT = 'schedule_creator';

/** Whether the schedule notifies, and the rule it would use; kept while it is off. */
export type NotificationValue = { enabled: boolean; form: RuleForm };

/**
 * The value a schedule's settings start from. With no rule yet it is off, and turning it
 * on offers the warning and failed results, only on a change, mail to the schedule's
 * creator. People who no longer exist are left out and counted, as the rule dialog does.
 */
export function toNotificationValue(data: TTarsScheduleNotification): {
  value: NotificationValue;
  dropped: number;
} {
  const { form, dropped } = toRuleForm(data.rule, data.event);
  const scoped: RuleForm = { ...form, scopeType: 'schedule', scopeId: data.schedule.id };
  if (data.rule != null) {
    return { dropped, value: { enabled: data.rule.is_enabled, form: scoped } };
  }
  const offered = data.event.dynamic_recipients.some(
    (option) => option.value === DEFAULT_RECIPIENT,
  );
  return {
    dropped,
    value: {
      enabled: false,
      form: { ...scoped, dynamic: offered ? [DEFAULT_RECIPIENT] : [] },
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

/** The checks pwc_tars makes on save; none while notifications are off. */
export const notificationProblems = (
  value: NotificationValue,
): Partial<Record<RuleProblem, TranslationKeys>> => (value.enabled ? ruleProblems(value.form) : {});

/**
 * Whether saving would change anything: never for a schedule that has no rule and stays
 * off, otherwise when what would be sent differs from what the settings started as.
 */
export function notificationChanged(
  data: TTarsScheduleNotification,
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
