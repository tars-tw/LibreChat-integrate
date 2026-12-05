jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import {
  listScopedTarsDatabases,
  createScopedTarsDatabase,
  updateScopedTarsDatabase,
  deleteScopedTarsDatabase,
  testScopedTarsDatabaseConnection,
} from './databases';
import { invalidateTarsManagedKnowledgeBasesCache } from '~/tars/managed';

const manager = { tarsId: 'u-mgr', tarsRoleId: 106, tarsRoleIds: [106] };
const groupAdmin = { tarsId: 'u-adm', tarsRoleId: 106, tarsRoleIds: [106, 1] };

const row = (id: string, createdBy: string, grants: string[]) => ({
  id,
  name: id,
  db_type: 'PostgreSQL',
  host: 'db.local',
  port: 5432,
  database_name: 'app',
  username: 'svc',
  password: 'secret',
  status: 1,
  allowed_km_ids: grants,
  created_by: createdBy,
});

const ROWS = [
  row('db-mine', 'u-mgr', []),
  row('db-a', 'u-other', ['kb-a']),
  row('db-ab', 'u-other', ['kb-a', 'kb-b']),
  row('db-b', 'u-other', ['kb-b']),
];

const buildResponse = (body: unknown): Response =>
  ({ status: 200, ok: true, json: async () => body }) as Response;

