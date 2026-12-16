import { Button, Spinner, OGDialog, OGDialogTemplate } from '@librechat/client';
import type { WhitelistRow } from './rows';
import { useLocalize } from '~/hooks';

/**
 * Confirmation before taking accounts off the whitelist, one or many. With
 * whitelist-only sign-in on, those accounts lose access, so the dialog says so.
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
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const localize = useLocalize();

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
          </div>
        }
        buttons={
          <Button variant="destructive" onClick={onConfirm} disabled={isLoading}>
            {isLoading ? <Spinner /> : localize('com_ui_tars_sso_whitelist_remove_action')}
          </Button>
        }
      />
    </OGDialog>
  );
}
