import { useMemo, useState } from 'react';
import { Check, UserPlus } from 'lucide-react';
import { Chip, Label, Dropdown, Skeleton } from '@librechat/client';
import type { TTarsSsoConfig } from 'librechat-data-provider';
import type { WhitelistRow } from '../SystemSettings/Sso/rows';
import { isCreatable, sortWhitelistRows, matchesWhitelistSearch } from '../SystemSettings/Sso/rows';
import useWhitelistRows from '../SystemSettings/Sso/useWhitelistRows';
import SearchField from '../SearchField';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const BY_USERNAME = { field: 'username', asc: true } as const;

function Candidate({
  row,
  selected,
  disabled,
  onSelect,
}: {
  row: WhitelistRow;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        disabled={disabled}
        onClick={onSelect}
        className={cn(
          'flex min-h-11 w-full items-center gap-3 px-4 py-2 text-start text-sm',
          selected ? 'bg-status-info-subtle' : 'hover:bg-surface-hover',
        )}
      >
        <Check
          className={cn('text-status-info size-4 shrink-0', !selected && 'invisible')}
          aria-hidden="true"
        />
        <span className="text-text-primary shrink-0 font-medium">{row.username}</span>
        <span className="text-text-primary min-w-0 truncate">{row.displayName}</span>
        <span className="text-text-secondary ms-auto max-w-[40%] truncate text-xs">{row.ou}</span>
      </button>
    </li>
  );
}

/**
 * Who to create an AD account for: the whitelisted people who have none yet. Where sign-in is
 * not limited to the whitelist, any other AD account can be typed in too.
 */
export default function AdUserPicker({
  configs,
  config,
  username,
  invalid,
  disabled,
  onConfigChange,
  onChange,
}: {
  configs: TTarsSsoConfig[];
  config?: TTarsSsoConfig;
  username: string;
  invalid: boolean;
  disabled: boolean;
  onConfigChange: (id: string) => void;
  onChange: (username: string) => void;
}) {
  const localize = useLocalize();
  const [search, setSearch] = useState('');
  const { rows, usernames, accountsQuery } = useWhitelistRows(config);
  /** Another AD's accounts say nothing about this one's, so they do not stand in for them. */
  const loading = accountsQuery.isInitialLoading || accountsQuery.isPreviousData;

  const typed = search.trim();
  const candidates = useMemo(() => {
    const query = typed.toLowerCase();
    const matching = rows.filter(
      (row) => isCreatable(row) && (!query || matchesWhitelistSearch(row, query)),
    );
    return sortWhitelistRows(matching, BY_USERNAME);
  }, [rows, typed]);
  const listed = usernames.some((name) => name.toLowerCase() === typed.toLowerCase());
  const offersTyped = typed !== '' && !listed && config?.ldap_enable_whitelist !== true;

  return (
    <section className="space-y-4">
      {configs.length > 1 && (
        <div>
          <Label id="tars-user-ad-config-label">{localize('com_ui_tars_users_ad_config')}</Label>
          <Dropdown
            value={config?.id ?? ''}
            options={configs.map(({ id, ldap_name, ldap_server_address }) => ({
              value: id,
              label: ldap_name || ldap_server_address || id,
            }))}
            onChange={(id) => {
              setSearch('');
              onConfigChange(id);
            }}
            disabled={disabled}
            aria-labelledby="tars-user-ad-config-label"
            variant="field"
            className="mt-1 w-full"
          />
        </div>
      )}

      <div className="space-y-2">
        <div className="flex min-h-6 items-center justify-between gap-3">
          <Label htmlFor="tars-user-ad-search">
            {localize('com_ui_tars_users_ad_account')}
            <span className="text-status-error-strong"> *</span>
          </Label>
          {username && (
            <Chip tone="info">{localize('com_ui_tars_users_ad_selected', { name: username })}</Chip>
          )}
        </div>
        <SearchField
          id="tars-user-ad-search"
          value={search}
          onChange={setSearch}
          placeholder={localize('com_ui_tars_sso_whitelist_search')}
          invalid={invalid}
          disabled={disabled}
        />
        <ul className="border-border-light divide-border-light max-h-60 divide-y overflow-y-auto rounded-xl border">
          {loading && (
            <li className="space-y-3 p-4">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-2/3" />
            </li>
          )}
          {!loading &&
            candidates.map((row) => (
              <Candidate
                key={row.username}
                row={row}
                selected={row.username === username}
                disabled={disabled}
                onSelect={() => onChange(row.username)}
              />
            ))}
          {!loading && candidates.length === 0 && (
            <li className="text-text-secondary px-4 py-6 text-center text-sm">
              {localize('com_ui_tars_users_ad_empty')}
            </li>
          )}
          {!loading && offersTyped && (
            <li>
              <button
                type="button"
                aria-pressed={typed === username}
                disabled={disabled}
                onClick={() => onChange(typed)}
                className="hover:bg-surface-hover text-text-primary flex min-h-11 w-full items-center gap-3 px-4 py-2 text-start text-sm"
              >
                <UserPlus className="text-text-secondary size-4 shrink-0" aria-hidden="true" />
                {localize('com_ui_tars_users_ad_use_typed', { name: typed })}
              </button>
            </li>
          )}
        </ul>
        {invalid && (
          <p className="text-status-error-strong text-xs">
            {localize('com_ui_tars_users_ad_required')}
          </p>
        )}
      </div>
    </section>
  );
}
