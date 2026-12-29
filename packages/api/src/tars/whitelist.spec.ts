import type { TarsUserGroup } from './groups';
import type { TarsSsoConfig } from './sso';
import type { TarsAccount } from './users';
import { fetchTarsWhitelistAccounts, provisionTarsAdAccounts } from './whitelist';

const BASE_URL = 'http://tars.test';
const LAB = 'ad-lab';

const account = (
  id: string,
  username: string,
  rest: Partial<TarsAccount> = {},
): Partial<TarsAccount> => ({
  id,
  username,
  display_name: `${username} name`,
  status: 'active',
  is_sso_user: true,
  sso_config_id: LAB,
  user_group_id: null,
  ...rest,
});

const groups: TarsUserGroup[] = [
  { id: 'a', name: 'A', role_id: '99', status: 1 },
  { id: 'admins', name: 'Admins', role_id: '99,1', status: 1 },
  { id: 'closed', name: 'Closed', status: 0 },
  { id: 'sales', name: 'Sales', status: 1, is_syncbyad: true, sso_config_id: LAB },
];

const config = (id: string, name: string, status = 1): TarsSsoConfig => ({
  id,
  status,
  ldap_name: name,
  sso_type_id: '1',
  sso_type_name: 'LDAP',
});

/** Answers each pwc_tars endpoint the lookup reads; `failing` answers 500 instead. */
function mockTars(users: Partial<TarsAccount>[], failing?: string) {
  const bodies: Record<string, unknown> = {
    '/api/user_settings/get_users': { users },
    '/api/user_settings/get_user_group_by_filter': { success: true, data: groups },
    '/api/settings/get_sso_settings': {
      success: true,
      data: [config(LAB, 'LAB'), config('ad-taipei', 'Taipei'), config('ad-old', 'Old', 0)],
    },
  };
  return jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const { pathname } = new URL(String(input));
    const ok = pathname !== failing;
    return { ok, status: ok ? 200 : 500, json: async () => bodies[pathname] } as Response;
  });
}

describe('fetchTarsWhitelistAccounts', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('tells enabled, disabled and missing accounts apart, ignoring letter case', async () => {
    mockTars([account('1', 'lab.amy'), account('2', 'Lab.Ben', { status: 'inactive' })]);

    const { users: result } = await fetchTarsWhitelistAccounts(
      'admin',
      LAB,
      ['LAB.amy', 'lab.ben', 'nobody'],
      BASE_URL,
    );

    expect(result).toEqual([
      {
        username: 'LAB.amy',
        state: 'active',
        user_id: '1',
        display_name: 'lab.amy name',
        groups: [],
      },
      {
        username: 'lab.ben',
        state: 'inactive',
        user_id: '2',
        display_name: 'Lab.Ben name',
        groups: [],
      },
      { username: 'nobody', state: 'none', groups: [] },
    ]);
  });

  it('describes each group and drops ids whose group is gone', async () => {
    mockTars([account('1', 'amy', { user_group_id: 'a, admins,closed,sales,deleted' })]);

    const {
      users: [amy],
    } = await fetchTarsWhitelistAccounts('admin', LAB, ['amy'], BASE_URL);

    expect(amy.groups).toEqual([
      { id: 'a', name: 'A', synced: false, enabled: true, admin: false },
      { id: 'admins', name: 'Admins', synced: false, enabled: true, admin: true },
      { id: 'closed', name: 'Closed', synced: false, enabled: false, admin: false },
      { id: 'sales', name: 'Sales', synced: true, enabled: true, admin: false },
    ]);
  });

  it("keeps someone else's name and groups off a same-name account", async () => {
    mockTars([
      account('1', 'local.one', { is_sso_user: false, sso_config_id: null, user_group_id: 'a' }),
      account('2', 'taipei.one', { sso_config_id: 'ad-taipei', user_group_id: 'a' }),
    ]);

    const { users: result } = await fetchTarsWhitelistAccounts(
      'admin',
      LAB,
      ['local.one', 'taipei.one'],
      BASE_URL,
    );

    expect(result).toEqual([
      { username: 'local.one', state: 'local', user_id: '1', groups: [] },
      { username: 'taipei.one', state: 'other_ad', user_id: '2', ad_name: 'Taipei', groups: [] },
    ]);
  });

  /** A disabled or deleted directory signs nobody in, so pwc_tars treats its accounts as free. */
  it.each([['ad-old'], ['ad-deleted'], [null]])(
    'treats an AD account of %s as this directory can use it',
    async (sso_config_id) => {
      mockTars([account('1', 'amy', { sso_config_id })]);

      const {
        users: [amy],
      } = await fetchTarsWhitelistAccounts('admin', LAB, ['amy'], BASE_URL);

      expect(amy.state).toBe('active');
    },
  );

  it("picks this directory's account among same-name ones, wherever it is listed", async () => {
    const local = account('1', 'amy', { is_sso_user: false, sso_config_id: null });
    const taipei = account('2', 'amy', { sso_config_id: 'ad-taipei' });
    const lab = account('3', 'amy');

    for (const users of [
      [local, taipei, lab],
      [lab, taipei, local],
    ]) {
      mockTars(users);
      const {
        users: [amy],
      } = await fetchTarsWhitelistAccounts('admin', LAB, ['amy'], BASE_URL);
      expect([amy.user_id, amy.state]).toEqual(['3', 'active']);
    }

    mockTars([local, taipei]);
    const {
      users: [amy],
    } = await fetchTarsWhitelistAccounts('admin', LAB, ['amy'], BASE_URL);
    expect([amy.user_id, amy.state]).toEqual(['2', 'other_ad']);
  });

  /** Half an answer would show accounts as not created, or groups as missing. */
  it.each([
    '/api/user_settings/get_users',
    '/api/user_settings/get_user_group_by_filter',
    '/api/settings/get_sso_settings',
  ])('fails as a whole when %s fails', async (path) => {
    mockTars([account('1', 'amy')], path);

    await expect(fetchTarsWhitelistAccounts('admin', LAB, ['amy'], BASE_URL)).rejects.toThrow();
  });

  it("marks the signed-in admin's own account and no other", async () => {
    mockTars([account('admin', 'amy'), account('2', 'ben')]);

    const { users } = await fetchTarsWhitelistAccounts('admin', LAB, ['amy', 'ben'], BASE_URL);

    expect(users.map((user) => user.is_self)).toEqual([true, undefined]);
  });

  it('offers only enabled groups made by hand, even with nobody on the list', async () => {
    mockTars([]);

    const result = await fetchTarsWhitelistAccounts('admin', LAB, [], BASE_URL);

    expect(result.users).toEqual([]);
    expect(result.groups.map(({ id, admin }) => [id, admin])).toEqual([
      ['a', false],
      ['admins', true],
    ]);
  });
});

