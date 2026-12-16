jest.mock('@librechat/data-schemas', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
  },
}));

import {
  importTarsAdData,
  fetchTarsLdapTree,
  saveTarsSsoConfig,
  fetchTarsSsoConfigs,
  updateTarsSsoConfig,
  deleteTarsSsoConfig,
  saveTarsSyncSchedule,
  fetchTarsAdSyncSummary,
  testTarsLdapConnection,
  fetchTarsWhitelistAccounts,
} from './sso';
import type { TarsSsoConfig } from './sso';

const BASE_URL = 'http://tars.test';

const buildResponse = (status: number, body: unknown): Response =>
  ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  }) as Response;

const config: TarsSsoConfig = {
  id: 'cfg-1',
  sso_type_id: '1',
  sso_type_name: 'LDAP',
  status: 1,
  ldap_name: 'Corp AD',
  ldap_server_address: 'ldap.example.com',
  ldap_server_port: '389',
};

const parseBody = (fetchMock: jest.SpyInstance, call = 0): Record<string, unknown> =>
  JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);

describe('fetchTarsSsoConfigs', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('unwraps the envelope and returns every configuration', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: [config] }));
    await expect(fetchTarsSsoConfigs('7', BASE_URL)).resolves.toEqual([config]);
  });

  /** pwc_tars answers with a bare object when only one row matches. */
  it('wraps a single configuration into an array', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: config }));
    await expect(fetchTarsSsoConfigs('7', BASE_URL)).resolves.toEqual([config]);
  });

  it('returns [] when nothing is configured', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { success: true, data: [] }));
    await expect(fetchTarsSsoConfigs('7', BASE_URL)).resolves.toEqual([]);
  });

  /** pwc_tars 500s on a blank `user_id`, so the operator id must reach the query. */
  it('sends the operator id and the LDAP type as query parameters', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: [] }));
    await fetchTarsSsoConfigs('7', BASE_URL);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('user_id=7');
    expect(url).toContain('sso_type_id=1');
  });
});

describe('SSO configuration mutations', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('stamps the operator and the LDAP type on a create', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: {} }));

    await saveTarsSsoConfig(
      'admin',
      { ldap_server_address: 'ldap.example.com' },
      undefined,
      BASE_URL,
    );

    expect(parseBody(fetchMock)).toMatchObject({
      user_id: 'admin',
      sso_type_id: '1',
      status: 1,
      ldap_server_address: 'ldap.example.com',
    });
    expect(parseBody(fetchMock)).not.toHaveProperty('config_id');
  });

  it('includes config_id when replacing an existing configuration', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: {} }));

    await saveTarsSsoConfig('admin', { ldap_name: 'Corp' }, 'cfg-1', BASE_URL);

    expect(parseBody(fetchMock)).toMatchObject({ config_id: 'cfg-1', ldap_name: 'Corp' });
  });

  it('sends the id and operator on a partial update', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: {} }));

    await updateTarsSsoConfig('admin', 'cfg-1', { ldap_whitelist_users: 'alice;bob' }, BASE_URL);

    expect(parseBody(fetchMock)).toEqual({
      config_id: 'cfg-1',
      user_id: 'admin',
      ldap_whitelist_users: 'alice;bob',
    });
  });

  it('sends the id in the body when deleting', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: {} }));

    await deleteTarsSsoConfig('cfg-1', BASE_URL);

    expect(parseBody(fetchMock)).toEqual({ config_id: 'cfg-1' });
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'DELETE' });
  });
});

