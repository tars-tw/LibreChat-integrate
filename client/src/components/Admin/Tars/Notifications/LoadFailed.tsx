import { Button } from '@librechat/client';
import { RotateCw, TriangleAlert } from 'lucide-react';
import { useLocalize } from '~/hooks';

/** A failed load, told apart from an empty one, so an outage never reads as "nothing set up". */
export default function LoadFailed({ onRetry }: { onRetry: () => void }) {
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
