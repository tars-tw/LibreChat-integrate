import { RotateCw } from 'lucide-react';
import { Alert, Button, Spinner } from '@librechat/client';
import type { NotificationDraft } from './useNotification';
import { errorMessage } from '../../Notifications/helpers';
import ScheduleNotificationFields from './Fields';
import { useLocalize } from '~/hooks';

/** A schedule dialog's notification settings, or why they are not shown yet. */
export default function NotificationPanel({
  notification,
  submitted,
}: {
  notification: NotificationDraft;
  /** Problems are shown only once a save was tried. */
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
