jest.mock('@librechat/data-schemas', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
  },
}));

import {
  TARS_LOGIN_ACCOUNT_LOCKED,
  TARS_LOGIN_INVALID_PASSWORD,
  TARS_LOGIN_NO_DEFAULT_PERMISSION,
} from 'librechat-data-provider';
import jwt from 'jsonwebtoken';
import {
  authenticateTars,
  isTarsAdminRole,
  isTarsAdminUser,
  hasTarsAdminRole,
  TarsLicenseError,
  notifyTarsLogout,
  getTarsSsoStatus,
  hasTarsMenuAccess,
  tarsLoginAttemptOf,
  canUseTarsAdminPage,
  flattenTarsMenuKeys,
  readTarsLoginAttempt,
  parseTarsAdminRoleIds,
  TarsLoginAttemptError,
} from './tars';
import type { TarsMenuItem } from './tars';

const BASE_URL = 'http://tars.test';

const buildResponse = (status: number, body: unknown): Response =>
  ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  }) as Response;

describe('authenticateTars', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('throws when no base URL is configured', async () => {
    await expect(authenticateTars('jdoe', 'pw', false, undefined)).rejects.toThrow('TARS_AUTH_URL');
  });

  it('posts username/password and captures the full authorization context', async () => {
    const menuItems = [{ id: 100, dom_id: 'chat-application', url: null, children: [] }];
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        token: 't',
        user: {
          id: 'u1',
          username: 'jdoe',
          email: 'jdoe@example.com',
          display_name: 'John',
          status: 'active',
          role_id: 1,
          user_group_id: 'g1,g2',
        },
        menu_items: menuItems,
        librechat_menu_keys: ['admin.users', 'admin.groups'],
        role_ids: [1, 109],
        license_status: 'activate',
      }),
    );

    const user = await authenticateTars('jdoe', 'secret', false, BASE_URL);

    expect(fetchMock).toHaveBeenCalledWith(
      `${BASE_URL}/api/auth/login`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ username: 'jdoe', password: 'secret', use_sso: false }),
      }),
    );
    expect(user).toEqual({
      id: 'u1',
      username: 'jdoe',
      email: 'jdoe@example.com',
      name: 'John',
      avatar: undefined,
      status: 'active',
      licenseStatus: 'activate',
      roleId: 1,
      roleIds: [1, 109],
      groupIds: 'g1,g2',
      menuItems,
      librechatMenuKeys: ['admin.users', 'admin.groups'],
    });
  });

  it.each([
    ['falls back to the own role when pwc_tars sends no role_ids', { role_id: 99 }, [99]],
    ['has no roles without a role or role_ids', {}, []],
    ['keeps an empty role_ids (no role anywhere)', { role_id: null, role_ids: [] }, []],
    ['drops role ids that are not integers', { role_ids: [1, 'x', 2.5, '7'] }, [1, 7]],
  ])('%s', async (_label, fields, roleIds) => {
    const { role_id, role_ids } = fields as { role_id?: number | null; role_ids?: unknown[] };
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        user: { id: 'u1', username: 'jdoe', email: 'jdoe@example.com', role_id },
        ...(role_ids !== undefined ? { role_ids } : {}),
      }),
    );

    const user = await authenticateTars('jdoe', 'secret', false, BASE_URL);
    expect(user?.roleIds).toEqual(roleIds);
  });

  const loginWithToken = (token: string | undefined) =>
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        ...(token !== undefined ? { token } : {}),
        user: { id: 'u1', username: 'jdoe', email: 'jdoe@example.com' },
      }),
    );

  it("sizes the session by pwc_tars's own token (TOKEN_LIFETIMES), whatever its clock says", async () => {
    const iat = 1_000_000;
    loginWithToken(jwt.sign({ user_id: 'u1', iat, exp: iat + 12 * 3600 }, 'pwc-secret'));

    const user = await authenticateTars('jdoe', 'secret', false, BASE_URL);
    expect(user?.sessionLifetimeMs).toBe(12 * 60 * 60 * 1000);
  });

  it.each([
    ['no token', undefined],
    ['a token that is not a JWT', 't'],
    ['a token without exp', jwt.sign({ user_id: 'u1', iat: 1000 }, 'pwc-secret')],
    ['a token that expires as it is issued', jwt.sign({ iat: 1000, exp: 1000 }, 'pwc-secret')],
    ['a token that expired before it was issued', jwt.sign({ iat: 1000, exp: 10 }, 'pwc-secret')],
  ])('leaves the session length to REFRESH_TOKEN_EXPIRY for %s', async (_label, token) => {
    loginWithToken(token);

    const user = await authenticateTars('jdoe', 'secret', false, BASE_URL);
    expect(user).not.toBeNull();
    expect(user?.sessionLifetimeMs).toBeUndefined();
  });

  it('defaults name to username, status/license to active, role/group to null, menu to []', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        user: { id: 'u1', username: 'jdoe', email: 'jdoe@example.com' },
      }),
    );

    const user = await authenticateTars('jdoe', 'secret', false, BASE_URL);
    expect(user).toMatchObject({
      name: 'jdoe',
      status: 'active',
      licenseStatus: 'activate',
      roleId: null,
      groupIds: null,
      menuItems: [],
      librechatMenuKeys: [],
    });
  });

  it.each([
    ['an empty string', ''],
    ['whitespace', '   '],
    ['null', null],
    ['missing', undefined],
  ])('falls back to username when display_name is %s', async (_label, display_name) => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        user: { id: 'u1', username: 'jdoe', email: 'jdoe@example.com', display_name },
      }),
    );

    const user = await authenticateTars('jdoe', 'secret', false, BASE_URL);

    expect(user?.name).toBe('jdoe');
  });

  it('surfaces a deactivated license status (policy enforced by the strategy)', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        user: { id: 'u1', username: 'jdoe', email: 'jdoe@example.com' },
        license_status: 'deactivate',
      }),
    );

    const user = await authenticateTars('jdoe', 'secret', false, BASE_URL);
    expect(user?.licenseStatus).toBe('deactivate');
  });

  it('returns null on 401', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(401, { message: 'bad' }));
    await expect(authenticateTars('jdoe', 'wrong', false, BASE_URL)).resolves.toBeNull();
  });

  it('throws TarsLicenseError on a 401 that means "no valid licence", not bad credentials', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(401, {
        message: '授權資訊不存在',
        license_status: 'deactivate',
        error_code: 'LICENSE_NOT_FOUND',
      }),
    );

    await expect(authenticateTars('jdoe', 'correct-pw', false, BASE_URL)).rejects.toMatchObject({
      name: 'TarsLicenseError',
      licenseStatus: 'deactivate',
      errorCode: 'LICENSE_NOT_FOUND',
    });
  });

  it('throws TarsLicenseError when the stored licence key fails to decrypt', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(401, {
        message: '授權資訊驗證失敗',
        error_code: 'LICENSE_VALIDATION_FAILED',
      }),
    );

    await expect(authenticateTars('jdoe', 'correct-pw', false, BASE_URL)).rejects.toBeInstanceOf(
      TarsLicenseError,
    );
  });

  it('returns null on 403', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(403, { message: 'disabled' }));
    await expect(authenticateTars('jdoe', 'pw', false, BASE_URL)).resolves.toBeNull();
  });

  it('throws TarsLoginAttemptError with the tries left after a wrong password', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        buildResponse(401, { error_code: 'INVALID_PASSWORD', remaining_attempts: 3 }),
      );

    const error = await authenticateTars('jdoe', 'wrong', false, BASE_URL).catch((e) => e);
    expect(error).toBeInstanceOf(TarsLoginAttemptError);
    expect(tarsLoginAttemptOf(error)).toEqual({
      code: TARS_LOGIN_INVALID_PASSWORD,
      remainingAttempts: 3,
    });
  });

  it('throws TarsLoginAttemptError with the time left on a locked account', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(403, {
        error_code: 'ACCOUNT_LOCKED',
        remaining_attempts: 0,
        retry_after_seconds: 840,
      }),
    );

    const error = await authenticateTars('jdoe', 'pw', false, BASE_URL).catch((e) => e);
    expect(tarsLoginAttemptOf(error)).toEqual({
      code: TARS_LOGIN_ACCOUNT_LOCKED,
      retryAfterSeconds: 840,
    });
  });

  it('throws TarsLoginAttemptError when AD accepted the password but no account can be created', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(403, {
        error_code: 'NO_DEFAULT_PERMISSION',
        message: '尚未設定預設權限',
      }),
    );

    const error = await authenticateTars('lab.jack', 'pw', true, BASE_URL).catch((e) => e);
    expect(error).toBeInstanceOf(TarsLoginAttemptError);
    expect(tarsLoginAttemptOf(error)).toEqual({ code: TARS_LOGIN_NO_DEFAULT_PERMISSION });
  });

  it('returns null for a wrong password when pwc_tars reports no tries left (lockout off)', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(401, { error_code: 'INVALID_PASSWORD' }));
    await expect(authenticateTars('jdoe', 'wrong', false, BASE_URL)).resolves.toBeNull();
  });

  it('returns null when the response lacks a user', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { token: 't' }));
    await expect(authenticateTars('jdoe', 'pw', false, BASE_URL)).resolves.toBeNull();
  });

  it('throws on unexpected non-ok status', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(500, {}));
    await expect(authenticateTars('jdoe', 'pw', false, BASE_URL)).rejects.toThrow('status 500');
  });

  it('propagates connection errors', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(authenticateTars('jdoe', 'pw', false, BASE_URL)).rejects.toThrow('ECONNREFUSED');
  });

  it('sends use_sso:true when SSO (LDAP) is requested', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        user: { id: 'u1', username: 'jdoe', email: 'jdoe@example.com' },
      }),
    );

    await authenticateTars('jdoe', 'secret', true, BASE_URL);

    expect(fetchMock).toHaveBeenCalledWith(
      `${BASE_URL}/api/auth/login`,
      expect.objectContaining({
        body: JSON.stringify({ username: 'jdoe', password: 'secret', use_sso: true }),
      }),
    );
  });
});

