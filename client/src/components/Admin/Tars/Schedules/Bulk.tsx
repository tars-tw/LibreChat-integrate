import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button, Checkbox, useToastContext } from '@librechat/client';
import type { TTarsSchedule } from 'librechat-data-provider';
import { useDeleteTarsSchedulesMutation } from '~/data-provider';
import ConfirmDialog from '../Knowledge/Detail/ConfirmDialog';
import { useLocalize } from '~/hooks';

/**
 * Confirms deleting several schedules, then deletes them one by one with the
 * count so far in the prompt and one toast for the lot. `onDone` runs once
 * they have all been tried, whatever the outcome.
 */
export function DeleteManyDialog({
  schedules,
  title,
  message,
  onDone,
  onClose,
}: {
  schedules: TTarsSchedule[];
  title: string;
  /** The question before anything is deleted. */
  message: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [done, setDone] = useState(0);

  const deleteMutation = useDeleteTarsSchedulesMutation({
    onSuccess: ({ deleted, failed }) => {
      if (failed.length === 0) {
        showToast({
          message: localize('com_ui_tars_sched_batch_deleted', { 0: String(deleted.length) }),
          status: 'success',
        });
      } else {
        showToast({
          message: localize('com_ui_tars_sched_batch_partial', {
            0: String(deleted.length),
            1: String(failed.length),
          }),
          status: 'warning',
        });
      }
      onDone();
    },
    onError: () => showToast({ message: localize('com_ui_tars_admin_error'), status: 'error' }),
  });

  return (
    <ConfirmDialog
      title={title}
      message={
        deleteMutation.isLoading
          ? localize('com_ui_tars_sched_batch_progress', {
              0: String(done),
              1: String(schedules.length),
            })
          : message
      }
      note={localize('com_ui_tars_sched_delete_note')}
      confirmLabel={localize('com_ui_delete')}
      destructive
      isBusy={deleteMutation.isLoading}
      onConfirm={() => {
        setDone(0);
        deleteMutation.mutate({
          ids: schedules.map((schedule) => schedule.id),
          onProgress: setDone,
        });
      }}
      onClose={onClose}
    />
  );
}

/**
 * Picking several schedules and deleting them together.
 *
 * 全選 takes every row the list holds across its pages, not just the page in
 * view, so clearing out a filtered set is one tick and one confirmation. A
 * running schedule cannot be picked.
 */
export default function BulkBar({
  selectable,
  selected,
  onSelectAll,
  onClear,
}: {
  /** How many rows the list could select. */
  selectable: number;
  selected: TTarsSchedule[];
  onSelectAll: () => void;
  onClear: () => void;
}) {
  const localize = useLocalize();
  const [confirming, setConfirming] = useState(false);

  const count = selected.length;
  const allPicked = count > 0 && count === selectable;
  const someOrAll = allPicked ? true : 'indeterminate';
  const checked = count === 0 ? false : someOrAll;
  const label =
    count === 0
      ? localize('com_ui_tars_sched_select_all', { 0: String(selectable) })
      : localize('com_ui_tars_sched_selected', { 0: String(count) });

  return (
    <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
      <div className="text-text-secondary flex items-center gap-2 text-sm">
        <Checkbox
          checked={checked}
          disabled={selectable === 0}
          onCheckedChange={() => (allPicked ? onClear() : onSelectAll())}
          aria-label={allPicked ? localize('com_ui_tars_sched_clear_selection') : label}
        />
        <span aria-live="polite">{label}</span>
      </div>

      {count > 0 && (
        <>
          <Button variant="destructive-soft" size="xs" onClick={() => setConfirming(true)}>
            <Trash2 className="size-3.5" aria-hidden />
            {localize('com_ui_tars_kb_ds_batch_delete')}
          </Button>
          <Button variant="ghost" size="xs" onClick={onClear}>
            {localize('com_ui_tars_sched_clear_selection')}
          </Button>
        </>
      )}

      {confirming && (
        <DeleteManyDialog
          schedules={selected}
          title={localize('com_ui_tars_kb_ds_batch_delete')}
          message={localize('com_ui_tars_sched_batch_confirm', { 0: String(count) })}
          onDone={() => {
            setConfirming(false);
            onClear();
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
