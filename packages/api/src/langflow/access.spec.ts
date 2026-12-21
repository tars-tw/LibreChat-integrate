jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import type { TTarsWorkflowShareRole } from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import type { WorkflowShareAccessDeps, WorkflowShareAgent } from './access';
import type { WorkflowProject } from './config';
import {
  boundWorkflowProjects,
  canUseWorkflowMcpServer,
  markWorkflowSharedWithMe,
  configureWorkflowShareAccess,
  filterUsableWorkflowMcpConfigs,
} from './access';
import { assertTarsDirectMcpAccess, TarsMcpAccessDeniedError } from '~/tars/mcp/access';
import { withWorkflowMcpConfig, WORKFLOW_ACCESS_HEADER } from './config';
import { filterVisibleTarsMcpConfigs } from '~/tars/mcp/user';

const SHARED = '1a2b3c4d-0000-4000-8000-000000000001';
const ALICE_PROJECT = 'abcdef01-0000-4000-8000-000000000003';
const CAROL_PROJECT = 'c0ffee00-0000-4000-8000-000000000005';
/** Carol's other project, whose server name Alice's project already took: never registered. */
const CAROL_LOOKALIKE = 'abcdef01-9999-4000-8000-000000000009';
const SHARED_SERVER = 'workflow_1a2b3c4d';
const ALICE_SERVER = 'workflow_abcdef01';
const CAROL_SERVER = 'workflow_c0ffee00';

const ALICE = { id: 'mongo-alice', tarsId: 'tars-alice' };
/** The names the Workflow pages show; anyone else is named by their id. */
const NAMES: Record<string, string> = { 'tars-alice': 'Alice', 'tars-carol': 'Carol' };
const BOB = { id: 'mongo-bob', tarsId: 'tars-bob', role: 'USER' };

const template = {
  type: 'streamable-http',
  url: 'http://langflow:7860/api/v1/tars/mcp/streamable',
  headers: { 'x-api-key': 'system-key' },
  title: 'Workflow',
};

const project = (projectId: string, tarsId: string | null): WorkflowProject => ({
  projectId,
  name: projectId,
  description: '',
  owner: tarsId ? 'personal' : 'system',
  tarsId,
});

const register = () =>
  withWorkflowMcpConfig({ mcpConfig: { workflow: { ...template } } } as unknown as AppConfig, {
    fetchProjects: async () => [
      project(SHARED, null),
      project(ALICE_PROJECT, 'tars-alice'),
      project(CAROL_PROJECT, 'tars-carol'),
      project(CAROL_LOOKALIKE, 'tars-carol'),
    ],
  });

const agent = (overrides: Partial<WorkflowShareAgent> = {}): WorkflowShareAgent => ({
  id: 'agent-1',
  author: ALICE.id,
  tools: [`report_mcp_${ALICE_SERVER}`],
  ...overrides,
});

/** Alice's agent `agent-1`, viewable by whoever `viewers` names; `projects` are the Workflow
 *  projects shared with each pwc_tars user. */
const shares = (
  agents: WorkflowShareAgent[] = [agent()],
  viewers: Record<string, string[]> = { [BOB.id]: ['agent-1'] },
  projects: Record<string, [string, TTarsWorkflowShareRole][]> = {},
) => {
  const deps = {
    findAgentsBindingServer: jest.fn(async (serverName: string) =>
      serverName === ALICE_SERVER ? agents : [],
    ),
    findUserIdByTarsId: jest.fn(async (tarsId: string) =>
      tarsId === ALICE.tarsId ? ALICE.id : null,
    ),
    findViewableAgentIds: jest.fn(async (user: { id: string }, ids: string[]) =>
      ids.filter((id) => viewers[user.id]?.includes(id)),
    ),
    findSharedProjects: jest.fn(async (tarsId: string) => new Map(projects[tarsId] ?? [])),
    findUserName: jest.fn(async (tarsId: string) => NAMES[tarsId] ?? tarsId),
  } satisfies WorkflowShareAccessDeps;
  configureWorkflowShareAccess(deps);
  return deps;
};