describe('directory operations', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns the pwc_tars message from a successful bind test', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        success: true,
        data: { connection_status: 'success', message: 'LDAP connection successful' },
      }),
    );
    await expect(testTarsLdapConnection({ config_id: 'cfg-1' }, BASE_URL)).resolves.toBe(
      'LDAP connection successful',
    );
  });

  /** The tree arrives bare, or wrapped in a `tree` or pwc_tars's actual `tree_data` key. */
  it('accepts every tree response shape', async () => {
    const nodes = [{ key: 'ou=people', label: 'people' }];

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: nodes }));
    await expect(fetchTarsLdapTree({ config_id: 'cfg-1' }, BASE_URL)).resolves.toEqual({ nodes });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: { tree: nodes } }));
    await expect(fetchTarsLdapTree({ config_id: 'cfg-1' }, BASE_URL)).resolves.toEqual({ nodes });

    const summary = {
      total_users: 3,
      total_groups: 1,
      total_ous: 2,
      ungrouped_users: 0,
      group_member_error_count: 0,
      primary_group_augmented_count: 1,
      query_seconds: 0.5,
    };
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        buildResponse(200, { success: true, data: { tree_data: nodes, summary } }),
      );
    await expect(fetchTarsLdapTree({ config_id: 'cfg-1' }, BASE_URL)).resolves.toEqual({
      nodes,
      summary,
    });
  });

  it('forwards the enable-users flag on an AD import', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: { message: 'synced 3' } }));

    await expect(importTarsAdData('cfg-1', false, BASE_URL)).resolves.toBe('synced 3');
    expect(parseBody(fetchMock)).toEqual({ config_id: 'cfg-1', enable_users: false });
  });

  /** Display names come from pwc_tars's own user table, with no directory bind. */
  it('reads whitelist accounts from the user table by username', async () => {
    const users = [{ username: 'lab.amy', display_name: 'Amy', email: null }];
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: { users } }));

    await expect(fetchTarsWhitelistAccounts(['lab.amy', 'bk0001'], BASE_URL)).resolves.toEqual(
      users,
    );
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE_URL}/api/settings/get_whitelist_user_detail`);
    expect(parseBody(fetchMock)).toEqual({ users: ['lab.amy', 'bk0001'] });

    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { success: true, data: {} }));
    await expect(fetchTarsWhitelistAccounts(['x'], BASE_URL)).resolves.toEqual([]);
  });
});

describe('group source', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** An empty string is how the form switches back to AD groups, so it must reach pwc_tars. */
  it('passes a cleared group source attribute through on an update', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: {} }));

    await updateTarsSsoConfig('admin', 'cfg-1', { ldap_group_attribute: '' }, BASE_URL);

    expect(parseBody(fetchMock)).toEqual({
      config_id: 'cfg-1',
      user_id: 'admin',
      ldap_group_attribute: '',
    });
  });

  it('reads the imported counts by config id', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        success: true,
        data: { synced_user_count: 44, synced_group_count: 11, external_member_count: 1 },
      }),
    );

    await expect(fetchTarsAdSyncSummary('cfg-1', BASE_URL)).resolves.toEqual({
      synced_user_count: 44,
      synced_group_count: 11,
      external_member_count: 1,
    });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('/api/settings/get_ad_sync_summary');
    expect(url).toContain('config_id=cfg-1');
  });

  /** A pwc_tars build without the external count must not surface `undefined` in the warning. */
  it('defaults counts pwc_tars leaves out to zero', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: { synced_user_count: 3 } }));

    await expect(fetchTarsAdSyncSummary('cfg-1', BASE_URL)).resolves.toEqual({
      synced_user_count: 3,
      synced_group_count: 0,
      external_member_count: 0,
    });
  });
});

describe('saveTarsSyncSchedule', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('passes the interval and window through untouched', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { success: true, data: {} }));

    await saveTarsSyncSchedule(
      'cfg-1',
      { frequency: 6, frequency_unit: 'hour', start_time: '2026-03-01T02:00' },
      BASE_URL,
    );

    expect(parseBody(fetchMock)).toEqual({
      config_id: 'cfg-1',
      frequency: 6,
      frequency_unit: 'hour',
      start_time: '2026-03-01T02:00',
    });
  });
});
