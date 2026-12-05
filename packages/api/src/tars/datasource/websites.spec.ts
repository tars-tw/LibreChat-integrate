jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import {
  listScopedTarsWebsites,
  createScopedTarsWebsite,
  updateScopedTarsWebsite,
  deleteScopedTarsWebsite,
} from './websites';
import { invalidateTarsManagedKnowledgeBasesCache } from '~/tars/managed';

const manager = { tarsId: 'u-mgr', tarsRoleId: 106, tarsRoleIds: [106] };
const groupAdmin = { tarsId: 'u-adm', tarsRoleId: 106, tarsRoleIds: [106, 1] };

const site = (id: string, createdBy: string, ids: string[], names: string[]) => ({
  id,
  name: id,
  url: `https://${id}.example.com`,
  status: 1,
  created_by: createdBy,
  updated_by: null,
  knowledge_base_ids: ids,
  knowledge_base_names: names,
});

const SITES = [
  site('w-a', 'u-other', ['kb-a'], ['A']),
  site('w-ab', 'u-other', ['kb-b', 'kb-a'], ['B', 'A']),
  site('w-b', 'u-other', ['kb-b'], ['B']),
  site('w-mine', 'u-mgr', [], []),
  site('w-gap', 'u-other', ['kb-gone', 'kb-a'], ['A']),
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
    if (url.pathname === '/api/dataset_website/get_dataset_websites') {
      return buildResponse({
        dataset_websites: SITES,
        knowledge_bases: [
          { id: 'kb-a', name: 'A' },
          { id: 'kb-b', name: 'B' },
        ],
      });
    }
    if (url.pathname === '/api/user_settings/get_users') {
      return buildResponse({ users: [] });
    }
    if (url.pathname.startsWith('/api/dataset_website/update_dataset_website/')) {
      return buildResponse({ dataset_website: { id: 'w' }, kb_ids_to_import: [] });
    }
    if (url.pathname === '/api/dataset_website/create_dataset_website') {
      return buildResponse({ dataset_website: { ...body, id: 'w-new' } });
    }
    if (
      url.pathname === '/api/knowledge_detail/delete_dataset_website' ||
      url.pathname.startsWith('/api/dataset_website/delete_dataset_website/')
    ) {
      return buildResponse({ success: true });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

type FetchMock = ReturnType<typeof mockBackend>;

const callsTo = (fetchMock: FetchMock, prefix: string) =>
  fetchMock.mock.calls.filter(([url]) => new URL(String(url)).pathname.startsWith(prefix));

const DELETE_PATHS = [
  '/api/knowledge_detail/delete_dataset_website',
  '/api/dataset_website/delete',
];

const deletes = (fetchMock: FetchMock) =>
  DELETE_PATHS.reduce((count, path) => count + callsTo(fetchMock, path).length, 0);

beforeEach(() => {
  process.env.TARS_AUTH_URL = 'http://tars.test';
  invalidateTarsManagedKnowledgeBasesCache();
});

afterEach(() => jest.restoreAllMocks());

describe('listScopedTarsWebsites', () => {
  it('narrows the rows, their bound knowledge bases and the import targets for a manager', async () => {
    mockBackend();
    const { websites, knowledgeBases } = await listScopedTarsWebsites(manager);

    expect(
      websites.map((w) => [w.id, w.knowledge_base_ids, w.knowledge_base_names, w.hidden_km_count]),
    ).toEqual([
      ['w-a', ['kb-a'], ['A'], 0],
      ['w-ab', ['kb-a'], ['A'], 1],
      ['w-mine', [], [], 0],
      ['w-gap', ['kb-a'], ['A'], 1],
    ]);
    expect(knowledgeBases).toEqual([{ id: 'kb-a', name: 'A' }]);
  });

  it('lists every row and target for an admin through a group', async () => {
    mockBackend();
    const { websites, knowledgeBases } = await listScopedTarsWebsites(groupAdmin);
    expect(websites).toHaveLength(SITES.length);
    expect(knowledgeBases).toHaveLength(2);
  });
});

describe('scoped website writes', () => {
  it('keeps the bindings a manager cannot see when they save', async () => {
    const fetchMock = mockBackend();
    await updateScopedTarsWebsite(manager, 'w-ab', { name: 'w-ab', knowledgeBaseIds: [] });
    const [, init] = callsTo(fetchMock, '/api/dataset_website/update_dataset_website/')[0];
    expect(JSON.parse(String(init?.body)).knowledge_base_ids).toEqual(['kb-b']);
  });

  it('imports only into a managed knowledge base, and stores an unbound site freely', async () => {
    const fetchMock = mockBackend();
    await expect(
      createScopedTarsWebsite(manager, { name: 'x', url: 'https://x', knowledgeBaseId: 'kb-b' }),
    ).rejects.toMatchObject({ status: 403 });
    await createScopedTarsWebsite(manager, { name: 'x', url: 'https://x', knowledgeBaseId: '' });
    expect(callsTo(fetchMock, '/api/dataset_website/create_dataset_website')).toHaveLength(1);
  });
});

describe('deleteScopedTarsWebsite', () => {
  it('unbinds a site whose bindings are all managed', async () => {
    const fetchMock = mockBackend();
    await deleteScopedTarsWebsite(manager, 'w-a', 'kb-a');
    await deleteScopedTarsWebsite(manager, 'w-mine', null);
    expect(deletes(fetchMock)).toBe(2);
  });

  it('refuses a site bound elsewhere too, one out of sight, and a knowledge base not managed', async () => {
    const fetchMock = mockBackend();
    await expect(deleteScopedTarsWebsite(manager, 'w-ab', 'kb-a')).rejects.toMatchObject({
      status: 403,
    });
    await expect(deleteScopedTarsWebsite(manager, 'w-b', 'kb-b')).rejects.toMatchObject({
      status: 404,
    });
    await expect(deleteScopedTarsWebsite(manager, 'w-a', 'kb-b')).rejects.toMatchObject({
      status: 403,
    });
    expect(deletes(fetchMock)).toBe(0);
  });
});