const canBob = (toolName?: string, server = ALICE_SERVER) =>
  canUseWorkflowMcpServer(server, BOB, BOB.tarsId, toolName);

beforeEach(async () => {
  configureWorkflowShareAccess(undefined);
  await register();
});

describe('withWorkflowMcpConfig', () => {
  it('tells Langflow it has checked who reaches a personal project, and only there', async () => {
    const { mcpConfig } = await register();

    expect(mcpConfig?.[ALICE_SERVER]).toMatchObject({
      headers: { 'x-api-key': 'system-key', [WORKFLOW_ACCESS_HEADER]: 'agent-share' },
    });
    expect(mcpConfig?.[SHARED_SERVER]).toMatchObject({ headers: { 'x-api-key': 'system-key' } });
    expect(
      (mcpConfig?.[SHARED_SERVER] as { headers: Record<string, string> }).headers,
    ).not.toHaveProperty(WORKFLOW_ACCESS_HEADER);
  });
});

describe('canUseWorkflowMcpServer', () => {
  it('lets anyone reach a shared project and anything that is not a project server', async () => {
    const deps = shares([], {});

    await expect(canBob('anything', SHARED_SERVER)).resolves.toBe(true);
    await expect(canBob('anything', 'tars_github')).resolves.toBe(true);
    expect(deps.findAgentsBindingServer).not.toHaveBeenCalled();
  });

  it('lets the owner in without reading any share', async () => {
    const deps = shares([], {});

    await expect(canUseWorkflowMcpServer(ALICE_SERVER, ALICE, ALICE.tarsId, 'x')).resolves.toBe(
      true,
    );
    expect(deps.findAgentsBindingServer).not.toHaveBeenCalled();
  });

  it("reaches the flows of an owner's agent shared with the user, and only those", async () => {
    shares();

    await expect(canBob()).resolves.toBe(true);
    await expect(canBob('report')).resolves.toBe(true);
    await expect(canBob('payroll')).resolves.toBe(false);
  });

  it('refuses when no agent of the owner binding the project is shared with the user', async () => {
    shares([agent()], {});

    await expect(canBob('report')).resolves.toBe(false);
  });

  it("does not count an agent someone else built on the owner's project", async () => {
    shares([agent({ author: 'mongo-mallory' })]);

    await expect(canBob('report')).resolves.toBe(false);
  });

  it('treats a whole-server binding as every flow, and the server marker as none', async () => {
    shares([agent({ tools: [`sys__all__sys_mcp_${ALICE_SERVER}`] })]);
    await expect(canBob('payroll')).resolves.toBe(true);

    configureWorkflowShareAccess(undefined);
    shares([agent({ tools: [`sys__server__sys_mcp_${ALICE_SERVER}`] })]);
    await expect(canBob()).resolves.toBe(false);
  });

  it('refuses an unlinked account and every non-owner while unconfigured', async () => {
    shares();
    await expect(canUseWorkflowMcpServer(ALICE_SERVER, BOB, null, 'report')).resolves.toBe(false);

    configureWorkflowShareAccess(undefined);
    await expect(canBob('report')).resolves.toBe(false);
  });

  it('refuses when the shares cannot be read, without remembering it', async () => {
    const deps = shares();
    deps.findViewableAgentIds.mockRejectedValueOnce(new Error('mongo down'));

    await expect(canBob('report')).resolves.toBe(false);
    await expect(canBob('report')).resolves.toBe(true);
  });

  it('remembers an answer briefly per user, project and tool', async () => {
    const deps = shares();

    await canBob('report');
    await canBob('report');
    await canBob('payroll');

    expect(deps.findAgentsBindingServer).toHaveBeenCalledTimes(2);
  });
});

