import { useId, useState } from 'react';
import { MenuButton } from '@ariakit/react';
import { Button, DropdownPopup, Spinner } from '@librechat/client';
import { Eye, Play, Pencil, Square, Trash2, RotateCcw, MoreHorizontal } from 'lucide-react';
import type { TTarsSchedule } from 'librechat-data-provider';
import type { MenuItemProps } from '~/common';
import ConfirmDialog from '../Knowledge/Detail/ConfirmDialog';
import ScheduleEditDialog from './EditDialog';
import useScheduleActions from './actions';
import { scheduleState } from './helpers';
import { useLocalize } from '~/hooks';

/**
 * One schedule's actions in the list: the one it most likely needs as a button
 * (run now, restart a stopped one, delete one whose source is gone), the rest
 * under 「⋯」 with deleting set apart in red.
 *
 * Clicks stop here, so pressing an action never also opens the row. That holds
 * for the edit and delete dialogs too: React bubbles their events through this
 * element even though they render in a portal.
 */
export default function RowActions({
  schedule,
  onOpen,
}: {
  schedule: TTarsSchedule;
  onOpen: () => void;
}) {
  const localize = useLocalize();
  const menuId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingRun, setConfirmingRun] = useState(false);

  const { run, stop, restart, remove, isBusy } = useScheduleActions();
  const state = scheduleState(schedule);
  const running = state === 'running';
  const more = localize('com_ui_more_options');

  const primary = () => {
    if (state === 'orphan') {
      return (
        <Button variant="outline" size="xs" disabled={isBusy} onClick={() => setDeleting(true)}>
          <Trash2 className="size-3.5" aria-hidden />
          {localize('com_ui_delete')}
        </Button>
      );
    }
    if (state === 'stopped') {
      return (
        <Button
          variant="outline"
          size="xs"
          disabled={isBusy}
          onClick={() => restart.mutate(schedule.id)}
        >
          {restart.isLoading ? (
            <Spinner className="size-3.5" />
          ) : (
            <RotateCcw className="size-3.5" aria-hidden />
          )}
          {localize('com_ui_tars_sched_restart_short')}
        </Button>
      );
    }
    return (
      <Button
        variant="outline"
        size="xs"
        disabled={isBusy || running}
        title={running ? localize('com_ui_tars_sched_running_note') : undefined}
        onClick={() => setConfirmingRun(true)}
      >
        {run.isLoading || running ? (
          <Spinner className="size-3.5" />
        ) : (
          <Play className="size-3.5" aria-hidden />
        )}
        {localize('com_ui_tars_sched_run_now')}
      </Button>
    );
  };

  const items: MenuItemProps[] = [
    {
      id: 'view',
      label: localize('com_ui_tars_sched_view'),
      icon: <Eye aria-hidden />,
      onClick: onOpen,
    },
    ...(state === 'orphan'
      ? []
      : [
          {
            id: 'edit',
            label: localize('com_ui_tars_sched_edit'),
            icon: <Pencil aria-hidden />,
            onClick: () => setEditing(true),
          },
        ]),
    ...(state === 'active' || state === 'running'
      ? [
          {
            id: 'stop',
            label: localize('com_ui_tars_sched_stop'),
            icon: <Square aria-hidden />,
            onClick: () => stop.mutate(schedule.id),
            disabled: isBusy || running,
          },
        ]
      : []),
    ...(state === 'orphan'
      ? []
      : [
          { separate: true },
          {
            id: 'delete',
            label: localize('com_ui_tars_sched_delete'),
            icon: <Trash2 aria-hidden />,
            onClick: () => setDeleting(true),
            disabled: isBusy || running,
            className: 'text-text-destructive',
          },
        ]),
  ];

  return (
    <div
      className="flex items-center justify-end gap-1"
      onClick={(event) => event.stopPropagation()}
    >
      {primary()}
      <DropdownPopup
        menuId={menuId}
        portal
        focusLoop
        unmountOnHide
        isOpen={menuOpen}
        setIsOpen={setMenuOpen}
        items={items}
        trigger={
          <Button variant="ghost" size="icon-xs" asChild aria-label={more} title={more}>
            <MenuButton>
              <MoreHorizontal className="size-4" aria-hidden />
            </MenuButton>
          </Button>
        }
      />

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
          onConfirm={() => remove.mutate(schedule.id, { onSuccess: () => setDeleting(false) })}
          onClose={() => setDeleting(false)}
        />
      )}
    </div>
  );
}