describe('readTarsLoginAttempt', () => {
  it('ignores refusals that carry no lockout state', () => {
    expect(readTarsLoginAttempt(null)).toBeUndefined();
    expect(readTarsLoginAttempt({ error_code: 'USER_NOT_FOUND' })).toBeUndefined();
    expect(readTarsLoginAttempt({ error_code: 'USER_DISABLED' })).toBeUndefined();
  });

  it('drops a remaining count that is not a non-negative number', () => {
    expect(
      readTarsLoginAttempt({ error_code: 'INVALID_PASSWORD', remaining_attempts: -1 }),
    ).toBeUndefined();
    expect(
      readTarsLoginAttempt({
        error_code: 'INVALID_PASSWORD',
        remaining_attempts: '2' as unknown as number,
      }),
    ).toBeUndefined();
  });

  it('reads a missing default role as its own reason, whatever else the body carries', () => {
    expect(
      readTarsLoginAttempt({ error_code: 'NO_DEFAULT_PERMISSION', remaining_attempts: 2 }),
    ).toEqual({ code: TARS_LOGIN_NO_DEFAULT_PERMISSION });
  });

  it('keeps a lock without a known end, so the page can still say it is locked', () => {
    expect(readTarsLoginAttempt({ error_code: 'ACCOUNT_LOCKED' })).toEqual({
      code: TARS_LOGIN_ACCOUNT_LOCKED,
    });
  });
});

