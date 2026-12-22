import { useState } from 'react';
import { Alert, Button, Spinner, Switch, useToastContext } from '@librechat/client';
import { Play, Pencil, Square, Trash2, History, RotateCcw, CalendarClock } from 'lucide-react';
import type { TTarsSchedule } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import {
  sourceName,
  lastResult,
  resultMeta,
  hasSyncAll,
  cadenceText,
  creatorText,
  durationText,
  scheduleState,
  datasetTypeKey,
  datasetTypeIcon,
  scheduleMessage,
  formatLocalDisplay,
} from './helpers';
import { useUpdateTarsScheduleSyncAllMutation } from '~/data-provider';
import ScheduleNotificationBlock from './Notification/Summary';
import ConfirmDialog from '../Knowledge/Detail/ConfirmDialog';
import { Block, Field, Fields } from '../Operations/Detail';
import { formatDateTime } from '../Users/helpers';
import { relativeTime } from '../Audit/helpers';
import ScheduleStatusBadge from './StatusBadge';
import ScheduleEditDialog from './EditDialog';
import useScheduleActions from './actions';
import { useLocalize } from '~/hooks';
import Sheet from '../Audit/Sheet';
import { cn } from '~/utils';

/**
 * One schedule in the panel the audit pages open their items in: what it is
 * doing, how it is set, how its runs went, and what it reads from, with its
 * actions along the bottom.
 *
 * The panel stays open through run, stop, restart and edit, showing the
 * refreshed schedule the caller passes back in; deleting closes it. A stopped
 * schedule is restarted rather than run, one whose source is gone can only be
 * deleted, and one mid-run takes nothing but an edit until it finishes.
 */
