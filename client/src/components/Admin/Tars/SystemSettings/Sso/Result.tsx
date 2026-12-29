import { useMemo } from 'react';
import {
  Chip,
  Alert,
  Button,
  Spinner,
  OGDialog,
  useToastContext,
  OGDialogTemplate,
} from '@librechat/client';
import type { TTarsProvisionStatus, TTarsProvisionResponse } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useBulkUpdateTarsUsersMutation } from '~/data-provider';
import { ACTIVE, INACTIVE } from '../../Users/helpers';
import { relayedError } from '../../Knowledge/helpers';
import { useLocalize } from '~/hooks';

/** What did not go through leads, so it is read before the long list of what did. */
const STATUS_ORDER: TTarsProvisionStatus[] = [
  'failed',
  'skipped',
  'created',
  'updated',
  'unchanged',
];

const STATUS_STYLE: Record<
  TTarsProvisionStatus,
  { labelKey: TranslationKeys; tone: React.ComponentProps<typeof Chip>['tone'] }
> = {
  failed: { labelKey: 'com_ui_tars_sso_provision_status_failed', tone: 'error' },
  skipped: { labelKey: 'com_ui_tars_sso_provision_status_skipped', tone: 'warning' },
  created: { labelKey: 'com_ui_tars_sso_provision_status_created', tone: 'success' },
  updated: { labelKey: 'com_ui_tars_sso_provision_status_updated', tone: 'info' },
  unchanged: { labelKey: 'com_ui_tars_sso_provision_status_unchanged', tone: 'neutral' },
};

/** Groups can be changed on a disabled account without the person being able to sign in. */
function InactiveNotice({ ids }: { ids: string[] }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const mutation = useBulkUpdateTarsUsersMutation({
    onError: (error) =>
      showToast({
        message: relayedError(error) ?? localize('com_ui_tars_admin_error'),
        status: 'error',
      }),
  });

  if (mutation.isSuccess) {
    return (
      <Alert variant="success" role="status">
        {localize('com_ui_tars_sso_provision_enabled', { count: ids.length })}
      </Alert>
    );
  }
  return (
    <Alert variant="warning">
      <span className="flex flex-wrap items-center justify-between gap-2">
        {localize('com_ui_tars_sso_provision_inactive', { count: ids.length })}
        <Button
          size="sm"
          variant="outline"
          onClick={() => mutation.mutate({ ids, updates: { status: ACTIVE } })}
          disabled={mutation.isLoading}
        >
          {mutation.isLoading && <Spinner className="icon-sm mr-1" />}
          {localize('com_ui_tars_sso_provision_enable')}
        </Button>
      </span>
    </Alert>
  );
}

/** Outcome of one batch, person by person, with pwc_tars's reason for each one left out. */
export default function ProvisionResult({
  result,
  onOpenChange,
}: {
  result: TTarsProvisionResponse;
  onOpenChange: (open: boolean) => void;
}) {
  const localize = useLocalize();
  const ordered = useMemo(
    () => STATUS_ORDER.flatMap((status) => result.results.filter((row) => row.status === status)),
    [result.results],
  );
  const explained = ordered.some((row) => row.message !== '');
  const inactiveIds = useMemo(
    () =>
      result.results
        .filter((row) => row.status !== 'skipped' && row.account_status === INACTIVE)
        .flatMap((row) => row.user_id ?? []),
    [result.results],
  );

  return (
    <OGDialog open={true} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        title={localize('com_ui_tars_sso_provision_result_title')}
        showCloseButton={true}
        showCancelButton={false}
        size="roomy"
        className="w-11/12 md:max-w-2xl"
        main={
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2" role="status">
              {STATUS_ORDER.filter((status) => result.summary[status] > 0).map((status) => (
                <Chip key={status} tone={STATUS_STYLE[status].tone}>
                  {`${localize(STATUS_STYLE[status].labelKey)} ${result.summary[status]}`}
                </Chip>
              ))}
            </div>
            {inactiveIds.length > 0 && <InactiveNotice ids={inactiveIds} />}
            <div className="border-border-light max-h-[50vh] overflow-y-auto rounded-xl border">
              <table className="w-full table-fixed text-sm">
                <thead className="bg-surface-secondary text-text-secondary sticky top-0 text-left">
                  <tr>
                    <th className="px-4 py-3 font-medium">
                      {localize('com_ui_tars_users_username')}
                    </th>
                    <th className="w-36 px-4 py-3 font-medium">
                      {localize('com_ui_tars_sso_provision_result')}
                    </th>
                    {explained && (
                      <th className="w-1/2 px-4 py-3 font-medium">
                        {localize('com_ui_tars_sso_provision_reason')}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {ordered.map((row) => (
                    <tr key={row.username} className="border-border-light border-t">
                      <td className="text-text-primary px-4 py-3 break-words">
                        {row.username}
                        {row.display_name && row.display_name !== row.username && (
                          <span className="text-text-secondary ml-2">{row.display_name}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Chip size="xs" tone={STATUS_STYLE[row.status].tone}>
                          {localize(STATUS_STYLE[row.status].labelKey)}
                        </Chip>
                      </td>
                      {explained && (
                        <td className="text-text-secondary px-4 py-3 break-words">
                          {row.message || '—'}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        }
        buttons={
          <Button variant="submit" onClick={() => onOpenChange(false)}>
            {localize('com_ui_done')}
          </Button>
        }
      />
    </OGDialog>
  );
}