describe('getTarsSsoStatus', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('normalizes the SSO type code from pwc_tars', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { enabled: true, type: '1' }));

    await expect(getTarsSsoStatus(BASE_URL)).resolves.toEqual({ enabled: true, type: 'ldap' });
  });

  it('returns disabled when pwc_tars reports no SSO', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { enabled: false, type: null }));

    await expect(getTarsSsoStatus(BASE_URL)).resolves.toEqual({ enabled: false, type: null });
  });

  it('returns disabled (best-effort) when pwc_tars is unreachable', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(getTarsSsoStatus(BASE_URL)).resolves.toEqual({ enabled: false, type: null });
  });

  it('returns disabled when no base URL is configured', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');
    await expect(getTarsSsoStatus(undefined)).resolves.toEqual({ enabled: false, type: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('flattenTarsMenuKeys', () => {
  it('collects dom_id and url recursively, deduped, skipping empties', () => {
    const items: TarsMenuItem[] = [
      {
        id: 100,
        dom_id: 'chat-application',
        url: null,
        children: [
          { id: 110, dom_id: 'dashboard', url: '/dashboard' },
          {
            id: 150,
            dom_id: 'advanced',
            url: null,
            children: [{ id: 151, dom_id: 'agent', url: '/domain/150' }],
          },
        ],
      },
    ];
    const keys = flattenTarsMenuKeys(items);
    expect(keys).toEqual(
      expect.arrayContaining([
        'chat-application',
        'dashboard',
        '/dashboard',
        'advanced',
        'agent',
        '/domain/150',
      ]),
    );
    expect(keys).toHaveLength(6);
  });

  it('returns [] for empty input', () => {
    expect(flattenTarsMenuKeys([])).toEqual([]);
  });
});

describe('parseTarsAdminRoleIds', () => {
  it('defaults to [1] when unset or blank', () => {
    expect(parseTarsAdminRoleIds(undefined)).toEqual([1]);
    expect(parseTarsAdminRoleIds('   ')).toEqual([1]);
  });

  it('parses a comma list and ignores non-numeric entries', () => {
    expect(parseTarsAdminRoleIds('1,5, 7')).toEqual([1, 5, 7]);
    expect(parseTarsAdminRoleIds('a,b')).toEqual([1]);
  });
});

describe('isTarsAdminRole', () => {
  it('matches against the provided admin role ids', () => {
    expect(isTarsAdminRole(1, [1])).toBe(true);
    expect(isTarsAdminRole(99, [1])).toBe(false);
    expect(isTarsAdminRole(null, [1])).toBe(false);
    expect(isTarsAdminRole(5, [1, 5])).toBe(true);
  });
});

describe('hasTarsAdminRole', () => {
  it('is true when any role is an admin role', () => {
    expect(hasTarsAdminRole([99, 1], [1])).toBe(true);
    expect(hasTarsAdminRole([99, 113], [1])).toBe(false);
    expect(hasTarsAdminRole([], [1])).toBe(false);
    expect(hasTarsAdminRole(null, [1])).toBe(false);
  });
});

describe('isTarsAdminUser', () => {
  it('counts the own role and the roles enabled groups carry', () => {
    expect(isTarsAdminUser({ tarsRoleId: 1 }, [1])).toBe(true);
    expect(isTarsAdminUser({ tarsRoleId: 99, tarsRoleIds: [99, 1] }, [1])).toBe(true);
    expect(isTarsAdminUser({ tarsRoleId: null, tarsRoleIds: [1] }, [1])).toBe(true);
    expect(isTarsAdminUser({ tarsRoleId: 99, tarsRoleIds: [99, 113] }, [1])).toBe(false);
    expect(isTarsAdminUser({ tarsRoleId: 99 }, [1])).toBe(false);
    expect(isTarsAdminUser(null, [1])).toBe(false);
  });
});

describe('hasTarsMenuAccess', () => {
  it('checks membership in the stored menu keys', () => {
    expect(hasTarsMenuAccess(['/dashboard', 'agent'], 'agent')).toBe(true);
    expect(hasTarsMenuAccess(['/dashboard'], '/knowledge/list')).toBe(false);
    expect(hasTarsMenuAccess(undefined, 'agent')).toBe(false);
  });
});

describe('canUseTarsAdminPage', () => {
  it('lets a tars admin through without any grant', () => {
    expect(canUseTarsAdminPage({ tarsId: 't-1', tarsRoleId: 1 }, ['kb.list'], [1])).toBe(true);
  });

  it('lets an admin by an enabled group role through without any grant', () => {
    const user = { tarsId: 't-1', tarsRoleId: 99, tarsRoleIds: [99, 1] };
    expect(canUseTarsAdminPage(user, ['datasource.databases'], [1])).toBe(true);
  });

  it('lets anyone else through only with one of the page keys', () => {
    const user = { tarsId: 't-1', tarsRoleId: 113, tarsAdminMenuKeys: ['kb.list'] };
    expect(canUseTarsAdminPage(user, ['kb.list'], [1])).toBe(true);
    expect(canUseTarsAdminPage(user, ['kb.schedules', 'kb.list'], [1])).toBe(true);
    expect(canUseTarsAdminPage(user, ['kb.schedules'], [1])).toBe(false);
    expect(canUseTarsAdminPage({ ...user, tarsAdminMenuKeys: null }, ['kb.list'], [1])).toBe(false);
  });

  it('refuses an account that is not linked to pwc_tars', () => {
    expect(
      canUseTarsAdminPage({ tarsRoleId: 1, tarsAdminMenuKeys: ['kb.list'] }, ['kb.list'], [1]),
    ).toBe(false);
    expect(canUseTarsAdminPage(undefined, ['kb.list'], [1])).toBe(false);
  });
});

describe('notifyTarsLogout', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('posts the tars user id to the pwc_tars logout endpoint', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { message: 'ok' }));

    await notifyTarsLogout('tars-uuid-1', BASE_URL);

    expect(fetchMock).toHaveBeenCalledWith(
      `${BASE_URL}/api/auth/logout`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ user_id: 'tars-uuid-1' }),
      }),
    );
  });

  it('is a no-op when base URL or tars id is missing', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');
    await notifyTarsLogout('tars-uuid-1', undefined);
    await notifyTarsLogout('', BASE_URL);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('swallows connection errors (best-effort)', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(notifyTarsLogout('tars-uuid-1', BASE_URL)).resolves.toBeUndefined();
  });
});
