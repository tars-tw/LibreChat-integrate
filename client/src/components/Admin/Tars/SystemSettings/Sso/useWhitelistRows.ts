import { useEffect, useMemo, useState } from 'react';
import type { TTarsSsoConfig, TTarsWhitelistUser } from 'librechat-data-provider';
import { useTarsSsoWhitelistMutation, useTarsWhitelistAccountsQuery } from '~/data-provider';
import { connectionPayload, usernamesToWhitelist, whitelistToUsernames } from '../helpers';
import { toWhitelistRows } from './rows';

/**
 * The whitelist of one AD configuration, each entry with its TARS account and directory
 * details. The user table answers without the directory, so accounts show while the slower
 * directory lookup still runs, and also when it fails.
 */
export default function useWhitelistRows(
  config?: TTarsSsoConfig,
  onDirectoryError?: (error: unknown) => void,
) {
  const usernames = useMemo(
    () => whitelistToUsernames(config?.ldap_whitelist_users),
    [config?.ldap_whitelist_users],
  );
  const [details, setDetails] = useState<TTarsWhitelistUser[]>([]);
  const detailMutation = useTarsSsoWhitelistMutation({ onError: onDirectoryError });
  const accountsQuery = useTarsWhitelistAccountsQuery(config?.id ?? '', usernames);
  const accounts = useMemo(
    () =>
      new Map((accountsQuery.data?.users ?? []).map((user) => [user.username.toLowerCase(), user])),
    [accountsQuery.data],
  );

  /** Resolving needs a live LDAP bind, so it only runs when there is a list to resolve. */
  const loadDetails = detailMutation.mutate;
  useEffect(() => {
    setDetails([]);
    if (!config || usernames.length === 0) {
      return;
    }
    /** Passed to the call, so only the latest one answers after the configuration changes. */
    loadDetails(
      { whitelist_users: usernamesToWhitelist(usernames), ...connectionPayload(config) },
      { onSuccess: (result) => setDetails(result.users ?? []) },
    );
  }, [config, usernames, loadDetails]);

  const rows = useMemo(
    () => toWhitelistRows(usernames, details, accounts),
    [usernames, details, accounts],
  );

  return { rows, usernames, accounts, accountsQuery, directoryLoading: detailMutation.isLoading };
}
