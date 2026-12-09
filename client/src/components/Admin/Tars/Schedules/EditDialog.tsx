import { useId, useState } from 'react';
import { RotateCw } from 'lucide-react';
import {
  Alert,
  Button,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  useToastContext,
} from '@librechat/client';
import type { TTarsSchedule } from 'librechat-data-provider';
import type { ScheduleSettingsValue } from './Settings';
import { useTarsScheduleLimitQuery, useUpdateTarsScheduleMutation } from '~/data-provider';
import useScheduleNotification from './Notification/useNotification';
import ScheduleNotificationFields from './Notification/Fields';
import ScheduleSettings, { settingsInvalid } from './Settings';
import { errorMessage } from '../Notifications/helpers';
import { toLocalInput } from './helpers';
import { useLocalize } from '~/hooks';

const sameSettings = (a: ScheduleSettingsValue, b: ScheduleSettingsValue): boolean =>
  a.frequency === b.frequency &&
  a.frequencyUnit === b.frequencyUnit &&
  a.startTime === b.startTime &&
  a.endTime === b.endTime;

/** The schedule's notification settings, or why they are not shown yet. */
function NotificationPart({
  notification,
  submitted,
}: {
  notification: ReturnType<typeof useScheduleNotification>;
  submitted: boolean;
}) {
  const localize = useLocalize();
  const { query, data, value } = notification;
  if (query.isLoading) {
    return (
      <div className="flex h-16 items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (data == null || value == null) {
    return (
      <Alert variant="error" role="alert">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            {errorMessage(query.error) ?? localize('com_ui_tars_sched_notif_load_failed')}
          </span>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            <RotateCw className="size-3.5" aria-hidden />
            {localize('com_ui_refresh')}
          </Button>
        </div>
      </Alert>
    );
  }
  return (
    <ScheduleNotificationFields
      data={data}
      value={value}
      onChange={notification.setValue}
      onPendingChange={notification.setPending}
      problems={submitted ? notification.problems : {}}
      dropped={notification.dropped}
    />
  );
}

/**
 * Changes a schedule's cadence and its notification settings.
 *
 * pwc_tars re-arms the job itself when the schedule is not stopped, so there is
 * no separate "apply" step after saving. Each part is sent only when it changed,
 * so saving a new recipient does not re-arm the job.
 */
export default function ScheduleEditDialog({
  schedule,
  onClose,
  onSaved,
}: {
  schedule: TTarsSchedule;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const localize = useLocalize();
  const headingId = useId();
  const { showToast } = useToastContext();

  const [initial] = useState<ScheduleSettingsValue>(() => ({
    frequency: String(schedule.frequency),
    frequencyUnit: schedule.frequency_unit,
    startTime: toLocalInput(schedule.start_time),
    endTime: toLocalInput(schedule.end_time),
  }));
  const [value, setValue] = useState<ScheduleSettingsValue>(initial);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);

  const limitQuery = useTarsScheduleLimitQuery({
    knowledgeBaseId: schedule.knowledge_base_id,
    datasetType: schedule.dataset_type,
    datasetId: schedule.dataset_id,
    associationId: schedule.association_id,
  });
  const minMinutes = limitQuery.data?.min_minutes;
  const updateMutation = useUpdateTarsScheduleMutation();
  const notification = useScheduleNotification(schedule.id);

  /** Not saveable until the limit is known, so a too-short interval cannot slip through. */
  const invalid = minMinutes == null || settingsInvalid(value, minMinutes);

  const save = async () => {
    setSubmitted(true);
    if (invalid || notification.invalid) {
      return;
    }
    const cadenceChanged = !sameSettings(initial, value);
    if (!cadenceChanged && !notification.changed) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      if (cadenceChanged) {
        await updateMutation.mutateAsync({
          id: schedule.id,
          data: {
            frequency: Number(value.frequency),
            frequencyUnit: value.frequencyUnit,
            startTime: value.startTime,
            endTime: value.endTime === '' ? undefined : value.endTime,
          },
        });
      }
      await notification.commit();
      showToast({ message: localize('com_ui_tars_sched_updated'), status: 'success' });
      onClose();
      onSaved?.();
    } catch (error) {
      showToast({
        message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
        status: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && !saving && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_sched_edit')}
        description={schedule.dataset_name}
        className="flex max-h-[90dvh] w-11/12 flex-col overflow-hidden md:max-w-2xl"
        showCloseButton={true}
        mainClassName="min-h-0 min-w-0 flex-1 overflow-y-auto"
        main={
          <div className="min-w-0 space-y-6 pr-1 pb-2">
            <div className="space-y-4">
              {limitQuery.isError && (
                <Alert variant="error" role="alert">
                  {localize('com_ui_tars_sched_limit_failed')}
                </Alert>
              )}
              <ScheduleSettings
                value={value}
                onChange={setValue}
                minMinutes={minMinutes}
                fileCount={limitQuery.data?.file_count}
              />
            </div>
            <section
              aria-labelledby={headingId}
              className="border-border-light space-y-3 border-t pt-5"
            >
              <h3 id={headingId} className="text-text-primary text-sm font-semibold">
                {localize('com_ui_tars_sched_notif')}
              </h3>
              <NotificationPart notification={notification} submitted={submitted} />
            </section>
          </div>
        }
        buttons={
          <Button variant="submit" disabled={invalid || saving} onClick={() => void save()}>
            {saving ? <Spinner className="size-4" /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
