import { useEffect, useMemo, useState } from 'react';
import { Download, ListTree, Search, Trash2, UserCheck, UserX } from 'lucide-react';
import { Chip, Input, Button, Dropdown, Spinner, useToastContext } from '@librechat/client';
import type { TTarsSsoConfig, TTarsWhitelistUser } from 'librechat-data-provider';
import {
  useTarsLdapTreeMutation,
  useTarsSsoWhitelistMutation,
  useUpdateTarsSsoConfigMutation,
} from '~/data-provider';
import { connectionPayload, usernamesToWhitelist, whitelistToUsernames } from '../helpers';
import { downloadBlob, toCsvBlob, toDateValue } from '../../Users/helpers';
import { useLocalize } from '~/hooks';
import LdapTreeModal from './Tree';

const errorMessage = (error: unknown): string | undefined =>
  (error as { response?: { data?: { error?: string } } })?.response?.data?.error;

/** Mirrors the 人員管理 page size list, so paging behaves the same across admin tables. */
const PAGE_SIZES = [10, 25, 50, 100];
const PAGE_SIZE_OPTIONS = PAGE_SIZES.map(String);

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
  const [treeOpen, setTreeOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);

  const onError = (error: unknown) =>
    showToast({
      message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
      status: 'error',
    });

  const detailMutation = useTarsSsoWhitelistMutation({
    onSuccess: (result) => setDetails(result.users ?? []),
    onError,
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
  useEffect(() => {
    setDetails([]);
    if (usernames.length === 0) {
      return;
    }
    loadDetails({
      whitelist_users: usernamesToWhitelist(usernames),
      ...connectionPayload(config),
    });
  }, [config, usernames, loadDetails]);

  const rows = useMemo(() => {
    const byUsername = new Map(details.map((user) => [user.username.toLowerCase(), user]));
    const merged = usernames.map(
      (username) => byUsername.get(username.toLowerCase()) ?? { username },
    );
    const query = search.trim().toLowerCase();
    if (!query) {
      return merged;
    }
    return merged.filter(
      (user) =>
        user.username.toLowerCase().includes(query) ||
        (user.ou ?? '').toLowerCase().includes(query),
    );
  }, [details, usernames, search]);

  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const pagedRows = useMemo(
    () => rows.slice(currentPage * pageSize, currentPage * pageSize + pageSize),
    [rows, currentPage, pageSize],
  );

  const saveList = (next: string[]) =>
    updateMutation.mutate({
      id: config.id,
      data: { ldap_whitelist_users: usernamesToWhitelist(next) },
    });

  const handleExport = () => {
    const headers = [
      localize('com_ui_tars_users_username'),
      localize('com_ui_tars_sso_whitelist_ou'),
      localize('com_auth_email'),
    ];
    const csvRows = rows.map((user) => [user.username, user.ou ?? '', user.email ?? '']);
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

  return (
    <section className="space-y-3" aria-labelledby={`tars-whitelist-title-${config.id}`}>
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative w-56 max-w-full">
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
          <div className="border-border-light overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-surface-secondary text-text-secondary text-left">
                <tr>
                  <th className="px-3 py-2 font-medium">
                    {localize('com_ui_tars_users_username')}
                  </th>
                  <th className="px-3 py-2 font-medium">
                    {localize('com_ui_tars_sso_whitelist_ou')}
                  </th>
                  <th className="px-3 py-2 text-right font-medium">{localize('com_ui_actions')}</th>
                </tr>
              </thead>
              <tbody>
                {pagedRows.map((user) => (
                  <tr key={user.username} className="border-border-light border-t">
                    <td className="text-text-primary px-3 py-2">{user.username}</td>
                    <td className="text-text-secondary px-3 py-2">{user.ou || '—'}</td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end">
                        <button
                          type="button"
                          aria-label={localize('com_ui_tars_sso_whitelist_remove')}
                          title={localize('com_ui_tars_sso_whitelist_remove')}
                          disabled={updateMutation.isLoading}
                          onClick={() =>
                            saveList(usernames.filter((name) => name !== user.username))
                          }
                          className="text-text-destructive hover:bg-surface-tertiary rounded p-1.5"
                        >
                          <Trash2 className="icon-sm" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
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
    </section>
  );
}
