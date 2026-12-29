import type {
  TTarsWhitelistUser,
  TTarsWhitelistGroup,
  TTarsWhitelistAccount,
} from 'librechat-data-provider';
import type { WhitelistRow } from '../rows';
import {
  ANY_GROUP,
  isCreatable,
  groupChoices,
  provisionPlan,
  addedUsernames,
  nextGroupChange,
  NO_MANUAL_GROUP,
  toWhitelistRows,
  sortWhitelistRows,
  whitelistGroupOptions,
  matchesWhitelistGroup,
  matchesWhitelistSearch,
  matchesWhitelistStatus,
} from '../rows';

const row = (username: string, displayName = '', ou = ''): WhitelistRow => ({
  username,
  displayName,
  ou,
  email: '',
  missing: false,
});

const accounts = (rows: WhitelistRow[]) => rows.map((r) => r.username);

const group = (id: string, synced = false): TTarsWhitelistGroup => ({
  id,
  name: `群組 ${id}`,
  synced,
  enabled: true,
  admin: false,
});

const withAccount = (
  username: string,
  state: TTarsWhitelistAccount['state'],
  groups: TTarsWhitelistGroup[] = [],
): WhitelistRow => ({ ...row(username), account: { username, state, groups } });

describe('toWhitelistRows', () => {
  const directory: TTarsWhitelistUser[] = [
    {
      username: 'Lab.Amy',
      ou: '資訊處',
      display_name: 'Amy (AD)',
      email: 'amy@lab.local',
      found: true,
    },
    { username: 'bk0040', ou: '業務一部', display_name: '', found: true },
    { username: 'nobody.x', ou: '', found: false },
  ];

  it('prefers the TARS display name, falls back to the directory, and keeps the stored username', () => {
    const amy: TTarsWhitelistAccount = {
      username: 'lab.amy',
      state: 'active',
      display_name: '艾咪',
      groups: [],
    };
    const rows = toWhitelistRows(
      ['lab.amy', 'bk0040', 'nobody.x', 'pending'],
      directory,
      new Map([['lab.amy', amy]]),
    );
    expect(rows).toEqual([
      {
        username: 'lab.amy',
        displayName: '艾咪',
        ou: '資訊處',
        email: 'amy@lab.local',
        missing: false,
        account: amy,
      },
      { username: 'bk0040', displayName: '', ou: '業務一部', email: '', missing: false },
      { username: 'nobody.x', displayName: '', ou: '', email: '', missing: true },
      { username: 'pending', displayName: '', ou: '', email: '', missing: false },
    ]);
  });

  it('uses the directory name when TARS has none', () => {
    const [amy] = toWhitelistRows(['lab.amy'], directory, new Map());
    expect(amy.displayName).toBe('Amy (AD)');
  });
});

describe('matchesWhitelistSearch', () => {
  const amy = row('lab.amy', 'Amy Lab', '資訊處');

  it.each([
    ['account', 'lab.a'],
    ['display name', 'amy l'],
    ['unit', '資訊'],
  ])('matches on %s', (_field, query) => {
    expect(matchesWhitelistSearch(amy, query)).toBe(true);
  });

  it('does not match the email or unrelated text', () => {
    expect(matchesWhitelistSearch({ ...amy, email: 'zzz@lab.local' }, 'zzz')).toBe(false);
  });
});

describe('sortWhitelistRows', () => {
  const rows = [
    row('bk0010', '王小明', '業務一部'),
    row('bk0002', '', '資訊處'),
    row('BK0001', '陳大文', ''),
  ];

  it('orders accounts by number value and ignores case', () => {
    expect(accounts(sortWhitelistRows(rows, { field: 'username', asc: true }))).toEqual([
      'BK0001',
      'bk0002',
      'bk0010',
    ]);
    expect(accounts(sortWhitelistRows(rows, { field: 'username', asc: false }))).toEqual([
      'bk0010',
      'bk0002',
      'BK0001',
    ]);
  });

  it('keeps blank values last in both directions', () => {
    expect(accounts(sortWhitelistRows(rows, { field: 'displayName', asc: true })).at(-1)).toBe(
      'bk0002',
    );
    expect(accounts(sortWhitelistRows(rows, { field: 'displayName', asc: false })).at(-1)).toBe(
      'bk0002',
    );
    expect(accounts(sortWhitelistRows(rows, { field: 'ou', asc: false })).at(-1)).toBe('BK0001');
  });

  it('breaks ties by account and leaves the input untouched', () => {
    const tied = [row('b', '', 'X'), row('a', '', 'X')];
    expect(accounts(sortWhitelistRows(tied, { field: 'ou', asc: false }))).toEqual(['a', 'b']);
    expect(accounts(tied)).toEqual(['b', 'a']);
  });

  it('puts accounts that need attention first, and unknown ones last in both directions', () => {
    const mixed = [
      row('unknown'),
      withAccount('on', 'active'),
      withAccount('off', 'inactive'),
      withAccount('local', 'local'),
      withAccount('new', 'none'),
    ];
    expect(accounts(sortWhitelistRows(mixed, { field: 'account', asc: true }))).toEqual([
      'new',
      'local',
      'off',
      'on',
      'unknown',
    ]);
    expect(accounts(sortWhitelistRows(mixed, { field: 'account', asc: false }))).toEqual([
      'on',
      'off',
      'local',
      'new',
      'unknown',
    ]);
  });
});

