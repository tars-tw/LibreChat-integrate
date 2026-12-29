import { useMemo, useState } from 'react';
import { Label, Button, Spinner, Checkbox, OGDialog, OGDialogTemplate } from '@librechat/client';
import type { WhitelistRow } from './rows';
import { useLocalize } from '~/hooks';

/**
 * Confirmation before taking accounts off the whitelist, one or many. With
 * whitelist-only sign-in on, those accounts lose access, so the dialog says so.
 * Their TARS accounts stay enabled unless the admin asks otherwise.
 */
export default function RemoveWhitelistModal({
  rows,
  restricted,
  isLoading,
  onConfirm,
  onOpenChange,
}: {
  rows: WhitelistRow[];
  /** The configuration's whitelist-only sign-in is on. */
  restricted: boolean;
  isLoading: boolean;
  /** Called with the TARS accounts to disable along the way, usually none. */
  onConfirm: (disableIds: string[]) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const localize = useLocalize();
  const [disabling, setDisabling] = useState(false);
  /** The signed-in admin cannot disable themselves, and pwc_tars would turn the batch down. */
  const activeIds = useMemo(
    () =>
      rows.flatMap(({ account }) =>
        account?.state === 'active' && !account.is_self && account.user_id ? account.user_id : [],
      ),
    [rows],
  );
  const includesSelf = rows.some(({ account }) => account?.is_self && account.state === 'active');

  return (
    <OGDialog open={true} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        title={localize('com_ui_tars_sso_whitelist_remove')}
        showCloseButton={true}
        className="w-11/12 max-w-md"
        main={
          <div className="space-y-3">
            <p className="text-text-secondary text-sm">
              {localize('com_ui_tars_sso_whitelist_remove_confirm', { count: rows.length })}
            </p>
            {restricted && (
              <p className="text-text-destructive text-sm">
                {localize('com_ui_tars_sso_whitelist_remove_restricted')}
              </p>
            )}
            <ul className="border-border-light text-text-primary max-h-48 space-y-1 overflow-y-auto rounded-lg border p-2 text-sm">
              {rows.map((row) => (
                <li key={row.username} className="truncate">
                  {row.displayName ? `${row.username} — ${row.displayName}` : row.username}
                </li>
              ))}
            </ul>
            {activeIds.length > 0 && (
              <div className="flex items-start gap-2">
                <Checkbox
                  id="tars-whitelist-disable"
                  aria-labelledby="tars-whitelist-disable-label"
                  className="mt-0.5"
                  checked={disabling}
                  onCheckedChange={(checked) => setDisabling(checked === true)}
                  disabled={isLoading}
                />
                <div className="space-y-1">
                  <Label id="tars-whitelist-disable-label" htmlFor="tars-whitelist-disable">
                    {localize('com_ui_tars_sso_whitelist_remove_disable', {
                      count: activeIds.length,
                    })}
                  </Label>
                  <p className="text-text-secondary text-xs">
                    {localize('com_ui_tars_sso_whitelist_remove_disable_hint')}
                  </p>
                  {includesSelf && (
                    <p className="text-text-secondary text-xs">
                      {localize('com_ui_tars_sso_whitelist_remove_disable_self')}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        }
        buttons={
          <Button
            variant="destructive"
            onClick={() => onConfirm(disabling ? activeIds : [])}
            disabled={isLoading}
          >
            {isLoading ? <Spinner /> : localize('com_ui_tars_sso_whitelist_remove_action')}
          </Button>
        }
      />
    </OGDialog>
  );
}