describe('assertTarsDirectMcpAccess', () => {
  it('guards personal Workflow projects at every connection and call', async () => {
    shares();

    await expect(assertTarsDirectMcpAccess(ALICE_SERVER, null, BOB)).resolves.toBeUndefined();
    await expect(
      assertTarsDirectMcpAccess(ALICE_SERVER, null, BOB, 'payroll'),
    ).rejects.toBeInstanceOf(TarsMcpAccessDeniedError);
    await expect(
      assertTarsDirectMcpAccess(ALICE_SERVER, null, { id: 'mongo-carol', tarsId: 'tars-carol' }),
    ).rejects.toBeInstanceOf(TarsMcpAccessDeniedError);
  });
});

describe('Workflow project shares', () => {
  const bobViews = (role: TTarsWorkflowShareRole, projectId = ALICE_PROJECT) =>
    shares([], {}, { [BOB.tarsId]: [[projectId, role]] });

  it('reaches every flow of a project shared with the user, any role, without agent shares', async () => {
    for (const role of ['viewer', 'editor', 'owner'] as const) {
      configureWorkflowShareAccess(undefined);
      const deps = bobViews(role);

      await expect(canBob()).resolves.toBe(true);
      await expect(canBob('report')).resolves.toBe(true);
      await expect(canBob('payroll')).resolves.toBe(true);
      expect(deps.findAgentsBindingServer).not.toHaveBeenCalled();
    }
  });

  it('opens only the projects shared with the user', async () => {
    shares([], {}, { [BOB.tarsId]: [[CAROL_PROJECT, 'viewer']] });

    await expect(canBob('report', CAROL_SERVER)).resolves.toBe(true);
    await expect(canBob('report')).resolves.toBe(false);
  });

  it('matches the whole project id, never a project that only shares its server name', async () => {
    bobViews('owner', CAROL_LOOKALIKE);

    await expect(canBob('report')).resolves.toBe(false);
    await expect(
      filterUsableWorkflowMcpConfigs({ [ALICE_SERVER]: 1, [CAROL_SERVER]: 2 }, BOB.tarsId),
    ).resolves.toEqual({});
  });

  it('falls back to agent shares when the project shares cannot be read', async () => {
    const deps = shares();
    deps.findSharedProjects.mockRejectedValue(new Error('pwc_tars down'));

    await expect(canBob('report')).resolves.toBe(true);
    await expect(canBob('payroll')).resolves.toBe(false);
  });

  it('refuses an unlinked account without asking', async () => {
    const deps = bobViews('viewer');

    await expect(canUseWorkflowMcpServer(ALICE_SERVER, BOB, null, 'report')).resolves.toBe(false);
    expect(deps.findSharedProjects).not.toHaveBeenCalled();
  });

  it('lets the user connect to and call every flow of the shared project', async () => {
    bobViews('viewer');

    await expect(assertTarsDirectMcpAccess(ALICE_SERVER, null, BOB)).resolves.toBeUndefined();
    await expect(
      assertTarsDirectMcpAccess(ALICE_SERVER, null, BOB, 'payroll'),
    ).resolves.toBeUndefined();
    await expect(
      assertTarsDirectMcpAccess(ALICE_SERVER, null, { id: 'mongo-carol', tarsId: 'tars-dave' }),
    ).rejects.toBeInstanceOf(TarsMcpAccessDeniedError);
  });
});

