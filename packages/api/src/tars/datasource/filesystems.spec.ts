jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import {
  listScopedTarsFileSystems,
  updateScopedTarsFileSystem,
  deleteScopedTarsFileSystem,
} from './filesystems';
import { invalidateTarsManagedKnowledgeBasesCache } from '~/tars/managed';

const manager = { tarsId: 'u-mgr', tarsRoleId: 106, tarsRoleIds: [106] };

const group = (id: string, createdBy: string, grants: string[]) => ({
  id,
  name: id,
  mount_type: 'SMB',
  host: 'nas.local',
  port: 445,
  path: '/share',
  account: 'svc',
  password: 'secret',
  status: 1,
  allowed_km_ids: grants,
  created_by: createdBy,
});

const GROUPS = [
  group('fs-a', 'u-other', ['kb-a']),
  group('fs-ab', 'u-other', ['kb-a', 'kb-b']),
  group('fs-b', 'u-other', ['kb-b']),
];

const buildResponse = (body: unknown): Response =>
  ({ status: 200, ok: true, json: async () => body }) as Response;

const mockBackend = () =>
  jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/km_permission/managed_knowledge_bases') {
      return buildResponse({ success: true, data: { all: false, knowledge_base_ids: ['kb-a'] } });
    }
    if (url.pathname === '/api/dataset_file_system/get_dataset_file_systems') {
      return buildResponse({ dataset_file_systems: GROUPS });
    }
    if (url.pathname.startsWith('/api/dataset_file_system/update_dataset_file_system/')) {
      return buildResponse({ dataset_file_system: GROUPS[1] });
    }
    if (url.pathname.startsWith('/api/dataset_file_system/delete_dataset_file_system/')) {
      return buildResponse({ success: true });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

beforeEach(() => {
  process.env.TARS_AUTH_URL = 'http://tars.test';
  invalidateTarsManagedKnowledgeBasesCache();
});

afterEach(() => jest.restoreAllMocks());

it('lists the document groups a manager may see, without credentials', async () => {
  mockBackend();
  const { fileSystems, knowledgeBaseScope } = await listScopedTarsFileSystems(manager);
  expect(fileSystems.map((f) => [f.id, f.allowed_km_ids, f.hidden_km_count])).toEqual([
    ['fs-a', ['kb-a'], 0],
    ['fs-ab', ['kb-a'], 1],
  ]);
  expect(knowledgeBaseScope).toEqual(['kb-a']);
  expect(fileSystems.some((f) => 'password' in f || 'account' in f)).toBe(false);
});

it('keeps the hidden grants on save and refuses to delete a shared group', async () => {
  const fetchMock = mockBackend();
  const saved = await updateScopedTarsFileSystem(manager, 'fs-ab', {
    name: 'fs-ab',
    protocol: 'SMB',
    host: 'nas.local',
    allowedKmIds: [],
  });
  const update = fetchMock.mock.calls.find(([url]) =>
    String(url).includes('/update_dataset_file_system/'),
  );
  expect(JSON.parse(String(update?.[1]?.body)).allowed_km_ids).toEqual(['kb-b']);
  expect(saved).toMatchObject({ allowed_km_ids: ['kb-a'], hidden_km_count: 1 });

  await expect(deleteScopedTarsFileSystem(manager, 'fs-ab')).rejects.toMatchObject({
    status: 403,
  });
  await expect(deleteScopedTarsFileSystem(manager, 'fs-b')).rejects.toMatchObject({
    status: 404,
  });
  await deleteScopedTarsFileSystem(manager, 'fs-a');
  expect(
    fetchMock.mock.calls.filter(([url]) => String(url).includes('/delete_dataset_file_system/')),
  ).toHaveLength(1);
});
