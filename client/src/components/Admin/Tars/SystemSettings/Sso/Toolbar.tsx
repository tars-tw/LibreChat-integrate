import { Alert, Button } from '@librechat/client';
import { Users, Trash2, UserPlus } from 'lucide-react';
import type { WhitelistRow } from './rows';
import { isCreatable, ownsAccount } from './rows';
import { useLocalize } from '~/hooks';

/** What can be done to the ticked rows. Accounts are only created for those without one. */
export function SelectionToolbar({
  rows,
  disabled,
  onCreate,
  onManageGroups,
  onRemove,
  onClear,
  children,
}: {
  rows: WhitelistRow[];
  disabled: boolean;
  onCreate: (rows: WhitelistRow[]) => void;
  onManageGroups: () => void;
  onRemove: () => void;
  onClear: () => void;
  children?: React.ReactNode;
}) {
  const localize = useLocalize();
  const creatable = rows.filter(isCreatable);

  return (
    <div
      className="bg-surface-secondary border-border-light flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm"
      aria-live="polite"
    >
      <span className="text-text-primary font-medium">
        {localize('com_ui_tars_sso_whitelist_selected', { count: rows.length })}
      </span>
      {creatable.length > 0 && (
        <Button size="sm" variant="submit" onClick={() => onCreate(creatable)} disabled={disabled}>
          <UserPlus className="icon-sm mr-1" aria-hidden="true" />
          {localize('com_ui_tars_sso_provision_create_count', { count: creatable.length })}
        </Button>
      )}
      <Button size="sm" variant="outline" onClick={onManageGroups} disabled={disabled}>
        <Users className="icon-sm mr-1" aria-hidden="true" />
        {localize('com_ui_tars_sso_provision_manage')}
      </Button>
      <Button size="sm" variant="destructive" onClick={onRemove} disabled={disabled}>
        <Trash2 className="icon-sm mr-1" aria-hidden="true" />
        {localize('com_ui_tars_sso_whitelist_remove')}
      </Button>
      <Button size="sm" variant="ghost" onClick={onClear}>
        {localize('com_ui_tars_sso_whitelist_clear_selection')}
      </Button>
      <span className="ml-auto">{children}</span>
    </div>
  );
}

/** Points out who on the whitelist has no account yet, once pwc_tars has said so. */
export function NotCreatedNotice({
  rows,
  onCreate,
}: {
  rows: WhitelistRow[];
  onCreate: (rows: WhitelistRow[]) => void;
}) {
  const localize = useLocalize();
  const creatable = rows.filter((row) => row.account && isCreatable(row));
  if (creatable.length === 0) {
    return null;
  }

  return (
    <Alert variant="warning" role="status">
      <span className="flex flex-wrap items-center justify-between gap-2">
        {localize('com_ui_tars_sso_provision_notice', { count: creatable.length })}
        <Button size="sm" variant="outline" onClick={() => onCreate(creatable)}>
          <UserPlus className="icon-sm mr-1" aria-hidden="true" />
          {localize('com_ui_tars_sso_provision_create')}
        </Button>
      </span>
    </Alert>
  );
}

/** The one next step for a row: create its account, or change its groups. Someone else's has none. */
export function RowAction({
  row,
  onCreate,
  onManageGroups,
}: {
  row: WhitelistRow;
  onCreate: () => void;
  onManageGroups: () => void;
}) {
  const localize = useLocalize();
  const creates = row.account != null && isCreatable(row);
  if (!creates && !ownsAccount(row.account)) {
    return null;
  }
  const label = localize(
    creates ? 'com_ui_tars_sso_provision_create' : 'com_ui_tars_sso_provision_manage',
  );
  const Icon = creates ? UserPlus : Users;

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={creates ? onCreate : onManageGroups}
      className="text-text-secondary hover:bg-surface-tertiary hover:text-text-primary rounded p-1.5"
    >
      <Icon className="icon-sm" />
    </button>
  );
}