describe('matchesWhitelistStatus', () => {
  it('never counts an account that was not read as not created', () => {
    expect(matchesWhitelistStatus(row('unknown'), 'none')).toBe(false);
    expect(matchesWhitelistStatus(withAccount('new', 'none'), 'none')).toBe(true);
  });

  it("groups local and other directories' accounts under the same-name warning", () => {
    expect(matchesWhitelistStatus(withAccount('a', 'local'), 'conflict')).toBe(true);
    expect(matchesWhitelistStatus(withAccount('b', 'other_ad'), 'conflict')).toBe(true);
    expect(matchesWhitelistStatus(withAccount('c', 'active'), 'conflict')).toBe(false);
  });

  it('finds accounts gone from the directory whatever their TARS account is', () => {
    const gone = { ...withAccount('gone', 'active'), missing: true };
    expect(matchesWhitelistStatus(gone, 'missing')).toBe(true);
    expect(matchesWhitelistStatus(gone, 'active')).toBe(true);
  });
});

describe('group filter', () => {
  const rows = [
    withAccount('both', 'active', [group('2'), group('ad', true)]),
    withAccount('ad-only', 'inactive', [group('ad', true)]),
    withAccount('empty', 'active'),
    withAccount('new', 'none'),
    withAccount('local', 'local'),
    withAccount('ten', 'active', [group('10'), group('2')]),
    row('unknown'),
  ];
  const matching = (id: string) =>
    accounts(rows.filter((entry) => matchesWhitelistGroup(entry, id)));

  it('keeps every row until a group is picked', () => {
    expect(matching(ANY_GROUP)).toHaveLength(rows.length);
  });

  it('lists the accounts still in no hand-made group, leaving out those not created', () => {
    expect(matching(NO_MANUAL_GROUP)).toEqual(['ad-only', 'empty']);
  });

  it('matches one group by id', () => {
    expect(matching('2')).toEqual(['both', 'ten']);
  });

  it('offers only groups in use, hand-made ones first, with their row counts', () => {
    expect(whitelistGroupOptions(rows).map(({ id, count }) => [id, count])).toEqual([
      ['2', 2],
      ['10', 1],
      ['ad', 2],
    ]);
  });
});

describe('addedUsernames', () => {
  it('lists only the new names, ignoring letter case', () => {
    expect(addedUsernames(['Lab.Amy', 'ben'], ['lab.amy', 'cindy'])).toEqual(['cindy']);
  });
});

describe('provisionPlan', () => {
  const rows = [
    withAccount('new', 'none'),
    { ...withAccount('gone', 'none'), missing: true },
    withAccount('active', 'active'),
    withAccount('disabled', 'inactive'),
    withAccount('local', 'local'),
    withAccount('taipei', 'other_ad'),
    row('unknown'),
  ];

  it('counts what a batch will do to each row', () => {
    expect(provisionPlan(rows)).toEqual({
      create: 1,
      existing: 2,
      inactive: 1,
      skip: 3,
      unknown: 1,
    });
  });

  it('creates accounts only for people the directory has and TARS does not', () => {
    expect(accounts(rows.filter(isCreatable))).toEqual(['new', 'unknown']);
  });
});

describe('groupChoices', () => {
  const closed = { ...group('closed'), enabled: false };

  it('lists the groups in use first with their head count, disabled ones included', () => {
    const rows = [
      withAccount('one', 'active', [group('b'), closed, group('ad', true)]),
      withAccount('two', 'active', [group('b')]),
    ];

    expect(
      groupChoices([group('a'), group('b')], rows).map(({ id, count }) => [id, count]),
    ).toEqual([
      ['b', 2],
      ['closed', 1],
      ['a', 0],
    ]);
  });
});

describe('nextGroupChange', () => {
  const steps = (count: number, total: number, enabled = true) => {
    const choice = { ...group('a'), enabled, count };
    const first = nextGroupChange(choice, total);
    const second = nextGroupChange(choice, total, first);
    return [first, second];
  };

  it('skips the steps that would change nobody', () => {
    expect(steps(0, 3)).toEqual(['add', undefined]);
    expect(steps(3, 3)).toEqual(['remove', undefined]);
    expect(steps(1, 3)).toEqual(['add', 'remove']);
    expect(steps(0, 0)).toEqual([undefined, undefined]);
  });

  it('only takes people out of a disabled group', () => {
    expect(steps(1, 3, false)).toEqual(['remove', undefined]);
  });
});