describe('filterUsableWorkflowMcpConfigs', () => {
  const configs = {
    [SHARED_SERVER]: 'shared',
    [ALICE_SERVER]: 'alice',
    [CAROL_SERVER]: 'carol',
    tars_github: 'gateway',
  };

  it('lists a project shared with the user beside the shared ones, and no other personal project', async () => {
    shares([], {}, { [BOB.tarsId]: [[ALICE_PROJECT, 'viewer']] });

    await expect(filterUsableWorkflowMcpConfigs(configs, BOB.tarsId)).resolves.toEqual({
      [SHARED_SERVER]: 'shared',
      [ALICE_SERVER]: 'alice',
      tars_github: 'gateway',
    });
  });

  it('keeps hiding a project only an agent share reaches', async () => {
    shares();

    await expect(filterUsableWorkflowMcpConfigs(configs, BOB.tarsId)).resolves.toEqual({
      [SHARED_SERVER]: 'shared',
      tars_github: 'gateway',
    });
  });

  it('asks for no shares when nothing would be hidden', async () => {
    const deps = shares();

    await expect(
      filterUsableWorkflowMcpConfigs(
        { [SHARED_SERVER]: 'shared', [ALICE_SERVER]: 'alice' },
        ALICE.tarsId,
      ),
    ).resolves.toEqual({ [SHARED_SERVER]: 'shared', [ALICE_SERVER]: 'alice' });
    await filterUsableWorkflowMcpConfigs({ [SHARED_SERVER]: 'shared' }, BOB.tarsId);
    expect(deps.findSharedProjects).not.toHaveBeenCalled();
  });

  it('hides every personal project from an unlinked account, and while unconfigured', async () => {
    const deps = shares([], {}, { [BOB.tarsId]: [[ALICE_PROJECT, 'viewer']] });
    await expect(filterUsableWorkflowMcpConfigs(configs, undefined)).resolves.toEqual({
      [SHARED_SERVER]: 'shared',
      tars_github: 'gateway',
    });
    expect(deps.findSharedProjects).not.toHaveBeenCalled();

    configureWorkflowShareAccess(undefined);
    await expect(filterUsableWorkflowMcpConfigs(configs, BOB.tarsId)).resolves.toEqual({
      [SHARED_SERVER]: 'shared',
      tars_github: 'gateway',
    });
  });

  it('is what the tool listings run (filterVisibleTarsMcpConfigs)', async () => {
    shares([], {}, { [BOB.tarsId]: [[ALICE_PROJECT, 'editor']] });

    await expect(
      filterVisibleTarsMcpConfigs({ [ALICE_SERVER]: 'alice', [CAROL_SERVER]: 'carol' }, BOB.tarsId),
    ).resolves.toEqual({ [ALICE_SERVER]: 'alice' });
  });
});

