jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import type { TTarsWorkflowShareRole } from 'librechat-data-provider';
import type { WorkflowAccessDirectory } from './access';
import type { WorkflowProjectRoles } from './roles';
import type { TarsAccount } from '~/tars/users';
import {
  fetchWorkflowProjectRoles,
  fetchWorkflowProjectShares,
  createWorkflowProjectRolesCache,
} from './roles';
import { invalidateTarsSysConfigCache } from '~/tars/sysconfig';
import { buildWorkflowAccessDirectory } from './access';

const BASE_URL = 'http://tars.test';
const SYS_CONFIG_PATH = '/api/settings/list_sys_configs';
const PROJECT = '36caa181-5172-4d37-9eb9-3aced42e82c1';

const account = (id: string, overrides: Partial<TarsAccount> = {}): TarsAccount => ({
  id,
  username: id,
  email: null,
  role_id: 200,
  user_group_id: null,
  display_name: null,
  status: 'active',
  ...overrides,
});

/** Role 200 grants Workflow, 300 does not; group 7 (enabled) gives role 200. */
const directory = buildWorkflowAccessDirectory(
  [
    account('alice'),
    account('no-workflow', { role_id: 300 }),
    account('via-group', { role_id: 300, user_group_id: '7' }),
    account('gone', { status: 'disabled' }),
  ],
  [{ id: '7', name: 'Builders', role_id: '200', status: 1 }],
  [
    { id: 200, librechat_menu_keys: 'admin.langflow' },
    { id: 300, librechat_menu_keys: 'kb.list' },
  ],
);

const roles = (entries: [string, TTarsWorkflowShareRole][] = [[PROJECT, 'viewer']]) =>
  new Map(entries) as WorkflowProjectRoles;

const cacheWith = (
  readDirectory: () => Promise<WorkflowAccessDirectory> = async () => directory,
) => {
  const clock = { now: 1_000_000 };
  const deps = {
    fetchRoles: jest.fn<Promise<WorkflowProjectRoles>, [string]>(async () => roles()),
    readDirectory,
    now: () => clock.now,
  };
  return { deps, clock, cache: createWorkflowProjectRolesCache(deps) };
};

const settle = () => new Promise((resolve) => setImmediate(resolve));

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('reading the shares from pwc_tars', () => {
  const buildResponse = (body: unknown): Response =>
    ({ status: 200, ok: true, json: async () => body }) as Response;

  beforeEach(() => {
    process.env.TARS_AUTH_URL = BASE_URL;
    invalidateTarsSysConfigCache();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.TARS_AUTH_URL;
  });

  it("asks pwc_tars for the person's shared projects with the service key, by lower-case id", async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (input) =>
      String(input).includes(SYS_CONFIG_PATH)
        ? buildResponse([{ key: 'KEY_LANGFLOW_API_KEY', value: 'service-key', status: 'active' }])
        : buildResponse({
            success: true,
            data: { projects: [{ project_id: PROJECT.toUpperCase(), role: 'editor' }] },
          }),
    );

    await expect(fetchWorkflowProjectRoles('alice')).resolves.toEqual(
      new Map([[PROJECT, 'editor']]),
    );

    const call = fetchMock.mock.calls.find(([input]) => !String(input).includes(SYS_CONFIG_PATH));
    const url = new URL(String(call?.[0]));
    expect(url.pathname).toBe('/api/langflow-service/workflow-permissions/user');
    expect(url.searchParams.get('user_id')).toBe('alice');
    expect(url.searchParams.has('project_id')).toBe(false);
    expect((call?.[1] as RequestInit).headers).toMatchObject({
      'X-TARS-Service-Key': 'service-key',
    });
  });

  it('asks pwc_tars who a project is shared with (fetchWorkflowProjectShares)', async () => {
    const share = {
      principal_type: 'group',
      principal_id: '7',
      role: 'viewer',
      name: 'Builders',
      is_active: true,
    };
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (input) =>
      String(input).includes(SYS_CONFIG_PATH)
        ? buildResponse([{ key: 'KEY_LANGFLOW_API_KEY', value: 'service-key', status: 'active' }])
        : buildResponse({
            success: true,
            data: { project_id: PROJECT, project_owner_id: 'alice', principals: [share] },
          }),
    );

    await expect(fetchWorkflowProjectShares(PROJECT)).resolves.toEqual([share]);

    const call = fetchMock.mock.calls.find(([input]) => !String(input).includes(SYS_CONFIG_PATH));
    const url = new URL(String(call?.[0]));
    expect(url.pathname).toBe('/api/langflow-service/workflow-permissions/project');
    expect(url.searchParams.get('project_id')).toBe(PROJECT);
  });
});

