import { useEffect, useMemo, useState } from 'react';
import {
  Chip,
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
  TriangleAlert,
} from 'lucide-react';
import type { TTarsSsoConfig, TTarsWhitelistUser } from 'librechat-data-provider';
import type { WhitelistRow, WhitelistSort, WhitelistSortField } from './rows';
import {
  useTarsLdapTreeMutation,
  useTarsSsoWhitelistMutation,
  useUpdateTarsSsoConfigMutation,
  useTarsSsoWhitelistAccountsMutation,
} from '~/data-provider';
import { connectionPayload, usernamesToWhitelist, whitelistToUsernames } from '../helpers';
import { toWhitelistRows, sortWhitelistRows, matchesWhitelistSearch } from './rows';
import { downloadBlob, toCsvBlob, toDateValue } from '../../Users/helpers';
import RemoveWhitelistModal from './Remove';
import { useLocalize } from '~/hooks';
import LdapTreeModal from './Tree';
import { cn } from '~/utils';

const errorMessage = (error: unknown): string | undefined =>
  (error as { response?: { data?: { error?: string } } })?.response?.data?.error;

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

  const usernames = useMemo(
    () => whitelistToUsernames(config.ldap_whitelist_users),
    [config.ldap_whitelist_users],
  );
  const [search, setSearch] = useState('');
  const [details, setDetails] = useState<TTarsWhitelistUser[]>([]);
  const [accountNames, setAccountNames] = useState<Map<string, string>>(() => new Map());
  const [treeOpen, setTreeOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [sort, setSort] = useState<WhitelistSort>(DEFAULT_SORT);
  const [missingOnly, setMissingOnly] = useState(false);
  /** Keyed by username as stored, and kept across pages and searches. */
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [removing, setRemoving] = useState<WhitelistRow[] | null>(null);

  const onError = (error: unknown) =>
    showToast({
      message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
      status: 'error',
    });

  const detailMutation = useTarsSsoWhitelistMutation({
    onSuccess: (result) => setDetails(result.users ?? []),
    onError,
  });
  /** The user table answers without the directory, so names show while the lookup above runs. */
  const accountsMutation = useTarsSsoWhitelistAccountsMutation({
    onSuccess: (result) =>
      setAccountNames(
        new Map(
          (result.users ?? [])
            .filter((user) => user.display_name)
            .map((user) => [user.username.toLowerCase(), user.display_name ?? '']),
        ),
      ),
  });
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

  /** Resolving needs a live LDAP bind, so it only runs when there is a list to resolve. */
  const loadDetails = detailMutation.mutate;
  const loadAccounts = accountsMutation.mutate;
  useEffect(() => {
    setDetails([]);
    setAccountNames(new Map());
    if (usernames.length === 0) {
      return;
    }
    loadAccounts({ users: usernames });
    loadDetails({
      whitelist_users: usernamesToWhitelist(usernames),
      ...connectionPayload(config),
    });
  }, [config, usernames, loadDetails, loadAccounts]);

  const allRows = useMemo(
    () => toWhitelistRows(usernames, details, accountNames),
    [usernames, details, accountNames],
  );
  const missingCount = useMemo(() => allRows.filter((row) => row.missing).length, [allRows]);
  /** The filter lets go by itself once nothing is left to show under it. */
  const showMissingOnly = missingOnly && missingCount > 0;

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = allRows.filter(
      (row) => (!showMissingOnly || row.missing) && (!query || matchesWhitelistSearch(row, query)),
    );
    return sortWhitelistRows(filtered, sort);
  }, [allRows, search, showMissingOnly, sort]);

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

  const confirmRemove = () => {
    if (!removing) {
      return;
    }
    const names = removing.map((row) => row.username);
    const gone = new Set(names);
    saveList(
      usernames.filter((name) => !gone.has(name)),
      () => {
        setSelection(names, false);
        setRemoving(null);
      },
    );
  };

  const handleExport = () => {
    const headers = [
      localize('com_ui_tars_users_username'),
      localize('com_ui_tars_users_display_name'),
      localize('com_ui_tars_sso_whitelist_ou'),
      localize('com_auth_email'),
    ];
    const csvRows = rows.map((row) => [row.username, row.displayName, row.ou, row.email]);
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
        {missingCount > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Chip
              tone="warning"
              leading={<TriangleAlert className="size-3.5" aria-hidden="true" />}
            >
              {localize('com_ui_tars_sso_whitelist_missing_count', { count: missingCount })}
            </Chip>
            <Button
              size="sm"
              variant="outline"
              aria-pressed={showMissingOnly}
              onClick={() => {
                setMissingOnly(!showMissingOnly);
                setPage(0);
              }}
            >
              {localize(
                showMissingOnly
                  ? 'com_ui_tars_sso_whitelist_show_all'
                  : 'com_ui_tars_sso_whitelist_missing_only',
              )}
            </Button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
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
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={handleBrowse} disabled={treeMutation.isLoading}>
            {treeMutation.isLoading ? (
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
          {selectedRows.length > 0 && (
            <div
              className="bg-surface-secondary border-border-light flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm"
              aria-live="polite"
            >
              <span className="text-text-primary font-medium">
                {localize('com_ui_tars_sso_whitelist_selected', { count: selectedRows.length })}
              </span>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setRemoving(selectedRows)}
                disabled={updateMutation.isLoading}
              >
                <Trash2 className="icon-sm mr-1" aria-hidden="true" />
                {localize('com_ui_tars_sso_whitelist_remove')}
              </Button>
              <Button size="sm" variant="ghost" onClick={clearSelection}>
                {localize('com_ui_tars_sso_whitelist_clear_selection')}
              </Button>
              <span className="ml-auto">{selectAllHint()}</span>
            </div>
          )}

          <div className="border-border-light overflow-x-auto rounded-lg border">
            <table className="w-full table-fixed text-sm">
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
                    className="w-[32%]"
                  />
                  <SortHeader
                    field="displayName"
                    label={localize('com_ui_tars_users_display_name')}
                    sort={sort}
                    onSort={toggleSort}
                    className="w-[28%]"
                  />
                  <SortHeader
                    field="ou"
                    label={localize('com_ui_tars_sso_whitelist_ou')}
                    sort={sort}
                    onSort={toggleSort}
                  />
                  <th className="w-20 px-3 py-2 text-right font-medium">
                    {localize('com_ui_actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {pagedRows.length === 0 && (
                  <tr className="border-border-light border-t">
                    <td colSpan={5} className="text-text-secondary px-3 py-8 text-center">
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
                          loading={accountsMutation.isLoading || detailMutation.isLoading}
                        />
                      </td>
                      <td className="text-text-secondary px-3 py-2 break-words">
                        <CellValue value={user.ou} loading={detailMutation.isLoading} />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end">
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
          onConfirm={(next) => {
            saveList(next);
            setTreeOpen(false);
          }}
          onOpenChange={(open) => !open && setTreeOpen(false)}
        />
      )}

      {removing && (
        <RemoveWhitelistModal
          rows={removing}
          restricted={config.ldap_enable_whitelist === true}
          isLoading={updateMutation.isLoading}
          onConfirm={confirmRemove}
          onOpenChange={(open) => !open && setRemoving(null)}
        />
      )}
    </section>
  );
}
