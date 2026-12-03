import { ExternalLink, RefreshCw } from 'lucide-react';
import { Alert, Button, Spinner, useToastContext } from '@librechat/client';
import type { TTarsLiteLLMMirror, TTarsLiteLLMMirrorResult } from 'librechat-data-provider';
import { useRunTarsLiteLLMMirrorMutation } from '~/data-provider';
import { errorMessage } from './helpers';
import { useLocalize } from '~/hooks';

const counts = (result: TTarsLiteLLMMirrorResult) => ({
  created: result.created.length,
  updated: result.updated.length,
  removed: result.removed.length,
});

const hasChanges = (result: TTarsLiteLLMMirrorResult) =>
  result.created.length + result.updated.length + result.removed.length > 0;

/**
 * Says where models are added and changed (LiteLLM's Admin UI), links there, copies its
 * list now on request, and lists the LiteLLM models TARS leaves out (and why) so a typo in
 * a `tars` block is found here. While LiteLLM is not configured it says that no model can
 * be called until it is.
 */
export default function LiteLLMPanel({ mirror }: { mirror: TTarsLiteLLMMirror }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const sync = useRunTarsLiteLLMMirrorMutation({
    onSuccess: ({ result }) => {
      if (result == null) {
        return;
      }
      showToast({
        message: result.errors.length
          ? localize('com_ui_tars_models_litellm_sync_failed', { count: result.errors.length })
          : localize('com_ui_tars_models_litellm_synced', counts(result)),
        status: result.errors.length ? 'error' : 'success',
      });
    },
    onError: (error) =>
      showToast({
        message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
        status: 'error',
      }),
  });

  const result = mirror.result;
  const pending = !mirror.applied && result != null && hasChanges(result);

  if (!mirror.managed) {
    return (
      <Alert variant="warning" role="note">
        {localize('com_ui_tars_models_litellm_unconfigured')}
      </Alert>
    );
  }

  return (
    <div className="space-y-2">
      <Alert variant="info" role="note">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>{localize('com_ui_tars_models_litellm_managed')}</span>
          <div className="flex items-center gap-2">
            {mirror.adminUrl && (
              <Button variant="outline" asChild>
                <a href={mirror.adminUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="icon-sm mr-1" aria-hidden="true" />
                  {localize('com_ui_tars_models_litellm_open')}
                </a>
              </Button>
            )}
            <Button variant="outline" onClick={() => sync.mutate()} disabled={sync.isLoading}>
              {sync.isLoading ? (
                <Spinner className="icon-sm mr-1" />
              ) : (
                <RefreshCw className="icon-sm mr-1" aria-hidden="true" />
              )}
              {localize('com_ui_tars_models_litellm_sync')}
            </Button>
          </div>
        </div>
      </Alert>

      {pending && (
        <p className="text-text-secondary text-sm">
          {localize('com_ui_tars_models_litellm_pending', counts(result))}
        </p>
      )}

      {result != null && result.errors.length > 0 && (
        <Alert variant="error" role="alert">
          <p className="font-medium">{localize('com_ui_tars_models_litellm_errors')}</p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {result.errors.map((error) => (
              <li key={error} className="break-all">
                {error}
              </li>
            ))}
          </ul>
        </Alert>
      )}

      {result != null && result.issues.length > 0 && (
        <details className="border-border-light rounded-lg border px-3 py-2 text-sm">
          <summary className="text-text-secondary cursor-pointer">
            {localize('com_ui_tars_models_litellm_issues', { count: result.issues.length })}
          </summary>
          <ul className="mt-2 space-y-1">
            {result.issues.map((issue) => (
              <li key={`${issue.id ?? ''}:${issue.model}`} className="flex flex-wrap gap-2">
                <span className="text-text-primary font-mono text-xs">{issue.model}</span>
                <span className="text-text-secondary">{issue.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
