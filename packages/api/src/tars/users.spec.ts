jest.mock('@librechat/data-schemas', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
  },
}));

import {
  fetchTarsUsers,
  createTarsUser,
  deleteTarsUser,
  updateTarsUser,
  sendTarsHeartbeat,
  bulkImportTarsUsers,
  resetTarsUserPassword,
  unlockTarsUserLogin,
  bulkUpdateTarsUsers,
  bulkDeleteTarsUsers,
  fetchTarsAdWhitelist,
  searchTarsPrincipals,
  fetchTarsUsersForAdmin,
  fetchTarsUserPrepareData,
} from './users';
import type { TarsAccount } from './users';
import { TarsGuardError } from './client';

const BASE_URL = 'http://tars.test';

const buildResponse = (status: number, body: unknown): Response =>
  ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  }) as Response;

const account = (id: string, username: string): TarsAccount => ({
  id,
  username,
  email: `${username}@example.com`,
  role_id: 1,
  user_group_id: 'g1',
  display_name: username,
  status: 'active',
});

const parseBody = (fetchMock: jest.SpyInstance, call = 0): Record<string, unknown> =>
  JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);

describe('fetchTarsUsers', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns the users array from get_users', async () => {
    const users = [account('u1', 'alice'), account('u2', 'bob')];
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { users }));

    await expect(fetchTarsUsers(BASE_URL)).resolves.toEqual(users);
    expect(fetchMock).toHaveBeenCalledWith(
      `${BASE_URL}/api/user_settings/get_users`,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('defaults to [] when the response omits users', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, {}));
    await expect(fetchTarsUsers(BASE_URL)).resolves.toEqual([]);
  });
});

describe('sendTarsHeartbeat', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('posts the account id to the pwc_tars heartbeat', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { status: 'ok' }));

    await sendTarsHeartbeat('u1', BASE_URL);
    expect(fetchMock).toHaveBeenCalledWith(
      `${BASE_URL}/api/user_settings/heartbeat`,
      expect.objectContaining({ method: 'POST' }),
    );
    expect(parseBody(fetchMock)).toEqual({ user_id: 'u1' });
  });

  it('skips accounts that are not linked to pwc_tars', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');
    await sendTarsHeartbeat(undefined, BASE_URL);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects when pwc_tars does not know the account', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(404, { error: 'User not found' }));
    await expect(sendTarsHeartbeat('ghost', BASE_URL)).rejects.toMatchObject({ status: 404 });
  });
});

describe('searchTarsPrincipals', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('filters by username/display name/email and maps to TPrincipalSearchResult', async () => {
    const users = [account('u1', 'alice'), account('u2', 'bob')];
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { users }));

    const results = await searchTarsPrincipals('alice', 10, BASE_URL);

    expect(results).toEqual([
      {
        id: null,
        type: 'user',
        name: 'alice',
        email: 'alice@example.com',
        username: 'alice',
        avatar: undefined,
        provider: 'tars',
        source: 'tars',
        idOnTheSource: 'u1',
      },
    ]);
  });

  it.each(['', '   ', null])('names a person with display name %j by username', async (name) => {
    const users = [{ ...account('u1', 'alice'), display_name: name }];
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { users }));

    const [result] = await searchTarsPrincipals('alice', 10, BASE_URL);

    expect(result.name).toBe('alice');
  });

  it('excludes inactive accounts', async () => {
    const inactive = { ...account('u3', 'carol'), status: 'disabled' };
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { users: [inactive] }));

    await expect(searchTarsPrincipals('carol', 10, BASE_URL)).resolves.toEqual([]);
  });

  it('caps the number of matches at limit', async () => {
    const users = [account('u1', 'alice1'), account('u2', 'alice2'), account('u3', 'alice3')];
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { users }));

    const results = await searchTarsPrincipals('alice', 2, BASE_URL);

    expect(results).toHaveLength(2);
  });

  it('returns [] for a blank query without calling pwc_tars', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');

    await expect(searchTarsPrincipals('   ', 10, BASE_URL)).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('fetchTarsUserPrepareData', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('combines roles, groups and SSO status', async () => {
    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url.includes('get_roles')) {
        return Promise.resolve(buildResponse(200, { roles: [{ id: 1, name: 'Admin' }] }));
      }
      if (url.includes('get_user_group_by_filter')) {
        return Promise.resolve(buildResponse(200, { data: [{ id: 'g1', name: 'Finance' }] }));
      }
      return Promise.resolve(buildResponse(200, { enabled: true, type: '1' }));
    });

    await expect(fetchTarsUserPrepareData('u1', BASE_URL)).resolves.toEqual({
      roles: [{ id: 1, name: 'Admin' }],
      userGroups: [{ id: 'g1', name: 'Finance' }],
      sso: { enabled: true, type: '1' },
    });
  });

  it('degrades each source independently when pwc_tars fails', async () => {
    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      if (String(input).includes('get_roles')) {
        return Promise.resolve(buildResponse(200, { roles: [{ id: 1, name: 'Admin' }] }));
      }
      return Promise.resolve(buildResponse(500, {}));
    });

    await expect(fetchTarsUserPrepareData('u1', BASE_URL)).resolves.toEqual({
      roles: [{ id: 1, name: 'Admin' }],
      userGroups: [],
      sso: { enabled: false, type: null },
    });
  });
});