describe('createWorkflowProjectRolesCache', () => {
  it('reads the projects shared with someone who has Workflow and remembers them 30 seconds', async () => {
    const { deps, clock, cache } = cacheWith();

    await expect(cache.read('alice')).resolves.toEqual(roles());
    clock.now += 29_000;
    await cache.read('alice');
    expect(deps.fetchRoles).toHaveBeenCalledTimes(1);

    clock.now += 2_000;
    await cache.read('alice');
    expect(deps.fetchRoles).toHaveBeenCalledTimes(2);
  });

  it('counts Workflow given through an enabled group', async () => {
    const { cache } = cacheWith();

    await expect(cache.read('via-group')).resolves.toEqual(roles());
  });

  it('gives nobody without Workflow any project, without asking for their roles', async () => {
    const { deps, cache } = cacheWith();

    for (const tarsId of ['no-workflow', 'gone', 'unknown']) {
      await expect(cache.read(tarsId)).resolves.toEqual(new Map());
    }
    expect(deps.fetchRoles).not.toHaveBeenCalled();
  });

  it('answers none while pwc_tars cannot answer, and asks again after five seconds', async () => {
    const { deps, clock, cache } = cacheWith();
    deps.fetchRoles.mockRejectedValueOnce(new Error('pwc_tars down'));

    await expect(cache.read('alice')).resolves.toEqual(new Map());
    clock.now += 4_000;
    await expect(cache.read('alice')).resolves.toEqual(new Map());
    expect(deps.fetchRoles).toHaveBeenCalledTimes(1);

    clock.now += 2_000;
    await expect(cache.read('alice')).resolves.toEqual(roles());
    expect(deps.fetchRoles).toHaveBeenCalledTimes(2);
  });

  it('answers none when the directory cannot be read either', async () => {
    const { deps, cache } = cacheWith(async () => {
      throw new Error('pwc_tars down');
    });

    await expect(cache.read('alice')).resolves.toEqual(new Map());
    expect(deps.fetchRoles).not.toHaveBeenCalled();
  });

  it('shares one read between the calls waiting on it', async () => {
    const { deps, cache } = cacheWith();

    await Promise.all([cache.read('alice'), cache.read('alice'), cache.read('alice')]);

    expect(deps.fetchRoles).toHaveBeenCalledTimes(1);
  });

  it('forgets every answer when told, so a saved share counts at once', async () => {
    const { deps, cache } = cacheWith();
    await cache.read('alice');
    deps.fetchRoles.mockResolvedValueOnce(new Map());

    cache.forget();

    await expect(cache.read('alice')).resolves.toEqual(new Map());
    expect(deps.fetchRoles).toHaveBeenCalledTimes(2);
  });

  it('does not let a read from before forgetting cut the next answer short when it fails', async () => {
    const stale = deferred<WorkflowProjectRoles>();
    const { deps, clock, cache } = cacheWith();
    deps.fetchRoles.mockReturnValueOnce(stale.promise);

    const before = cache.read('alice');
    await settle();
    expect(deps.fetchRoles).toHaveBeenCalledTimes(1);
    cache.forget();
    await expect(cache.read('alice')).resolves.toEqual(roles());
    stale.reject(new Error('timed out'));
    await expect(before).resolves.toEqual(new Map());

    clock.now += 10_000;
    await expect(cache.read('alice')).resolves.toEqual(roles());
    expect(deps.fetchRoles).toHaveBeenCalledTimes(2);
  });
});
