import { Button, OGDialog, OGDialogTemplate } from '@librechat/client';
import type { DeliveryBlocker } from './form';
import { BLOCKER_KEYS } from './form';
import { useFixHint } from './Fields';
import { useLocalize } from '~/hooks';

/**
 * Asked before saving a schedule whose notifications cannot go out yet. Saving stays
 * allowed, since the sender is often set up only after the schedule exists.
 */
export default function DeliveryConfirm({
  blockers,
  teamsUnaffected,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  blockers: DeliveryBlocker[];
  teamsUnaffected: boolean;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const localize = useLocalize();
  const fix = useFixHint();
  return (
    <OGDialog open={true} onOpenChange={(open) => !open && onCancel()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_sched_notif_confirm_title')}
        className="w-11/12 max-w-md"
        showCloseButton={true}
        showCancelButton={false}
        main={
          <div className="space-y-3 text-sm">
            <p className="text-text-secondary">
              {localize('com_ui_tars_sched_notif_confirm_intro')}
            </p>
            <ul className="text-text-primary list-disc space-y-1 ps-5">
              {blockers.map((blocker) => (
                <li key={blocker}>{localize(BLOCKER_KEYS[blocker])}</li>
              ))}
            </ul>
            {teamsUnaffected && (
              <p className="text-text-primary">
                {localize('com_ui_tars_sched_notif_confirm_teams')}
              </p>
            )}
            <p className="text-text-secondary">
              <span className="block">{fix}</span>
              <span className="block">{localize('com_ui_tars_sched_notif_confirm_kept')}</span>
            </p>
          </div>
        }
        buttons={
          <>
            <Button variant="outline" onClick={onCancel}>
              {localize('com_ui_tars_sched_notif_confirm_back')}
            </Button>
            <Button variant="submit" onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </>
        }
      />
    </OGDialog>
  );
}