describe('user mutations', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('stamps the operator on create, delete and bulk calls', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { user: account('u1', 'alice'), deleted_count: 2 }));

    await createTarsUser('admin', { username: 'alice' }, BASE_URL);
    expect(parseBody(fetchMock, 0)).toMatchObject({ username: 'alice', created_by: 'admin' });

    await deleteTarsUser('admin', 'u1', BASE_URL);
    expect(parseBody(fetchMock, 1)).toEqual({ deleted_by: 'admin' });

    await bulkUpdateTarsUsers('admin', ['u1', 'u2'], { status: 'inactive' }, BASE_URL);
    expect(parseBody(fetchMock, 2)).toEqual({
      ids: ['u1', 'u2'],
      updates: { status: 'inactive' },
      updated_by: 'admin',
    });

    await expect(bulkDeleteTarsUsers('admin', ['u1', 'u2'], BASE_URL)).resolves.toBe(2);
    expect(parseBody(fetchMock, 3)).toEqual({ ids: ['u1', 'u2'], deleted_by: 'admin' });

    await resetTarsUserPassword('admin', 'u1', 'new-secret', BASE_URL);
    expect(parseBody(fetchMock, 4)).toEqual({
      user_id: 'u1',
      new_password: 'new-secret',
      operator_id: 'admin',
    });
  });

  it('unlocks a sign-in on pwc_tars with the operator stamped', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { user: account('u 1', 'alice') }));

    await expect(unlockTarsUserLogin('admin', 'u 1', BASE_URL)).resolves.toMatchObject({
      username: 'alice',
    });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      `${BASE_URL}/api/user_settings/unlock_login/u%201`,
    );
    expect(parseBody(fetchMock, 0)).toEqual({ unlocked_by: 'admin' });
  });
});

describe('fetchTarsUsersForAdmin', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("marks only the caller's own row", async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        buildResponse(200, { users: [account('admin', 'root'), account('u2', 'bob')] }),
      );

    const users = await fetchTarsUsersForAdmin('admin', BASE_URL);
    expect(users.map((user) => user.is_self)).toEqual([true, undefined]);
  });
});