/** pwc_tars as these calls see it: u-mgr manages kb-a only. */
const mockBackend = () =>
  jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const body = init?.body != null ? JSON.parse(String(init.body)) : {};
    if (url.pathname === '/api/km_permission/managed_knowledge_bases') {
      return buildResponse({ success: true, data: { all: false, knowledge_base_ids: ['kb-a'] } });
    }
    if (url.pathname === '/api/dataset_sql/get_dataset_sqls') {
      const id = url.searchParams.get('id');
      return buildResponse({ dataset_sqls: id ? ROWS.filter((r) => r.id === id) : ROWS });
    }
    if (url.pathname === '/api/dataset_sql/create_dataset_sql') {
      return buildResponse({ dataset: { ...body, id: 'db-new' } });
    }
    if (url.pathname.startsWith('/api/dataset_sql/update_dataset/')) {
      return buildResponse({ dataset: { ...body, id: url.pathname.split('/').pop() } });
    }
    if (url.pathname.startsWith('/api/dataset_sql/delete_dataset/')) {
      return buildResponse({ success: true });
    }
    if (url.pathname === '/api/dataset_sql/test_connection') {
      return buildResponse({ data: { tables: ['t'], views: [] } });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

type FetchMock = ReturnType<typeof mockBackend>;

const callsTo = (fetchMock: FetchMock, prefix: string) =>
  fetchMock.mock.calls.filter(([url]) => new URL(String(url)).pathname.startsWith(prefix));

const sentBody = (fetchMock: FetchMock, prefix: string) =>
  JSON.parse(String(callsTo(fetchMock, prefix)[0][1]?.body));

const input = (allowedKmIds: string[]) => ({
  name: 'Sales',
  dbType: 'PostgreSQL' as const,
  host: 'db.local',
  allowedKmIds,
});

beforeEach(() => {
  process.env.TARS_AUTH_URL = 'http://tars.test';
  invalidateTarsManagedKnowledgeBasesCache();
});

afterEach(() => jest.restoreAllMocks());

describe('listScopedTarsDatabases', () => {
  it('lists what a manager may see, grants narrowed, and the knowledge bases they may grant', async () => {
    mockBackend();
    const { databases, knowledgeBaseScope } = await listScopedTarsDatabases(manager);

    expect(databases.map((d) => [d.id, d.allowed_km_ids, d.hidden_km_count])).toEqual([
      ['db-mine', [], 0],
      ['db-a', ['kb-a'], 0],
      ['db-ab', ['kb-a'], 1],
    ]);
    expect(knowledgeBaseScope).toEqual(['kb-a']);
    expect(databases.some((d) => 'password' in d)).toBe(false);
  });

  it('lists everything unchanged for an admin through a group, with no scope', async () => {
    const fetchMock = mockBackend();
    const list = await listScopedTarsDatabases(groupAdmin);

    expect(list.databases.map((d) => d.id)).toEqual(['db-mine', 'db-a', 'db-ab', 'db-b']);
    expect(list.databases[2].allowed_km_ids).toEqual(['kb-a', 'kb-b']);
    expect(list).not.toHaveProperty('knowledgeBaseScope');
    expect(callsTo(fetchMock, '/api/km_permission')).toHaveLength(0);
  });
});

describe('scoped writes', () => {
  it('keeps the grants a manager cannot see when they save', async () => {
    const fetchMock = mockBackend();
    const saved = await updateScopedTarsDatabase(manager, 'db-ab', input([]));

    expect(sentBody(fetchMock, '/api/dataset_sql/update_dataset/').allowed_km_ids).toEqual([
      'kb-b',
    ]);
    expect(saved).toMatchObject({ allowed_km_ids: [], hidden_km_count: 1 });
  });

  it('refuses a grant outside the scope before writing anything', async () => {
    const fetchMock = mockBackend();
    await expect(
      updateScopedTarsDatabase(manager, 'db-a', input(['kb-a', 'kb-c'])),
    ).rejects.toMatchObject({ status: 403 });
    await expect(createScopedTarsDatabase(manager, input(['kb-b']))).rejects.toMatchObject({
      status: 403,
    });
    expect(callsTo(fetchMock, '/api/dataset_sql/update_dataset/')).toHaveLength(0);
    expect(callsTo(fetchMock, '/api/dataset_sql/create_dataset_sql')).toHaveLength(0);
  });

  it('answers a row out of sight as missing', async () => {
    const fetchMock = mockBackend();
    await expect(updateScopedTarsDatabase(manager, 'db-b', input([]))).rejects.toMatchObject({
      status: 404,
    });
    await expect(updateScopedTarsDatabase(manager, 'db-gone', input([]))).rejects.toMatchObject({
      status: 404,
    });
    expect(callsTo(fetchMock, '/api/dataset_sql/update_dataset/')).toHaveLength(0);
  });

  it('creates within the scope as the acting user', async () => {
    const fetchMock = mockBackend();
    await createScopedTarsDatabase(manager, input(['kb-a']));
    expect(sentBody(fetchMock, '/api/dataset_sql/create_dataset_sql')).toMatchObject({
      allowed_km_ids: ['kb-a'],
      created_by: 'u-mgr',
    });
  });

  it('lets an admin through a group grant anything', async () => {
    const fetchMock = mockBackend();
    await updateScopedTarsDatabase(groupAdmin, 'db-ab', input(['kb-z']));
    expect(sentBody(fetchMock, '/api/dataset_sql/update_dataset/').allowed_km_ids).toEqual([
      'kb-z',
    ]);
  });
});

describe('deleteScopedTarsDatabase', () => {
  it('deletes a row whose grants are all managed, or one the manager created', async () => {
    const fetchMock = mockBackend();
    await deleteScopedTarsDatabase(manager, 'db-a');
    await deleteScopedTarsDatabase(manager, 'db-mine');
    expect(callsTo(fetchMock, '/api/dataset_sql/delete_dataset/')).toHaveLength(2);
  });

  it('refuses a row also granted to a knowledge base the manager does not manage', async () => {
    const fetchMock = mockBackend();
    await expect(deleteScopedTarsDatabase(manager, 'db-ab')).rejects.toMatchObject({
      status: 403,
    });
    await expect(deleteScopedTarsDatabase(manager, 'db-b')).rejects.toMatchObject({
      status: 404,
    });
    expect(callsTo(fetchMock, '/api/dataset_sql/delete_dataset/')).toHaveLength(0);
  });
});

describe('testScopedTarsDatabaseConnection', () => {
  it('tests a new connection as typed, and a stored one only when it is in sight', async () => {
    const fetchMock = mockBackend();
    await expect(
      testScopedTarsDatabaseConnection(manager, { ...input([]), username: 'u', password: 'p' }),
    ).resolves.toEqual({ tables: ['t'], views: [] });
    await testScopedTarsDatabaseConnection(manager, { ...input([]), databaseId: 'db-a' });
    await expect(
      testScopedTarsDatabaseConnection(manager, { ...input([]), databaseId: 'db-b' }),
    ).rejects.toMatchObject({ status: 404 });
    expect(callsTo(fetchMock, '/api/dataset_sql/test_connection')).toHaveLength(2);
  });
});
