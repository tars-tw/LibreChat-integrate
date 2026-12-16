import type { TTarsWhitelistUser } from 'librechat-data-provider';

export type WhitelistRow = {
  username: string;
  displayName: string;
  ou: string;
  email: string;
  /** True only when the directory answered and has no such account. */
  missing: boolean;
};

export type WhitelistSortField = 'username' | 'displayName' | 'ou';

export type WhitelistSort = { field: WhitelistSortField; asc: boolean };

/**
 * One row per whitelisted username. The display name prefers pwc_tars's user
 * table (what an admin may have edited) over the directory's.
 */
export const toWhitelistRows = (
  usernames: string[],
  directory: TTarsWhitelistUser[],
  accountNames: Map<string, string>,
): WhitelistRow[] => {
  const byUsername = new Map(directory.map((user) => [user.username.toLowerCase(), user]));
  return usernames.map((username) => {
    const key = username.toLowerCase();
    const entry = byUsername.get(key);
    return {
      username,
      displayName: accountNames.get(key) || entry?.display_name || '',
      ou: entry?.ou ?? '',
      email: entry?.email ?? '',
      missing: entry?.found === false,
    };
  });
};

export const matchesWhitelistSearch = (row: WhitelistRow, query: string): boolean =>
  row.username.toLowerCase().includes(query) ||
  row.displayName.toLowerCase().includes(query) ||
  row.ou.toLowerCase().includes(query);

/** Chinese in zh-Hant order, digits by value (bk2 before bk10), case ignored. */
const collator = new Intl.Collator('zh-Hant', { numeric: true, sensitivity: 'base' });

/**
 * Sorted copy. A blank value sorts last in either direction, so flipping the
 * order never pushes the rows that have a value off the first page; ties fall
 * back to the account so the order is stable.
 */
export const sortWhitelistRows = (rows: WhitelistRow[], sort: WhitelistSort): WhitelistRow[] => {
  const direction = sort.asc ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = a[sort.field];
    const right = b[sort.field];
    if (!left !== !right) {
      return left ? -1 : 1;
    }
    return direction * collator.compare(left, right) || collator.compare(a.username, b.username);
  });
};