describe('self-protection', () => {
  let fetchMock: jest.SpyInstance;
  let accounts: TarsAccount[];
  let groups: Array<{ id: string; name: string; role_id: string; status: number }>;

  const writes = () =>
    fetchMock.mock.calls.filter(([input]) => /update_user|bulk_update_users/.test(String(input)));

  beforeEach(() => {
    accounts = [{ ...account('admin', 'admin'), role_id: 1, user_group_id: null }];
    groups = [
      { id: 'g-admin', name: 'Admins', role_id: '1', status: 1 },
      { id: 'g-admin-off', name: 'Old admins', role_id: '1', status: 0 },
      { id: 'g-staff', name: 'Staff', role_id: '2', status: 1 },
    ];
    fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('get_users')) {
        return buildResponse(200, { users: accounts });
      }
      if (url.includes('get_user_group_by_filter')) {
        return buildResponse(200, { data: groups });
      }
      return buildResponse(200, { user: account('u1', 'alice'), users: [] });
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('refuses deleting the own account, alone or in bulk, without calling pwc_tars', async () => {
    await expect(deleteTarsUser('admin', 'admin', BASE_URL)).rejects.toBeInstanceOf(TarsGuardError);
    await expect(bulkDeleteTarsUsers('admin', ['u1', 'admin'], BASE_URL)).rejects.toThrow(
      '不可刪除當前登入的帳號',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses disabling the own account without calling pwc_tars', async () => {
    await expect(
      updateTarsUser('admin', 'admin', { status: 'inactive' }, BASE_URL),
    ).rejects.toThrow('不可停用當前登入的帳號');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses demoting the own account when no enabled group carries an admin role', async () => {
    await expect(updateTarsUser('admin', 'admin', { role_id: '2' }, BASE_URL)).rejects.toThrow(
      '不可移除當前登入帳號的管理員權限',
    );
    await expect(
      bulkUpdateTarsUsers('admin', ['u1', 'admin'], { role_id: '' }, BASE_URL),
    ).rejects.toThrow('不可移除當前登入帳號的管理員權限');
    await expect(
      updateTarsUser('admin', 'admin', { role_id: '2', user_group_id: 'g-admin-off' }, BASE_URL),
    ).rejects.toThrow('不可移除當前登入帳號的管理員權限');
    expect(writes()).toHaveLength(0);
  });

  it('lets the admin edit their own account while keeping an admin role', async () => {
    await updateTarsUser(
      'admin',
      'admin',
      { role_id: '1', status: 'active', user_group_id: 'g2' },
      BASE_URL,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('lets an admin through an enabled group save their own account with a plain role', async () => {
    accounts = [{ ...account('admin', 'admin'), role_id: 2, user_group_id: 'g-admin' }];

    await updateTarsUser(
      'admin',
      'admin',
      { display_name: 'Admin', role_id: '2', user_group_id: 'g-admin,g-staff', status: 'active' },
      BASE_URL,
    );
    await updateTarsUser('admin', 'admin', { role_id: null }, BASE_URL);
    expect(writes()).toHaveLength(2);
  });

  it('refuses leaving the last group that makes the own account an admin', async () => {
    accounts = [{ ...account('admin', 'admin'), role_id: 2, user_group_id: 'g-admin' }];

    await expect(
      updateTarsUser('admin', 'admin', { user_group_id: 'g-staff' }, BASE_URL),
    ).rejects.toThrow('不可移除當前登入帳號的管理員權限');
    await expect(
      bulkUpdateTarsUsers('admin', ['admin'], { user_group_id: '' }, BASE_URL),
    ).rejects.toThrow('不可移除當前登入帳號的管理員權限');
    expect(writes()).toHaveLength(0);
  });

  it('lets the admin demote or disable another admin', async () => {
    await updateTarsUser('admin', 'other-admin', { role_id: '2' }, BASE_URL);
    await bulkUpdateTarsUsers('admin', ['other-admin'], { status: 'inactive' }, BASE_URL);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('fetchTarsAdWhitelist', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('splits the LDAP whitelist and drops names already provisioned as SSO users', async () => {
    const provisioned: TarsAccount = {
      ...account('u9', 'Bob'),
      is_sso_user: true,
      email: 'Carol@corp.example',
    };
    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      if (String(input).includes('get_users')) {
        return Promise.resolve(
          buildResponse(200, { users: [provisioned, account('u1', 'alice')] }),
        );
      }
      return Promise.resolve(
        buildResponse(200, {
          data: [
            { sso_type_id: 2, ldap_whitelist_users: 'ignored' },
            { sso_type_id: '1', ldap_whitelist_users: ' alice; bob ;; carol ; dave ' },
          ],
        }),
      );
    });

    await expect(fetchTarsAdWhitelist('u1', BASE_URL)).resolves.toEqual(['alice', 'dave']);
  });

  it('returns [] when no LDAP config is present', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { data: [] }));
    await expect(fetchTarsAdWhitelist('u1', BASE_URL)).resolves.toEqual([]);
  });
});

describe('bulkImportTarsUsers', () => {
  it('names the admin, so a decrypted workbook is audited under them', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, {}));
    const file = { buffer: Buffer.from('IGEFx'), filename: 'users.xlsx', mimetype: 'text/plain' };
    await expect(bulkImportTarsUsers(file, 'admin-1', BASE_URL)).resolves.toMatchObject({
      ok: true,
    });
    expect((fetchSpy.mock.calls[0][1]?.body as FormData).get('operator_id')).toBe('admin-1');
  });
});