export default function ScheduleSheet({
  schedule,
  locale,
  onClose,
}: {
  schedule: TTarsSchedule;
  locale: string;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingRun, setConfirmingRun] = useState(false);

  const { run, stop, restart, remove, isBusy } = useScheduleActions();
  const syncAll = useUpdateTarsScheduleSyncAllMutation({
    onError: () => showToast({ message: localize('com_ui_tars_admin_error'), status: 'error' }),
  });

  const state = scheduleState(schedule);
  const running = state === 'running';
  const result = lastResult(schedule);
  const message = scheduleMessage(localize, schedule.message);
  const typeKey = datasetTypeKey(schedule.dataset_type);
  const TypeIcon = datasetTypeIcon(schedule.dataset_type);
  const showsNext = state === 'active' || state === 'running';

  /** A failed or flagged run says why up top; any other message is a field. */
  const alertMessage = result === 'failed' || result === 'warning' ? message : null;

  const time = (value: string | null, future = false): ReactNode => {
    if (value == null) {
      return null;
    }
    const ago = relativeTime(value, locale, Date.now(), future);
    return (
      <span className="tabular-nums" title={formatDateTime(value, locale)}>
        {formatLocalDisplay(value, locale)}
        {ago !== '' && <span className="text-text-secondary ml-2 text-xs">{ago}</span>}
      </span>
    );
  };

  const outcome = (): ReactNode => {
    if (result == null) {
      return schedule.last_execute_time == null ? localize('com_ui_tars_sched_status_idle') : null;
    }
    const meta = resultMeta(result);
    const Icon = meta.icon;
    return (
      <span className="flex items-center gap-1.5">
        <Icon
          className={cn(
            'size-4 shrink-0',
            meta.className,
            result === 'running' && 'animate-spin motion-reduce:animate-none',
          )}
          aria-hidden
        />
        {localize(meta.labelKey)}
      </span>
    );
  };

  const primary = (): ReactNode => {
    if (state === 'orphan') {
      return null;
    }
    if (state === 'stopped') {
      return (
        <Button variant="submit" disabled={isBusy} onClick={() => restart.mutate(schedule.id)}>
          {restart.isLoading ? (
            <Spinner className="size-4" />
          ) : (
            <RotateCcw className="size-4" aria-hidden />
          )}
          {localize('com_ui_tars_sched_restart_short')}
        </Button>
      );
    }
    return (
      <Button
        variant="submit"
        disabled={isBusy || running}
        title={running ? localize('com_ui_tars_sched_running_note') : undefined}
        onClick={() => setConfirmingRun(true)}
      >
        {run.isLoading || running ? (
          <Spinner className="size-4" />
        ) : (
          <Play className="size-4" aria-hidden />
        )}
        {localize('com_ui_tars_sched_run_now')}
      </Button>
    );
  };

  const footer = (
    <>
      <Button
        variant="destructive-soft"
        disabled={isBusy || running}
        onClick={() => setDeleting(true)}
      >
        <Trash2 className="size-4" aria-hidden />
        {localize('com_ui_tars_sched_delete')}
      </Button>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {showsNext && (
          <Button
            variant="outline"
            disabled={isBusy || running}
            onClick={() => stop.mutate(schedule.id)}
          >
            {stop.isLoading ? (
              <Spinner className="size-4" />
            ) : (
              <Square className="size-4" aria-hidden />
            )}
            {localize('com_ui_tars_sched_stop')}
          </Button>
        )}
        {state !== 'orphan' && (
          <Button variant="outline" disabled={isBusy} onClick={() => setEditing(true)}>
            <Pencil className="size-4" aria-hidden />
            {localize('com_ui_tars_sched_edit')}
          </Button>
        )}
        {primary()}
      </div>
    </>
  );

  return (
    <Sheet
      title={sourceName(schedule)}
      onClose={onClose}
      scrollKey={schedule.id}
      meta={
        <p className="text-text-secondary flex min-w-0 items-center gap-1.5 text-sm">
          <TypeIcon className="size-4 shrink-0" aria-hidden />
          <span className="truncate">
            {[
              schedule.knowledge_base_name,
              typeKey != null ? localize(typeKey) : schedule.dataset_type,
              schedule.directory_path,
            ]
              .filter((part) => part != null && part !== '')
              .join(' · ')}
          </span>
        </p>
      }
      footer={footer}
    >
      <div className="@container space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <ScheduleStatusBadge schedule={schedule} />
          <span className="text-text-secondary text-sm">
            {cadenceText(localize, schedule.frequency, schedule.frequency_unit)}
          </span>
        </div>

        {state === 'orphan' && (
          <Alert variant="warning">{localize('com_ui_tars_sched_state_orphan_hint')}</Alert>
        )}
        {running && (
          <Alert variant="neutral" icon={<Spinner className="size-4" />} role="note">
            {localize('com_ui_tars_sched_running_note')}
          </Alert>
        )}
        {alertMessage != null && (
          <Alert variant={result === 'failed' ? 'error' : 'warning'}>
            <span className="block font-medium">
              {localize(
                result === 'failed'
                  ? 'com_ui_tars_sched_failed_title'
                  : 'com_ui_tars_sched_warning_title',
              )}
            </span>
            <span className="block break-words">{alertMessage}</span>
          </Alert>
        )}

        <Block
          icon={History}
          tint="bg-series-3/15 text-series-3"
          title={localize('com_ui_tars_sched_history')}
        >
          <Fields>
            <Field
              label={localize('com_ui_tars_sched_last_run')}
              value={time(schedule.last_execute_time)}
            />
            <Field label={localize('com_ui_tars_sched_last_result')} value={outcome()} />
            <Field
              label={localize('com_ui_tars_sched_duration')}
              value={durationText(localize, schedule.execution_duration)}
            />
            <Field
              label={localize('com_ui_tars_sched_runs')}
              value={<span className="tabular-nums">{schedule.execution_count}</span>}
            />
            {alertMessage == null && message != null && (
              <Field label={localize('com_ui_tars_sched_message')} value={message} wide />
            )}
          </Fields>
        </Block>

        <Block
          icon={CalendarClock}
          tint="bg-series-2/15 text-series-2"
          title={localize('com_ui_tars_sched_settings')}
        >
          <Fields>
            <Field
              label={localize('com_ui_tars_sched_cadence')}
              value={cadenceText(localize, schedule.frequency, schedule.frequency_unit)}
            />
            <Field
              label={localize('com_ui_tars_sched_next_run')}
              value={showsNext ? time(schedule.next_execute_time, true) : null}
            />
            <Field label={localize('com_ui_tars_sched_start')} value={time(schedule.start_time)} />
            <Field
              label={localize('com_ui_tars_sched_end')}
              value={
                schedule.end_time != null
                  ? time(schedule.end_time, true)
                  : localize('com_ui_tars_sched_no_end_short')
              }
            />
            <Field
              label={localize('com_ui_tars_sched_creator')}
              value={creatorText(localize, schedule)}
            />
            <Field
              label={localize('com_ui_tars_sched_created_at')}
              value={time(schedule.created_at)}
            />
            <Field
              label={localize('com_ui_tars_sched_updated_at')}
              value={time(schedule.updated_at)}
              wide
            />
          </Fields>
        </Block>

        <Block
          icon={TypeIcon}
          tint="bg-series-8/15 text-series-8"
          title={localize('com_ui_tars_sched_source')}
        >
          <Fields>
            <Field
              label={localize('com_ui_tars_sched_knowledge_base')}
              value={schedule.knowledge_base_name}
            />
            <Field
              label={localize('com_ui_tars_sched_type')}
              value={typeKey != null ? localize(typeKey) : schedule.dataset_type}
            />
            <Field label={localize('com_ui_tars_sched_name')} value={sourceName(schedule)} wide />
            {hasSyncAll(schedule) && (
              <Field
                label={localize('com_ui_tars_sched_folder')}
                value={
                  schedule.directory_path != null && schedule.directory_path !== ''
                    ? schedule.directory_path
                    : localize('com_ui_tars_kb_ds_whole_source')
                }
                wide
                mono
              />
            )}
          </Fields>

          {/* The flag lives on the document-group link, so only those have it. */}
          {hasSyncAll(schedule) && state !== 'orphan' && (
            <div className="border-border-light flex items-start justify-between gap-3 rounded-lg border p-3">
              <div className="min-w-0 space-y-1">
                <p className="text-text-primary text-sm font-medium">
                  {localize('com_ui_tars_kb_ds_sync_all')}
                </p>
                <p className="text-text-secondary text-xs">
                  {localize('com_ui_tars_kb_ds_sync_all_hint')}
                </p>
              </div>
              <Switch
                checked={schedule.is_sync_all}
                disabled={syncAll.isLoading}
                onCheckedChange={(checked) =>
                  syncAll.mutate({ id: schedule.id, isSyncAll: checked })
                }
                aria-label={localize('com_ui_tars_kb_ds_sync_all')}
              />
            </div>
          )}
        </Block>

        {state !== 'orphan' && <ScheduleNotificationBlock scheduleId={schedule.id} />}
      </div>

      {editing && <ScheduleEditDialog schedule={schedule} onClose={() => setEditing(false)} />}

      {confirmingRun && (
        <ConfirmDialog
          title={localize('com_ui_tars_sched_run_now')}
          message={localize('com_ui_tars_sched_run_confirm', { 0: schedule.dataset_name })}
          note={localize('com_ui_tars_sched_run_note')}
          confirmLabel={localize('com_ui_tars_sched_run_now')}
          isBusy={false}
          onConfirm={() => {
            setConfirmingRun(false);
            run.mutate(schedule.id);
          }}
          onClose={() => setConfirmingRun(false)}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title={localize('com_ui_tars_sched_delete')}
          message={localize('com_ui_tars_sched_delete_confirm', { 0: schedule.dataset_name })}
          note={localize('com_ui_tars_sched_delete_note')}
          confirmLabel={localize('com_ui_delete')}
          destructive
          isBusy={remove.isLoading}
          onConfirm={() => remove.mutate(schedule.id, { onSuccess: onClose })}
          onClose={() => setDeleting(false)}
        />
      )}
    </Sheet>
  );
}
