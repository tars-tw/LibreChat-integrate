import type {
  TTarsWhitelistUser,
  TTarsWhitelistGroup,
  TTarsWhitelistAccount,
  TTarsWhitelistAccountState,
} from 'librechat-data-provider';

export type WhitelistRow = {
  username: string;
  displayName: string;
  ou: string;
  email: string;
  /** True only when the directory answered and has no such account. */
  missing: boolean;
  /** Absent until pwc_tars answers, which is not the same as having no account. */
  account?: TTarsWhitelistAccount;
};

export type WhitelistSortField = 'username' | 'displayName' | 'ou' | 'account';

export type WhitelistSort = { field: WhitelistSortField; asc: boolean };

/** Chinese in zh-Hant order, digits by value (bk2 before bk10), case ignored. */
const collator = new Intl.Collator('zh-Hant', { numeric: true, sensitivity: 'base' });

/**
 * One row per whitelisted username. The display name prefers pwc_tars's user
 * table (what an admin may have edited) over the directory's.
 */
export const toWhitelistRows = (
  usernames: string[],
  directory: TTarsWhitelistUser[],
  accounts: Map<string, TTarsWhitelistAccount>,
): WhitelistRow[] => {
  const byUsername = new Map(directory.map((user) => [user.username.toLowerCase(), user]));
  return usernames.map((username) => {
    const key = username.toLowerCase();
    const entry = byUsername.get(key);
    const account = accounts.get(key);
    return {
      username,
      displayName: account?.display_name || entry?.display_name || '',
      ou: entry?.ou ?? '',
      email: entry?.email ?? '',
      missing: entry?.found === false,
      ...(account && { account }),
    };
  });
};

/** The usernames of `next` that `previous` lacks; AD does not tell upper from lower case. */
export const addedUsernames = (previous: string[], next: string[]): string[] => {
  const known = new Set(previous.map((name) => name.toLowerCase()));
  return next.filter((name) => !known.has(name.toLowerCase()));
};

/** What the status buttons narrow the list to; `conflict` is someone else's account. */
export const WHITELIST_STATUSES = ['none', 'active', 'inactive', 'conflict', 'missing'] as const;

export type WhitelistStatus = (typeof WHITELIST_STATUSES)[number];

/** The status shown for an account state; two states share the same-name warning. */
export const accountStatus = (
  state: TTarsWhitelistAccountState,
): Exclude<WhitelistStatus, 'missing'> =>
  state === 'local' || state === 'other_ad' ? 'conflict' : state;

export const matchesWhitelistStatus = (row: WhitelistRow, status: WhitelistStatus): boolean => {
  if (status === 'missing') {
    return row.missing;
  }
  return row.account != null && accountStatus(row.account.state) === status;
};

/** Group filter values that are not a group id. */
export const ANY_GROUP = 'any';
export const NO_MANUAL_GROUP = 'no_manual';

export const ownsAccount = (account?: TTarsWhitelistAccount): account is TTarsWhitelistAccount =>
  account?.state === 'active' || account?.state === 'inactive';

/** An account still waiting to be put in a group by hand; one that does not exist yet is not. */
const hasNoManualGroup = ({ account }: WhitelistRow): boolean =>
  ownsAccount(account) && account.groups.every((group) => group.synced);

export const matchesWhitelistGroup = (row: WhitelistRow, group: string): boolean => {
  if (group === ANY_GROUP) {
    return true;
  }
  if (group === NO_MANUAL_GROUP) {
    return hasNoManualGroup(row);
  }
  return row.account?.groups.some(({ id }) => id === group) === true;
};

export type WhitelistGroupOption = { id: string; name: string; synced: boolean; count: number };

/** The groups the listed accounts are in, hand-made ones first, each with its row count. */
export const whitelistGroupOptions = (rows: WhitelistRow[]): WhitelistGroupOption[] => {
  const options = new Map<string, WhitelistGroupOption>();
  for (const row of rows) {
    for (const { id, name, synced } of row.account?.groups ?? []) {
      const option = options.get(id);
      if (option) {
        option.count += 1;
      } else {
        options.set(id, { id, name, synced, count: 1 });
      }
    }
  }
  return [...options.values()].sort(
    (a, b) => Number(a.synced) - Number(b.synced) || collator.compare(a.name, b.name),
  );
};