describe('provisionTarsAdAccounts', () => {
  const answer = {
    results: [{ username: 'amy', status: 'created', reason: null, message: '' }],
    summary: { created: 1, updated: 0, unchanged: 0, skipped: 0, failed: 0 },
  };
  const respond = (status: number, body: unknown) =>
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: status < 400,
      status,
      json: async () => body,
    } as Response);

  const originalSecret = process.env.TARS_JWT_SECRET;

  beforeEach(() => {
    process.env.TARS_JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256';
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalSecret == null) {
      delete process.env.TARS_JWT_SECRET;
    } else {
      process.env.TARS_JWT_SECRET = originalSecret;
    }
  });

  it('sends the batch and returns the outcome of each person', async () => {
    const fetchMock = respond(200, { success: true, data: answer });

    const result = await provisionTarsAdAccounts(
      'admin',
      LAB,
      { usernames: ['amy'], add_group_ids: ['a'], remove_group_ids: ['b'], create_missing: true },
      BASE_URL,
    );

    expect(result).toEqual(answer);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`${BASE_URL}/api/settings/provision_ad_accounts`);
    expect(new Headers(init?.headers).get('Authorization')).toMatch(/^Bearer /);
    expect(JSON.parse(String(init?.body))).toEqual({
      config_id: LAB,
      usernames: ['amy'],
      add_group_ids: ['a'],
      remove_group_ids: ['b'],
      create_missing: true,
    });
  });

  it('creates nobody unless asked to', async () => {
    const fetchMock = respond(200, { success: true, data: answer });

    await provisionTarsAdAccounts('admin', LAB, { usernames: ['amy'] }, BASE_URL);

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).create_missing).toBe(false);
  });

  it("passes on pwc_tars's reason when the whole batch is turned down", async () => {
    respond(400, { success: false, message: '群組「A」已停用' });

    await expect(
      provisionTarsAdAccounts('admin', LAB, { usernames: ['amy'] }, BASE_URL),
    ).rejects.toMatchObject({ status: 400, serverMessage: '群組「A」已停用' });
  });
});
