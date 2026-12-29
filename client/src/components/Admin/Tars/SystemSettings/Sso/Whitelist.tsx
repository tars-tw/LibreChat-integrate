import { useMemo, useState } from 'react';
import {
  Chip,
  Alert,
  Input,
  Button,
  Spinner,
  Checkbox,
  Dropdown,
  Skeleton,
  useToastContext,
} from '@librechat/client';
import {
  Search,
  Trash2,
  UserX,
  Download,
  ListTree,
  UserCheck,
  ChevronUp,
  ChevronDown,
  ArrowUpDown,
} from 'lucide-react';
import type { TTarsSsoConfig } from 'librechat-data-provider';
import type { WhitelistRow, WhitelistSort, WhitelistStatus, WhitelistSortField } from './rows';
import type { ProvisionMode } from './Provision';
import {
  ANY_GROUP,
  accountStatus,
  addedUsernames,
  toWhitelistRows,
  sortWhitelistRows,
  matchesWhitelistGroup,
  matchesWhitelistSearch,
  matchesWhitelistStatus,
} from './rows';
import {
  useTarsLdapTreeMutation,
  useBulkUpdateTarsUsersMutation,
  useUpdateTarsSsoConfigMutation,
} from '~/data-provider';
import { INACTIVE, downloadBlob, toCsvBlob, toDateValue } from '../../Users/helpers';
import { RowAction, NotCreatedNotice, SelectionToolbar } from './Toolbar';
import { usernamesToWhitelist, whitelistToUsernames } from '../helpers';
import { STATUS_STYLE, AccountGroups, AccountStatus } from './Account';
import { GroupFilter, StatusFilter } from './Filters';
import useWhitelistRows from './useWhitelistRows';
import RemoveWhitelistModal from './Remove';
import ProvisionModal from './Provision';
import { useLocalize } from '~/hooks';
import LdapTreeModal from './Tree';
import { cn } from '~/utils';

const errorMessage = (error: unknown): string | undefined =>
  (error as { response?: { data?: { error?: string } } })?.response?.data?.error;

/** Usernames rather than rows: just after a save, the list has yet to show the added ones. */
type Provisioning = { mode: ProvisionMode; usernames: string[]; listed: string[] };

/** Mirrors the 人員管理 page size list, so paging behaves the same across admin tables. */
const PAGE_SIZES = [10, 25, 50, 100];
const PAGE_SIZE_OPTIONS = PAGE_SIZES.map(String);

/** Same default as 人員管理: by account, A to Z. */
const DEFAULT_SORT: WhitelistSort = { field: 'username', asc: true };

/** A lookup-backed cell: a placeholder bar while its source is still answering, then the value or —. */
function CellValue({ value, loading }: { value: string; loading: boolean }) {
  if (value) {
    return <>{value}</>;
  }
  return loading ? <Skeleton className="h-4 w-20" /> : <>—</>;
}

function SortIcon({ active, asc }: { active: boolean; asc: boolean }) {
  if (!active) {
    return <ArrowUpDown className="icon-xs opacity-50" aria-hidden="true" />;
  }
  return asc ? (
    <ChevronUp className="icon-xs" aria-hidden="true" />
  ) : (
    <ChevronDown className="icon-xs" aria-hidden="true" />
  );
}

function SortHeader({
  field,
  label,
  sort,
  onSort,
  className,
}: {
  field: WhitelistSortField;
  label: string;
  sort: WhitelistSort;
  onSort: (field: WhitelistSortField) => void;
  className?: string;
}) {
  const active = sort.field === field;
  const ariaSort = sort.asc ? 'ascending' : 'descending';
  return (
    <th
      className={cn('px-3 py-2 font-medium whitespace-nowrap', className)}
      aria-sort={active ? ariaSort : 'none'}
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className="hover:text-text-primary flex items-center gap-1"
      >
        {label}
        <SortIcon active={active} asc={sort.asc} />
      </button>
    </th>
  );
}