describe('markWorkflowSharedWithMe', () => {
  const listing = () => ({
    [SHARED_SERVER]: { title: 'Shared' },
    [ALICE_SERVER]: { title: 'Starter Project' },
    [CAROL_SERVER]: { title: 'Starter Project' },
    tars_github: { title: 'GitHub' },
  });

  it("marks each project shared with the user with its owner's name and the user's role", async () => {
    shares(
      [],
      {},
      {
        [BOB.tarsId]: [
          [ALICE_PROJECT, 'viewer'],
          [CAROL_PROJECT, 'editor'],
        ],
      },
    );

    await expect(markWorkflowSharedWithMe(listing(), BOB.tarsId)).resolves.toEqual({
      [SHARED_SERVER]: { title: 'Shared' },
      [ALICE_SERVER]: {
        title: 'Starter Project',
        tarsWorkflowSharedWithMe: { ownerName: 'Alice', role: 'viewer' },
      },
      [CAROL_SERVER]: {
        title: 'Starter Project',
        tarsWorkflowSharedWithMe: { ownerName: 'Carol', role: 'editor' },
      },
      tars_github: { title: 'GitHub' },
    });
  });

  it('copies what it marks and leaves the listing it was given alone', async () => {
    shares([], {}, { [BOB.tarsId]: [[ALICE_PROJECT, 'owner']] });
    const configs = listing();
    const alice = configs[ALICE_SERVER];

    const marked = await markWorkflowSharedWithMe(configs, BOB.tarsId);

    expect(marked[ALICE_SERVER]).not.toBe(alice);
    expect(alice).toEqual({ title: 'Starter Project' });
    expect(marked[SHARED_SERVER]).toBe(configs[SHARED_SERVER]);
  });

  it("marks neither the user's own project nor one only an agent share or a lookalike id reaches", async () => {
    shares(
      [agent()],
      { [BOB.id]: ['agent-1'] },
      {
        [BOB.tarsId]: [[CAROL_LOOKALIKE, 'owner']],
        [ALICE.tarsId]: [[CAROL_PROJECT, 'viewer']],
      },
    );

    await expect(
      markWorkflowSharedWithMe({ [ALICE_SERVER]: { title: 'Starter Project' } }, BOB.tarsId),
    ).resolves.toEqual({ [ALICE_SERVER]: { title: 'Starter Project' } });
    await expect(markWorkflowSharedWithMe(listing(), ALICE.tarsId)).resolves.toEqual({
      ...listing(),
      [CAROL_SERVER]: {
        title: 'Starter Project',
        tarsWorkflowSharedWithMe: { ownerName: 'Carol', role: 'viewer' },
      },
    });
  });

  it("reads nothing when the listing holds no one else's project", async () => {
    const deps = shares([], {}, { [ALICE.tarsId]: [[CAROL_PROJECT, 'viewer']] });

    await markWorkflowSharedWithMe({ [SHARED_SERVER]: { title: 'Shared' } }, BOB.tarsId);
    await markWorkflowSharedWithMe({ [ALICE_SERVER]: { title: 'Mine' } }, ALICE.tarsId);

    expect(deps.findSharedProjects).not.toHaveBeenCalled();
    expect(deps.findUserName).not.toHaveBeenCalled();
  });

  it('names the owner by their id when the directory cannot be read', async () => {
    const deps = shares([], {}, { [BOB.tarsId]: [[ALICE_PROJECT, 'viewer']] });
    deps.findUserName.mockRejectedValueOnce(new Error('pwc_tars is down'));

    await expect(
      markWorkflowSharedWithMe({ [ALICE_SERVER]: { title: 'Starter Project' } }, BOB.tarsId),
    ).resolves.toEqual({
      [ALICE_SERVER]: {
        title: 'Starter Project',
        tarsWorkflowSharedWithMe: { ownerName: ALICE.tarsId, role: 'viewer' },
      },
    });
  });

  it('marks nothing while unconfigured, for an unlinked account, or when the shares cannot be read', async () => {
    const configs = listing();
    await expect(markWorkflowSharedWithMe(configs, BOB.tarsId)).resolves.toBe(configs);

    const deps = shares([], {}, { [BOB.tarsId]: [[ALICE_PROJECT, 'viewer']] });
    await expect(markWorkflowSharedWithMe(configs, undefined)).resolves.toBe(configs);

    deps.findSharedProjects.mockRejectedValueOnce(new Error('pwc_tars is down'));
    await expect(markWorkflowSharedWithMe(configs, BOB.tarsId)).resolves.toBe(configs);
  });
});

describe('boundWorkflowProjects', () => {
  it("names the personal projects an agent's flows come from, each once", () => {
    expect(
      boundWorkflowProjects([
        `report_mcp_${ALICE_SERVER}`,
        `payroll_mcp_${ALICE_SERVER}`,
        `sys__all__sys_mcp_${CAROL_SERVER}`,
        `report_mcp_${SHARED_SERVER}`,
        'list_repos_mcp_tars_github',
        'web_search',
      ]),
    ).toEqual([
      {
        serverName: ALICE_SERVER,
        projectId: ALICE_PROJECT,
        name: ALICE_PROJECT,
        owner: 'tars-alice',
      },
      {
        serverName: CAROL_SERVER,
        projectId: CAROL_PROJECT,
        name: CAROL_PROJECT,
        owner: 'tars-carol',
      },
    ]);
  });

  it('takes nothing from the server marker alone, or from a server that is not registered', () => {
    expect(
      boundWorkflowProjects([
        `sys__server__sys_mcp_${ALICE_SERVER}`,
        'report_mcp_workflow_00000000',
      ]),
    ).toEqual([]);
  });
});