export const matchesWhitelistSearch = (row: WhitelistRow, query: string): boolean =>
  row.username.toLowerCase().includes(query) ||
  row.displayName.toLowerCase().includes(query) ||
  row.ou.toLowerCase().includes(query);

/** Whether creating accounts would act on this row, or could, while pwc_tars has not answered. */
export const isCreatable = ({ account, missing }: WhitelistRow): boolean =>
  !missing && (!account || account.state === 'none');

/** A hand-made group with how many of the chosen people are in it now. */
export type GroupChoice = TTarsWhitelistGroup & { count: number };

/**
 * The groups offered for a set of rows: those people can be put in, plus any they are in
 * already, such as a disabled one, which they can still be taken out of. Groups in use lead.
 */
export const groupChoices = (
  groups: TTarsWhitelistGroup[],
  rows: WhitelistRow[],
): GroupChoice[] => {
  const choices = new Map<string, GroupChoice>(
    groups.map((group) => [group.id, { ...group, count: 0 }]),
  );
  for (const row of rows) {
    for (const group of row.account?.groups ?? []) {
      if (group.synced) {
        continue;
      }
      const choice = choices.get(group.id);
      if (choice) {
        choice.count += 1;
      } else {
        choices.set(group.id, { ...group, count: 1 });
      }
    }
  }
  return [...choices.values()].sort(
    (a, b) => Number(b.count > 0) - Number(a.count > 0) || collator.compare(a.name, b.name),
  );
};

export type GroupChange = 'add' | 'remove';

/**
 * What the next click on a group does: put everyone in, take everyone out, then back to
 * leaving it alone, skipping the steps that would change nobody.
 */
export const nextGroupChange = (
  { enabled, count }: GroupChoice,
  total: number,
  change?: GroupChange,
): GroupChange | undefined => {
  if (!change && enabled && count < total) {
    return 'add';
  }
  return change !== 'remove' && count > 0 ? 'remove' : undefined;
};

/** What a batch will do to a set of rows, told before it runs. */
export type ProvisionPlan = {
  create: number;
  existing: number;
  /** Disabled accounts, which are also counted under `existing`. */
  inactive: number;
  /** Someone else's account under the same name, or nobody in the directory to create. */
  skip: number;
  /** Rows pwc_tars has not answered for yet, so the other counts are not final. */
  unknown: number;
};

export const provisionPlan = (rows: WhitelistRow[]): ProvisionPlan => {
  const plan: ProvisionPlan = { create: 0, existing: 0, inactive: 0, skip: 0, unknown: 0 };
  for (const { account, missing } of rows) {
    if (!account) {
      plan.unknown += 1;
    } else if (account.state === 'none') {
      plan[missing ? 'skip' : 'create'] += 1;
    } else if (ownsAccount(account)) {
      plan.existing += 1;
      plan.inactive += account.state === 'inactive' ? 1 : 0;
    } else {
      plan.skip += 1;
    }
  }
  return plan;
};

/** Accounts that need attention sort first: to be created, then same-name, disabled, enabled. */
const STATUS_ORDER: Record<Exclude<WhitelistStatus, 'missing'>, string> = {
  none: '1',
  conflict: '2',
  inactive: '3',
  active: '4',
};

const sortValue = (row: WhitelistRow, field: WhitelistSortField): string => {
  if (field !== 'account') {
    return row[field];
  }
  return row.account ? STATUS_ORDER[accountStatus(row.account.state)] : '';
};

/**
 * Sorted copy. A blank value sorts last in either direction, so flipping the
 * order never pushes the rows that have a value off the first page; ties fall
 * back to the account so the order is stable.
 */
export const sortWhitelistRows = (rows: WhitelistRow[], sort: WhitelistSort): WhitelistRow[] => {
  const direction = sort.asc ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = sortValue(a, sort.field);
    const right = sortValue(b, sort.field);
    if (!left !== !right) {
      return left ? -1 : 1;
    }
    return direction * collator.compare(left, right) || collator.compare(a.username, b.username);
  });
};
