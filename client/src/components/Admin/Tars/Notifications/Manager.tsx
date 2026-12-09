import { Alert, Button } from '@librechat/client';
import { RotateCw, TriangleAlert } from 'lucide-react';
import { useTarsNotificationOverviewQuery } from '~/data-provider';
import NotificationSummary from './Summary';
import { useLocalize } from '~/hooks';

/** A failed load, told apart from an empty one, so an outage never reads as "nothing set up". */
function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const localize = useLocalize();

  return (
    <div className="text-text-secondary flex flex-col items-center gap-3 py-12 text-sm">
      <TriangleAlert className="text-status-error size-8" aria-hidden />
      <p>{localize('com_ui_tars_notif_load_failed')}</p>
      <Button variant="outline" onClick={onRetry}>
        <RotateCw className="size-4" aria-hidden />
        {localize('com_ui_refresh')}
      </Button>
    </div>
  );
}

/** 通知設定: the overview cards, then the channel, rule, template and record tabs. */
export default function NotificationsManager() {
  const localize = useLocalize();
  const overview = useTarsNotificationOverviewQuery();

  if (overview.isError) {
    return <LoadFailed onRetry={() => void overview.refetch()} />;
  }

  return (
    <div className="space-y-4">
      <p className="text-text-secondary -mt-3 text-sm">
        {localize('com_ui_tars_notif_description')}
      </p>

      {overview.data?.settings.enabled === false && (
        <Alert variant="warning" role="note">
          {localize('com_ui_tars_notif_disabled_notice')}
        </Alert>
      )}

      <NotificationSummary overview={overview.data} loading={overview.isLoading} />
    </div>
  );
}
