import { useMemo, useState } from 'react';
import type {
  TPrincipal,
  TTarsScopedNotification,
  TTarsScheduleNotification,
  TTarsScheduleNotificationOptions,
} from 'librechat-data-provider';
import type { RuleProblem } from '../../Notifications/Rules/form';
import type { DeliveryBlocker, NotificationValue } from './form';
import type { TranslationKeys } from '~/hooks';
import {
  useTarsScheduleNotificationQuery,
  useSaveTarsScheduleNotificationMutation,
  useTarsScheduleNotificationOptionsQuery,
} from '~/data-provider';
import {
  teamsStillSends,
  deliveryBlockers,
  toNotificationValue,
  toNotificationInput,
  notificationChanged,
  notificationProblems,
} from './form';
import { withPeople } from '~/components/Tars/AssignDialog';

/** What a dialog's notification section reads and changes, whichever settings it was read from. */
export type NotificationDraft<T extends TTarsScopedNotification = TTarsScopedNotification> = {
  query: { isLoading: boolean; error: unknown; refetch: () => unknown };
  data: T | null;
  value: NotificationValue | null;
  dropped: number;
  setValue: (value: NotificationValue) => void;
  setPending: (people: TPrincipal[]) => void;
  problems: Partial<Record<RuleProblem, TranslationKeys>>;
  invalid: boolean;
  /** What would keep it from sending; none while it is off. */
  blockers: DeliveryBlocker[];
  /** Whether Teams still delivers while only mail is held back. */
  teamsUnaffected: boolean;
};

/**
 * The dialog's side of the settings pwc_tars answered: what they started as, what the
 * dialog has changed them to, and that value with the people ticked in the directory
 * picker but not added yet, who count as they do in the rule dialog.
 */
function useDraft(data: TTarsScopedNotification | null) {
  const start = useMemo(() => (data != null ? toNotificationValue(data) : null), [data]);
  const [edited, setEdited] = useState<NotificationValue | null>(null);
  const [pending, setPending] = useState<TPrincipal[]>([]);

  const value = edited ?? start?.value ?? null;
  const effective = useMemo(
    () =>
      value == null
        ? null
        : { ...value, form: { ...value.form, people: withPeople(value.form.people, pending) } },
    [value, pending],
  );
  const problems = effective != null ? notificationProblems(effective) : {};
  const blockers =
    data != null && effective?.enabled === true
      ? deliveryBlockers(data, effective.form.sendEmail)
      : [];
  return {
    start,
    value,
    effective,
    setValue: setEdited,
    setPending,
    problems,
    invalid: Object.keys(problems).length > 0,
    blockers,
    teamsUnaffected:
      data != null &&
      effective != null &&
      blockers.length > 0 &&
      teamsStillSends(data, blockers, effective.form.teams),
  };
}

/**
 * A schedule's notification settings in its edit dialog, with a save that sends them only
 * when something changed.
 */
export default function useScheduleNotification(scheduleId: string) {
  const query = useTarsScheduleNotificationQuery(scheduleId);
  const save = useSaveTarsScheduleNotificationMutation();
  const data: TTarsScheduleNotification | null = query.data ?? null;
  const { start, effective, ...draft } = useDraft(data);
  const changed =
    data != null && start != null && effective != null
      ? notificationChanged(data, start.value, effective)
      : false;

  /** Resolves without a request when nothing changed. */
  const commit = async (): Promise<void> => {
    if (!changed || effective == null) {
      return;
    }
    await save.mutateAsync({ scheduleId, data: toNotificationInput(effective) });
  };

  const notification: NotificationDraft<TTarsScheduleNotification> = {
    ...draft,
    query,
    data,
    dropped: start?.dropped ?? 0,
  };
  return { ...notification, changed, commit, saving: save.isLoading };
}

/**
 * 新增排程's notification settings: read by the knowledge base before the schedule exists,
 * saved once it does. A change of knowledge base keeps what was chosen; only what the
 * settings offer, such as the other rules, follows it.
 */
export function useNewScheduleNotification(knowledgeBaseId: string) {
  const query = useTarsScheduleNotificationOptionsQuery(knowledgeBaseId);
  const save = useSaveTarsScheduleNotificationMutation();
  const data: TTarsScheduleNotificationOptions | null = query.data ?? null;
  const { start, effective, ...draft } = useDraft(data);
  const enabled = effective?.enabled === true;

  /** Saves the new schedule's rule; resolves without a request while notifications are off. */
  const commit = async (scheduleId: string): Promise<void> => {
    if (!enabled || effective == null) {
      return;
    }
    await save.mutateAsync({ scheduleId, data: toNotificationInput(effective) });
  };

  const notification: NotificationDraft<TTarsScheduleNotificationOptions> = {
    ...draft,
    query,
    data,
    dropped: start?.dropped ?? 0,
  };
  return { ...notification, enabled, commit };
}
