import { Button } from '@librechat/client';
import { RotateCw, TriangleAlert } from 'lucide-react';
import { errorStatus } from './helpers';
import { useLocalize } from '~/hooks';

/**
 * In place of a data-source list that failed to load, so a failure never reads as an
 * empty list: a refused request says so, anything else offers a retry.
 */
export default function SourceLoadFailed({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  const localize = useLocalize();
  const forbidden = errorStatus(error) === 403;

  return (
    <div
      role="alert"
      className="text-text-secondary flex flex-col items-center gap-3 py-12 text-sm"
    >
      <TriangleAlert className="text-text-destructive size-8" aria-hidden />
      <p>{localize(forbidden ? 'com_ui_tars_db_load_forbidden' : 'com_ui_tars_db_load_failed')}</p>
      {!forbidden && (
        <Button variant="outline" onClick={onRetry}>
          <RotateCw className="size-4" aria-hidden />
          {localize('com_ui_refresh')}
        </Button>
      )}
    </div>
  );
}
