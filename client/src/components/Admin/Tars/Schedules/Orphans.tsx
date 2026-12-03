import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Alert, Button } from '@librechat/client';
import type { TTarsSchedule } from 'librechat-data-provider';
import { DeleteManyDialog } from './Bulk';
import { useLocalize } from '~/hooks';

/**
 * A note above the list while any schedule has outlived its website or
 * document-group import: those never run again, so the note offers to show
 * them and to delete them all in one confirmation. The set is fixed when the
 * confirmation opens, so a refresh underneath cannot change what is deleted.
 */
export default function OrphanNotice({
  orphans,
  onView,
}: {
  orphans: TTarsSchedule[];
  /** Narrows the list to them; left out where the list cannot, or already does. */
  onView?: () => void;
}) {
  const localize = useLocalize();
  const [clearing, setClearing] = useState<TTarsSchedule[] | null>(null);

  if (orphans.length === 0 && clearing == null) {
    return null;
  }

  const count = String(clearing?.length ?? orphans.length);
  const clearLabel = localize('com_ui_tars_sched_orphans_clear', { 0: count });

  return (
    <Alert variant="warning" role="note">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-[14rem] flex-1">
          {localize('com_ui_tars_sched_orphans_notice', { 0: count })}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {onView != null && (
            <Button variant="outline" size="xs" onClick={onView}>
              {localize('com_ui_tars_sched_orphans_view')}
            </Button>
          )}
          <Button
            variant="destructive-soft"
            size="xs"
            disabled={orphans.length === 0}
            onClick={() => setClearing(orphans)}
          >
            <Trash2 className="size-3.5" aria-hidden />
            {clearLabel}
          </Button>
        </div>
      </div>

      {clearing != null && (
        <DeleteManyDialog
          schedules={clearing}
          title={localize('com_ui_tars_sched_orphans_clear_title')}
          message={localize('com_ui_tars_sched_orphans_confirm', { 0: String(clearing.length) })}
          onDone={() => setClearing(null)}
          onClose={() => setClearing(null)}
        />
      )}
    </Alert>
  );
}