/**
 * Whitelist members of one LDAP configuration. pwc_tars stores the list as a
 * `;`-separated string of usernames on the configuration row, so every edit
 * rewrites that string; the directory lookup only enriches it for display.
 */
export default function WhitelistPanel({ config }: { config: TTarsSsoConfig }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();

  const [search, setSearch] = useState('');
  const [treeOpen, setTreeOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [sort, setSort] = useState<WhitelistSort>(DEFAULT_SORT);
  const [status, setStatus] = useState<WhitelistStatus | null>(null);
  const [group, setGroup] = useState(ANY_GROUP);
  /** Keyed by username as stored, and kept across pages and searches. */
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [removing, setRemoving] = useState<WhitelistRow[] | null>(null);
  const [provisioning, setProvisioning] = useState<Provisioning | null>(null);

  const onError = (error: unknown) =>
    showToast({
      message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
      status: 'error',
    });

  const {
    rows: allRows,
    usernames,
    accounts,
    accountsQuery,
    directoryLoading,
  } = useWhitelistRows(config, onError);
  const accountsLoading = accountsQuery.isFetching;
  const treeMutation = useTarsLdapTreeMutation({ onError });
  const updateMutation = useUpdateTarsSsoConfigMutation({
    // pwc_tars's own whitelist toast reports the resulting user count, not a
    // generic "saved" — read it back off what was actually just written
    // rather than threading it through every `saveList` call site.
    onSuccess: (_result, variables) => {
      const count = whitelistToUsernames(variables.data.ldap_whitelist_users).length;
      showToast({
        message: localize('com_ui_tars_sso_whitelist_saved', { count }),
        status: 'success',
      });
    },
    onError,
  });
  const disableMutation = useBulkUpdateTarsUsersMutation({ onError });

  /** A filter lets go by itself once nothing is left to show under it. */
  const activeStatus =
    status && allRows.some((row) => matchesWhitelistStatus(row, status)) ? status : null;
  const activeGroup = allRows.some((row) => matchesWhitelistGroup(row, group)) ? group : ANY_GROUP;

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = allRows.filter(
      (row) =>
        (!activeStatus || matchesWhitelistStatus(row, activeStatus)) &&
        matchesWhitelistGroup(row, activeGroup) &&
        (!query || matchesWhitelistSearch(row, query)),
    );
    return sortWhitelistRows(filtered, sort);
  }, [allRows, search, activeStatus, activeGroup, sort]);

  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const pagedRows = useMemo(
    () => rows.slice(currentPage * pageSize, currentPage * pageSize + pageSize),
    [rows, currentPage, pageSize],
  );

  /** What is still on the list: a removed or replaced username drops out of the selection. */
  const selectedRows = useMemo(
    () => allRows.filter((row) => selected.has(row.username)),
    [allRows, selected],
  );
  const pageSelected = pagedRows.filter((row) => selected.has(row.username)).length;
  const pageAllSelected = pagedRows.length > 0 && pageSelected === pagedRows.length;
  const matchingSelected = rows.filter((row) => selected.has(row.username)).length;
  const headerChecked = pageAllSelected || (pageSelected > 0 && 'indeterminate');

  const setSelection = (names: string[], checked: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      names.forEach((name) => (checked ? next.add(name) : next.delete(name)));
      return next;
    });
  const clearSelection = () => setSelected(new Set());

  const toggleSort = (field: WhitelistSortField) => {
    setSort((prev) => (prev.field === field ? { field, asc: !prev.asc } : { field, asc: true }));
    setPage(0);
  };

  const saveList = (next: string[], onSaved?: () => void) =>
    updateMutation.mutate(
      { id: config.id, data: { ldap_whitelist_users: usernamesToWhitelist(next) } },
      { onSuccess: onSaved },
    );

  const removeFromList = (names: string[]) => {
    const gone = new Set(names);
    saveList(
      usernames.filter((name) => !gone.has(name)),
      () => {
        setSelection(names, false);
        setRemoving(null);
      },
    );
  };

  /** Accounts are disabled first, so a failure leaves them listed and the dialog open to retry. */
  const confirmRemove = (disableIds: string[]) => {
    const names = (removing ?? []).map((row) => row.username);
    if (disableIds.length === 0) {
      removeFromList(names);
      return;
    }
    disableMutation.mutate(
      { ids: disableIds, updates: { status: INACTIVE } },
      { onSuccess: () => removeFromList(names) },
    );
  };

  /** Rows by name rather than by reference, so an open dialog follows accounts as they load. */
  const rowsNamed = (names: string[]) => {
    const byName = new Map(allRows.map((row) => [row.username, row]));
    return names.map((name) => byName.get(name) ?? toWhitelistRows([name], [], accounts)[0]);
  };

  const openProvision = (mode: ProvisionMode, targets: WhitelistRow[]) =>
    setProvisioning({ mode, usernames: targets.map((row) => row.username), listed: usernames });

  const handleTreeConfirm = (next: string[]) => {
    const added = addedUsernames(usernames, next);
    saveList(next, () => {
      if (added.length > 0) {
        setProvisioning({ mode: 'saved', usernames: added, listed: next });
      }
    });
    setTreeOpen(false);
  };

  const handleExport = () => {
    const headers = [
      localize('com_ui_tars_users_username'),
      localize('com_ui_tars_users_display_name'),
      localize('com_ui_tars_sso_whitelist_ou'),
      localize('com_auth_email'),
      localize('com_ui_tars_sso_account'),
      localize('com_ui_tars_users_group'),
    ];
    const csvRows = rows.map(({ username, displayName, ou, email, account }) => [
      username,
      displayName,
      ou,
      email,
      account ? localize(STATUS_STYLE[accountStatus(account.state)].labelKey) : '',
      (account?.groups ?? []).map(({ name }) => name).join(', '),
    ]);
    downloadBlob(toCsvBlob(headers, csvRows), `TARS_whitelist_${toDateValue(new Date())}.csv`);
  };

  const handleBrowse = () => {
    setTreeOpen(true);
    // Every user must show up under the OU they actually sit in — not just
    // those reachable through a group — so checking an OU covers everyone
    // under it. The AD import preview tree keeps the group-only grouping.
    treeMutation.mutate({
      config_id: config.id,
      include_ou_users: true,
      no_ou_label: localize('com_ui_tars_sso_tree_no_ou_label'),
    });
  };

  const selectAllHint = () => {
    if (!pageAllSelected || rows.length <= pagedRows.length) {
      return null;
    }
    if (matchingSelected === rows.length) {
      return (
        <span className="text-text-secondary">
          {localize('com_ui_tars_sso_whitelist_all_selected', { count: rows.length })}
        </span>
      );
    }
    return (
      <Button
        size="sm"
        variant="ghost"
        onClick={() =>
          setSelection(
            rows.map((row) => row.username),
            true,
          )
        }
      >
        {localize('com_ui_tars_sso_whitelist_select_all_matching', { count: rows.length })}
      </Button>
    );
  };

  return (
    <section className="space-y-3" aria-labelledby={`tars-whitelist-title-${config.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4
          id={`tars-whitelist-title-${config.id}`}
          className="text-text-primary flex items-center gap-2 text-sm font-medium"
        >
          <UserCheck className="text-accent-primary size-4" aria-hidden />
          {localize('com_ui_tars_sso_whitelist_title')}
          <Chip tone="neutral">
            {localize('com_ui_tars_sso_whitelist_count', { count: usernames.length })}
          </Chip>
        </h4>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <div className="relative w-72 max-w-full">
            <Search className="icon-sm text-text-secondary pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder={localize('com_ui_tars_sso_whitelist_search')}
              className="pl-9"
            />
          </div>
          {accounts.size > 0 && (
            <GroupFilter
              rows={allRows}
              value={activeGroup}
              onChange={(next) => {
                setGroup(next);
                setPage(0);
              }}
            />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={handleBrowse}
            disabled={treeMutation.isLoading || updateMutation.isLoading}
          >
            {treeMutation.isLoading || updateMutation.isLoading ? (
              <Spinner className="icon-sm mr-1" />
            ) : (
              <ListTree className="icon-sm mr-1" />
            )}
            {localize('com_ui_tars_sso_tree')}
          </Button>
          <Button variant="outline" onClick={handleExport} disabled={rows.length === 0}>
            <Download className="icon-sm mr-1" />
            {localize('com_ui_tars_users_export_csv')}
          </Button>
        </div>
      </div>

      {usernames.length === 0 ? (
        <div className="text-text-secondary flex flex-col items-center gap-2 py-8">
          <UserX className="h-6 w-6" aria-hidden="true" />
          <p className="text-sm">{localize('com_ui_tars_sso_whitelist_empty')}</p>
        </div>
      ) : (
        <>
          <StatusFilter
            rows={allRows}
            value={activeStatus}
            onChange={(next) => {
              setStatus(next);
              setPage(0);
            }}
          />

          {accountsQuery.isError && (
            <Alert variant="error">
              <span className="flex flex-wrap items-center gap-2">
                {localize(
                  accountsQuery.data
                    ? 'com_ui_tars_sso_account_stale'
                    : 'com_ui_tars_sso_account_failed',
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => accountsQuery.refetch()}
                  disabled={accountsLoading}
                >
                  {localize('com_ui_retry')}
                </Button>
              </span>
            </Alert>
          )}

          {selectedRows.length > 0 ? (
            <SelectionToolbar
              rows={selectedRows}
              disabled={updateMutation.isLoading}
              onCreate={(targets) => openProvision('create', targets)}
              onManageGroups={() => openProvision('groups', selectedRows)}
              onRemove={() => setRemoving(selectedRows)}
              onClear={clearSelection}
            >
              {selectAllHint()}
            </SelectionToolbar>
          ) : (
            <NotCreatedNotice
              rows={allRows}
              onCreate={(targets) => openProvision('create', targets)}
            />
          )}

          <div className="border-border-light overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[60rem] table-fixed text-sm">
              <thead className="bg-surface-secondary text-text-secondary text-left">
                <tr>
                  <th className="w-10 px-3 py-2">
                    <Checkbox
                      aria-label={localize('com_ui_tars_users_select_all')}
                      checked={headerChecked}
                      disabled={pagedRows.length === 0}
                      onCheckedChange={() =>
                        setSelection(
                          pagedRows.map((row) => row.username),
                          !pageAllSelected,
                        )
                      }
                    />
                  </th>
                  <SortHeader
                    field="username"
                    label={localize('com_ui_tars_users_username')}
                    sort={sort}
                    onSort={toggleSort}
                    className="w-[18%]"
                  />
                  <SortHeader
                    field="displayName"
                    label={localize('com_ui_tars_users_display_name')}
                    sort={sort}
                    onSort={toggleSort}
                    className="w-[15%]"
                  />
                  <SortHeader
                    field="ou"
                    label={localize('com_ui_tars_sso_whitelist_ou')}
                    sort={sort}
                    onSort={toggleSort}
                    className="w-[15%]"
                  />
                  <SortHeader
                    field="account"
                    label={localize('com_ui_tars_sso_account')}
                    sort={sort}
                    onSort={toggleSort}
                    className="w-[14%]"
                  />
                  <th className="px-3 py-2 font-medium whitespace-nowrap">
                    {localize('com_ui_tars_users_group')}
                  </th>
                  <th className="w-24 px-3 py-2 text-right font-medium whitespace-nowrap">
                    {localize('com_ui_actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {pagedRows.length === 0 && (
                  <tr className="border-border-light border-t">
                    <td colSpan={7} className="text-text-secondary px-3 py-8 text-center">
                      {localize('com_ui_tars_sso_whitelist_no_match')}
                    </td>
                  </tr>
                )}
                {pagedRows.map((user) => {
                  const checked = selected.has(user.username);
                  return (
                    <tr
                      key={user.username}
                      className={cn(
                        'border-border-light hover:bg-surface-hover border-t',
                        checked && 'bg-surface-secondary',
                      )}
                    >
                      <td className="px-3 py-2">
                        <Checkbox
                          aria-label={localize('com_ui_tars_users_select_row', {
                            name: user.username,
                          })}
                          checked={checked}
                          onCheckedChange={() => setSelection([user.username], !checked)}
                        />
                      </td>
                      <td className="text-text-primary px-3 py-2">
                        <span className="flex flex-wrap items-center gap-2 break-all">
                          {user.username}
                          {user.missing && (
                            <Chip tone="warning" size="xs">
                              {localize('com_ui_tars_sso_whitelist_not_found')}
                            </Chip>
                          )}
                        </span>
                      </td>
                      <td className="text-text-primary px-3 py-2 break-words">
                        <CellValue
                          value={user.displayName}
                          loading={accountsLoading || directoryLoading}
                        />
                      </td>
                      <td className="text-text-secondary px-3 py-2 break-words">
                        <CellValue value={user.ou} loading={directoryLoading} />
                      </td>
                      <td className="px-3 py-2">
                        {user.account ? (
                          <AccountStatus account={user.account} />
                        ) : (
                          <CellValue value="" loading={accountsLoading} />
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {user.account ? (
                          <AccountGroups account={user.account} />
                        ) : (
                          <CellValue value="" loading={accountsLoading} />
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-1">
                          <RowAction
                            row={user}
                            onCreate={() => openProvision('create', [user])}
                            onManageGroups={() => openProvision('groups', [user])}
                          />
                          <button
                            type="button"
                            aria-label={localize('com_ui_tars_sso_whitelist_remove')}
                            title={localize('com_ui_tars_sso_whitelist_remove')}
                            disabled={updateMutation.isLoading}
                            onClick={() => setRemoving([user])}
                            className="text-text-destructive hover:bg-surface-tertiary rounded p-1.5"
                          >
                            <Trash2 className="icon-sm" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="text-text-secondary flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-2">
              <span id={`tars-whitelist-page-size-label-${config.id}`}>
                {localize('com_ui_tars_users_rows_per_page')}
              </span>
              <Dropdown
                value={String(pageSize)}
                onChange={(value) => {
                  setPageSize(Number(value));
                  setPage(0);
                }}
                options={PAGE_SIZE_OPTIONS}
                aria-labelledby={`tars-whitelist-page-size-label-${config.id}`}
                sizeClasses="min-w-[5rem]"
              />
            </div>
            <div className="flex items-center gap-2">
              <span>
                {localize('com_ui_tars_users_page_of', {
                  current: currentPage + 1,
                  total: pageCount,
                })}
              </span>
              <Button
                variant="outline"
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                {localize('com_ui_tars_users_prev_page')}
              </Button>
              <Button
                variant="outline"
                disabled={currentPage >= pageCount - 1}
                onClick={() => setPage(currentPage + 1)}
              >
                {localize('com_ui_tars_users_next_page')}
              </Button>
            </div>
          </div>
        </>
      )}

      {treeOpen && (
        <LdapTreeModal
          config={config}
          nodes={treeMutation.data?.nodes ?? []}
          isLoading={treeMutation.isLoading}
          initialSelection={usernames}
          onConfirm={handleTreeConfirm}
          onOpenChange={(open) => !open && setTreeOpen(false)}
        />
      )}

      {provisioning && (
        <ProvisionModal
          config={config}
          mode={provisioning.mode}
          rows={rowsNamed(provisioning.usernames)}
          allRows={rowsNamed(provisioning.listed)}
          groups={accountsQuery.data?.groups ?? []}
          onDone={(names) => setSelection(names, false)}
          onOpenChange={(open) => !open && setProvisioning(null)}
        />
      )}

      {removing && (
        <RemoveWhitelistModal
          rows={removing}
          restricted={config.ldap_enable_whitelist === true}
          isLoading={disableMutation.isLoading || updateMutation.isLoading}
          onConfirm={confirmRemove}
          onOpenChange={(open) => !open && setRemoving(null)}
        />
      )}
    </section>
  );
}
