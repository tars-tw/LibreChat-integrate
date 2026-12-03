jest.mock('@librechat/data-schemas', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
  },
}));

import jwt from 'jsonwebtoken';
import type { JwtPayload } from 'jsonwebtoken';
import {
  fetchTarsLiteLLMMirror,
  saveTarsModelAssignees,
  fetchTarsModelProfiles,
  fetchTarsModelAssignees,
  fetchTarsModelPermissions,
} from './modelProfiles';
import type { TarsModelProfile } from './modelProfiles';
import {
  getTarsModelProfileNames,
  getTarsUserModelList,
  invalidateTarsModelProfilesCache,
} from './models';
import { TarsRequestError } from './client';

const BASE_URL = 'http://tars.test';

const buildResponse = (status: number, body: unknown): Response =>
  ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  }) as Response;

const profile: TarsModelProfile = {
  id: 'b1c2',
  name: 'gpt-5.4',
  version: 'v1',
  type: 'CLOUD',
  description: '{"zh-TW":"雲端模型"}',
  status: 1,
  config: '{"max_token": 8192}',
  endpoint: 'https://api.openai.com/v1',
  api_version: null,
};

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.TARS_AUTH_URL;
});

describe('fetchTarsModelProfiles', () => {
  it('lists the admin view of every profile as the requesting admin', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { model_profiles: [profile] }));

    await expect(fetchTarsModelProfiles('admin-1', BASE_URL)).resolves.toEqual([profile]);
    expect(fetchMock).toHaveBeenCalledWith(
      `${BASE_URL}/api/model/admin/get_model_profiles?user_id=admin-1`,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('defaults to an empty list when the response is bare', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, {}));
    await expect(fetchTarsModelProfiles('admin-1', BASE_URL)).resolves.toEqual([]);
  });
});

