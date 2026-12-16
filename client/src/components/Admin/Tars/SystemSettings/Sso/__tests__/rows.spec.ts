import type { TTarsWhitelistUser } from 'librechat-data-provider';
import type { WhitelistRow } from '../rows';
import { toWhitelistRows, sortWhitelistRows, matchesWhitelistSearch } from '../rows';

const row = (username: string, displayName = '', ou = ''): WhitelistRow => ({
  username,
  displayName,
  ou,
  email: '',
  missing: false,
});

const accounts = (rows: WhitelistRow[]) => rows.map((r) => r.username);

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
    const rows = toWhitelistRows(
      ['lab.amy', 'bk0040', 'nobody.x', 'pending'],
      directory,
      new Map([['lab.amy', '艾咪']]),
    );
    expect(rows).toEqual([
      {
        username: 'lab.amy',
        displayName: '艾咪',
        ou: '資訊處',
        email: 'amy@lab.local',
        missing: false,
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
});
