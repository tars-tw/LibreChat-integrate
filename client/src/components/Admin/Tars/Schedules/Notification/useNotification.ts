import { useMemo, useState } from 'react';
import type { TPrincipal, TTarsScheduleNotification } from 'librechat-data-provider';
import type { NotificationValue } from './form';
import {
  toNotificationValue,
  toNotificationInput,
  notificationChanged,
  notificationProblems,
} from './form';
import {
  useTarsScheduleNotificationQuery,
  useSaveTarsScheduleNotificationMutation,
} from '~/data-provider';
import { withPeople } from '~/components/Tars/AssignDialog';

/**
 * A schedule dialog's notification state: the settings pwc_tars holds, what the dialog has
 * changed them to, and a save that sends them only when something changed. People ticked in
 * the directory picker but not added yet count, as they do in the rule dialog.
 */
export default function useScheduleNotification(scheduleId: string) {
  const query = useTarsScheduleNotificationQuery(scheduleId);
  const save = useSaveTarsScheduleNotificationMutation();
  const data: TTarsScheduleNotification | null = query.data ?? null;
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

  return {
    query,
    data,
    value,
    dropped: start?.dropped ?? 0,
    setValue: setEdited,
    setPending,
    problems,
    invalid: Object.keys(problems).length > 0,
    changed,
    commit,
    saving: save.isLoading,
  };
}
