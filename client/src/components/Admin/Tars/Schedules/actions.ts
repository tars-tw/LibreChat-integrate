import { useToastContext } from '@librechat/client';
import type { TranslationKeys } from '~/hooks';
import { useDeleteTarsScheduleMutation, useTarsScheduleActionMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

/**
 * Run, stop, restart and delete for one schedule, each reporting its outcome in
 * a toast. Shared by the list's row actions and the schedule's own dialog so the
 * two say the same thing; `onDone` runs after any of them succeeds.
 */
export default function useScheduleActions(onDone?: () => void) {
  const localize = useLocalize();
  const { showToast } = useToastContext();

  const onError = () =>
    showToast({ message: localize('com_ui_tars_admin_error'), status: 'error' });

  const done = (messageKey: TranslationKeys) => () => {
    showToast({ message: localize(messageKey), status: 'success' });
    onDone?.();
  };

  const run = useTarsScheduleActionMutation('run', {
    onSuccess: done('com_ui_tars_sched_run_started'),
    onError,
  });
  const stop = useTarsScheduleActionMutation('stop', {
    onSuccess: done('com_ui_tars_sched_stopped'),
    onError,
  });
  const restart = useTarsScheduleActionMutation('restart', {
    onSuccess: done('com_ui_tars_sched_restarted'),
    onError,
  });
  const remove = useDeleteTarsScheduleMutation({
    onSuccess: done('com_ui_tars_sched_deleted'),
    onError,
  });

  const isBusy = run.isLoading || stop.isLoading || restart.isLoading || remove.isLoading;

  return { run, stop, restart, remove, isBusy };
}