describe('fetchTarsLiteLLMMirror', () => {
  it("previews the next copy of LiteLLM's model list as the requesting admin", async () => {
    const result = {
      models: 1,
      created: ['gpt-6-sol'],
      updated: [],
      removed: [],
      issues: [],
      errors: [],
    };
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { managed: true, result }));

    await expect(
      fetchTarsLiteLLMMirror('admin-1', { adminUrl: 'http://litellm:4000/ui' }, BASE_URL),
    ).resolves.toEqual({
      managed: true,
      applied: false,
      result,
      adminUrl: 'http://litellm:4000/ui',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      `${BASE_URL}/api/model/litellm/mirror?user_id=admin-1`,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('reads a bare reply as an unconfigured gateway', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, {}));
    await expect(fetchTarsLiteLLMMirror('admin-1', {}, BASE_URL)).resolves.toEqual({
      managed: false,
      applied: false,
      result: null,
      adminUrl: null,
    });
  });

  it('refreshes the model whitelist after a copy instead of waiting out its TTL', async () => {
    process.env.TARS_AUTH_URL = BASE_URL;
    invalidateTarsModelProfilesCache();
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(buildResponse(200, [{ model_name: 'old' }]))
      .mockResolvedValueOnce(buildResponse(200, { managed: true, applied: true }))
      .mockResolvedValueOnce(buildResponse(200, [{ model_name: 'old' }, { model_name: 'new' }]));

    await expect(getTarsModelProfileNames()).resolves.toEqual(['old']);
    await expect(fetchTarsLiteLLMMirror('admin-1', { run: true })).resolves.toMatchObject({
      managed: true,
      applied: true,
    });
    expect(fetchMock.mock.calls[1][0]).toBe(`${BASE_URL}/api/model/litellm/mirror`);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'POST' });
    expect(JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body))).toEqual({
      user_id: 'admin-1',
    });
    await expect(getTarsModelProfileNames()).resolves.toEqual(['old', 'new']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('model permission admin proxy', () => {
  const SECRET = 'pwc-tars-test-secret';
  const savedSecret = process.env.TARS_JWT_SECRET;
  const envelope = (data: unknown) => ({ success: true, message: '成功', data });
  const principal = {
    principal_type: 'group' as const,
    principal_id: 'g1',
    name: 'BOSS',
    email: null,
    is_active: true,
  };

  /** pwc_tars gates `/api/model/permission*` with `@admin_required`, so every call is signed as the admin. */
  const requestOf = (fetchMock: jest.SpyInstance, call = 0) => {
    const [input, init] = fetchMock.mock.calls[call] as [string, RequestInit];
    const url = new URL(String(input));
    const headers = init.headers as Record<string, string>;
    return {
      path: url.pathname,
      query: Object.fromEntries(url.searchParams.entries()),
      method: init.method ?? 'GET',
      body: init.body ? JSON.parse(String(init.body)) : undefined,
      actingUser: (
        jwt.verify(headers.Authorization.slice('Bearer '.length), SECRET, {
          algorithms: ['HS256'],
        }) as JwtPayload
      ).user_id,
    };
  };

  beforeEach(() => {
    process.env.TARS_JWT_SECRET = SECRET;
  });

  afterAll(() => {
    if (savedSecret === undefined) {
      delete process.env.TARS_JWT_SECRET;
    } else {
      process.env.TARS_JWT_SECRET = savedSecret;
    }
  });

  it('lists every model with assignees as the acting admin', async () => {
    const permissions = [{ model_profile_id: '1', principals: [principal] }];
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, envelope(permissions)));

    await expect(fetchTarsModelPermissions('admin-1', BASE_URL)).resolves.toEqual(permissions);
    expect(requestOf(fetchMock)).toEqual({
      path: '/api/model/permission/models',
      query: {},
      method: 'GET',
      body: undefined,
      actingUser: 'admin-1',
    });
  });

  it('reads one model by id and defaults to no assignees on a bare reply', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(buildResponse(200, { ...envelope([principal]), everyone: true }))
      .mockResolvedValueOnce(buildResponse(200, { success: true }));

    await expect(fetchTarsModelAssignees('admin-1', '1', BASE_URL)).resolves.toEqual({
      everyone: true,
      principals: [principal],
    });
    expect(requestOf(fetchMock)).toMatchObject({
      path: '/api/model/permission',
      query: { model_profile_id: '1' },
      actingUser: 'admin-1',
    });
    await expect(fetchTarsModelAssignees('admin-1', '1', BASE_URL)).resolves.toEqual({
      everyone: false,
      principals: [],
    });
  });

  it('saves one model, sending the model id, whether it is open to everyone and its principals', async () => {
    const result = { model_profile_id: '1', user_count: 1, group_count: 1 };
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, envelope(result)));
    const principals = [
      { principal_type: 'group' as const, principal_id: 'g1' },
      { principal_type: 'user' as const, principal_id: 'u1' },
    ];

    await expect(
      saveTarsModelAssignees('admin-1', '1', { everyone: false, principals }, BASE_URL),
    ).resolves.toEqual(result);
    expect(requestOf(fetchMock)).toEqual({
      path: '/api/model/permission/save',
      query: {},
      method: 'POST',
      body: { model_profile_id: '1', everyone: false, principals },
      actingUser: 'admin-1',
    });
  });

  it("drops every user's cached model list after a save", async () => {
    process.env.TARS_AUTH_URL = BASE_URL;
    invalidateTarsModelProfilesCache();
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(buildResponse(200, [{ model_name: 'gpt-5.4' }]))
      .mockResolvedValueOnce(buildResponse(200, envelope({ model_profile_id: '1' })))
      .mockResolvedValueOnce(buildResponse(200, []));

    await expect(getTarsUserModelList('u1')).resolves.toMatchObject({ models: ['gpt-5.4'] });
    await saveTarsModelAssignees('admin-1', '1', { everyone: true, principals: [] });
    await expect(getTarsUserModelList('u1')).resolves.toMatchObject({ models: [] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('relays a refused principal with its status and message', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        buildResponse(400, { success: false, message: '已停用的對象不可新增：GONE' }),
      );

    const call = saveTarsModelAssignees(
      'admin-1',
      '1',
      { everyone: false, principals: [{ principal_type: 'group', principal_id: 'g2' }] },
      BASE_URL,
    );
    await expect(call).rejects.toBeInstanceOf(TarsRequestError);
    await expect(call).rejects.toMatchObject({
      status: 400,
      serverMessage: '已停用的對象不可新增：GONE',
    });
  });
});
