import { useState } from 'react';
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
import ScheduleSettings, { settingsInvalid } from './Settings';
import { toLocalInput } from './helpers';
import { useLocalize } from '~/hooks';

/**
 * Changes a schedule's cadence.
 *
 * pwc_tars re-arms the job itself when the schedule is not stopped, so there is
 * no separate "apply" step after saving.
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
  const { showToast } = useToastContext();

  const [value, setValue] = useState<ScheduleSettingsValue>({
    frequency: String(schedule.frequency),
    frequencyUnit: schedule.frequency_unit,
    startTime: toLocalInput(schedule.start_time),
    endTime: toLocalInput(schedule.end_time),
  });

  const limitQuery = useTarsScheduleLimitQuery({
    knowledgeBaseId: schedule.knowledge_base_id,
    datasetType: schedule.dataset_type,
    datasetId: schedule.dataset_id,
    associationId: schedule.association_id,
  });
  const minMinutes = limitQuery.data?.min_minutes;

  const updateMutation = useUpdateTarsScheduleMutation({
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_sched_updated'), status: 'success' });
      onClose();
      onSaved?.();
    },
    onError: (error: unknown) => {
      const reason = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      showToast({ message: reason ?? localize('com_ui_tars_admin_error'), status: 'error' });
    },
  });

  /** Not saveable until the limit is known, so a too-short interval cannot slip through. */
  const invalid = minMinutes == null || settingsInvalid(value, minMinutes);

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && !updateMutation.isLoading && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_sched_edit')}
        description={schedule.dataset_name}
        /* Overflow stays visible so a list can drop below this short dialog instead of being
           clipped by its scroll box; a screen too short for the dialog scrolls it again. */
        className="w-11/12 overflow-visible md:max-w-2xl [@media(max-height:840px)]:overflow-y-auto"
        showCloseButton={true}
        mainClassName="min-w-0"
        main={
          <div className="min-w-0 space-y-4">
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
        }
        buttons={
          <Button
            variant="submit"
            disabled={invalid || updateMutation.isLoading}
            onClick={() =>
              updateMutation.mutate({
                id: schedule.id,
                data: {
                  frequency: Number(value.frequency),
                  frequencyUnit: value.frequencyUnit,
                  startTime: value.startTime,
                  endTime: value.endTime === '' ? undefined : value.endTime,
                },
              })
            }
          >
            {updateMutation.isLoading ? <Spinner className="size-4" /> : localize('com_ui_save')}
          </Button>
        }
      />
    </OGDialog>
  );
}
