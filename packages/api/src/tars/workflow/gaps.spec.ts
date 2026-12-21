import type { TTarsWorkflowShare, TTarsWorkflowShareRole } from 'librechat-data-provider';
import type { WorkflowShareGapDeps, WorkflowShareProject } from './gaps';
import type { WorkflowProjectRoles } from './roles';
import type { TarsAccount } from '~/tars/users';
import { buildWorkflowAccessDirectory } from './access';
import { createWorkflowShareGaps } from './gaps';

const REPORTS: WorkflowShareProject = {
  projectId: 'abcdef01-0000-4000-8000-000000000003',
  name: 'Reports',
  owner: 'alice',
};
const PAYROLL: WorkflowShareProject = {
  projectId: 'c0ffee00-0000-4000-8000-000000000005',
  name: 'Payroll',
  owner: 'carol',
};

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

/** Role 200 grants Workflow, 300 does not; group 7 (enabled) gives role 200, group 8 is off. */
const directory = buildWorkflowAccessDirectory(
  [
    account('alice'),
    account('bob'),
    account('carol'),
    account('no-workflow', { role_id: 300 }),
    account('via-group', { role_id: 300, user_group_id: '7' }),
  ],
  [
    { id: '7', name: 'Builders', role_id: '200', status: 1 },
    { id: '8', name: 'Retired', role_id: '200', status: 0 },
  ],
  [
    { id: 200, librechat_menu_keys: 'admin.langflow' },
    { id: 300, librechat_menu_keys: 'kb.list' },
  ],
);

const groupShare = (
  principalId: string,
  overrides: Partial<TTarsWorkflowShare> = {},
): TTarsWorkflowShare => ({
  principal_type: 'group',
  principal_id: principalId,
  role: 'viewer',
  name: principalId,
  is_active: true,
  ...overrides,
});

const checkWith = ({
  roles = {},
  shares = {},
}: {
  roles?: Record<string, [string, TTarsWorkflowShareRole][]>;
  shares?: Record<string, TTarsWorkflowShare[]>;
} = {}) => {
  const deps = {
    fetchRoles: jest.fn<Promise<WorkflowProjectRoles>, [string]>(
      async (tarsId) => new Map(roles[tarsId] ?? []),
    ),
    fetchShares: jest.fn<Promise<TTarsWorkflowShare[]>, [string]>(
      async (projectId) => shares[projectId] ?? [],
    ),
    readDirectory: jest.fn(async () => directory),
  } satisfies WorkflowShareGapDeps;
  return { deps, check: createWorkflowShareGaps(deps) };
};

const user = (id: string) => ({ principal_type: 'user' as const, principal_id: id });
const group = (id: string) => ({ principal_type: 'group' as const, principal_id: id });

describe('createWorkflowShareGaps', () => {
  it('lets through someone the project is shared with who has Workflow, in any role', async () => {
    const { check } = checkWith({
      roles: { bob: [[REPORTS.projectId, 'viewer']], 'via-group': [[REPORTS.projectId, 'owner']] },
    });

    await expect(check([REPORTS], [user('bob'), user('via-group')])).resolves.toEqual([]);
  });

  it('refuses someone the project is not shared with, naming the project', async () => {
    const { check } = checkWith({ roles: { bob: [[REPORTS.projectId, 'editor']] } });

    await expect(check([REPORTS, PAYROLL], [user('bob')])).resolves.toEqual([
      {
        principal_type: 'user',
        principal_id: 'bob',
        projects: [{ project_id: PAYROLL.projectId, name: 'Payroll', reason: 'not_shared' }],
      },
    ]);
  });

  it('refuses someone the project is shared with but who has no Workflow', async () => {
    const { check } = checkWith({ roles: { 'no-workflow': [[REPORTS.projectId, 'owner']] } });

    await expect(check([REPORTS], [user('no-workflow')])).resolves.toEqual([
      {
        principal_type: 'user',
        principal_id: 'no-workflow',
        projects: [{ project_id: REPORTS.projectId, name: 'Reports', reason: 'no_workflow' }],
      },
    ]);
  });

  it("asks nothing about a project's own owner", async () => {
    const { deps, check } = checkWith();

    await expect(check([REPORTS], [user('alice')])).resolves.toEqual([]);
    expect(deps.fetchRoles).not.toHaveBeenCalled();

    await expect(check([REPORTS, PAYROLL], [user('alice')])).resolves.toEqual([
      {
        principal_type: 'user',
        principal_id: 'alice',
        projects: [{ project_id: PAYROLL.projectId, name: 'Payroll', reason: 'not_shared' }],
      },
    ]);
  });

  it("takes a group's own share only, and not a disabled one", async () => {
    const { deps, check } = checkWith({
      shares: {
        [REPORTS.projectId]: [groupShare('7'), groupShare('8', { is_active: false })],
        [PAYROLL.projectId]: [groupShare('9', { principal_type: 'user' })],
      },
    });

    await expect(check([REPORTS, PAYROLL], [group('7'), group('8'), group('9')])).resolves.toEqual([
      {
        principal_type: 'group',
        principal_id: '7',
        projects: [{ project_id: PAYROLL.projectId, name: 'Payroll', reason: 'not_shared' }],
      },
      {
        principal_type: 'group',
        principal_id: '8',
        projects: [
          { project_id: REPORTS.projectId, name: 'Reports', reason: 'not_shared' },
          { project_id: PAYROLL.projectId, name: 'Payroll', reason: 'not_shared' },
        ],
      },
      {
        principal_type: 'group',
        principal_id: '9',
        projects: [
          { project_id: REPORTS.projectId, name: 'Reports', reason: 'not_shared' },
          { project_id: PAYROLL.projectId, name: 'Payroll', reason: 'not_shared' },
        ],
      },
    ]);
    expect(deps.fetchShares).toHaveBeenCalledTimes(2);
    expect(deps.readDirectory).not.toHaveBeenCalled();
  });

  it('reads nothing without projects or targets, and nothing about groups for users alone', async () => {
    const { deps, check } = checkWith({ roles: { bob: [[REPORTS.projectId, 'viewer']] } });

    await expect(check([], [user('bob')])).resolves.toEqual([]);
    await expect(check([REPORTS], [])).resolves.toEqual([]);
    expect(deps.readDirectory).not.toHaveBeenCalled();

    await check([REPORTS], [user('bob')]);
    expect(deps.fetchShares).not.toHaveBeenCalled();
  });

  it('throws when pwc_tars cannot answer, rather than refusing everyone', async () => {
    const { deps, check } = checkWith();
    deps.fetchRoles.mockRejectedValueOnce(new Error('pwc_tars is down'));

    await expect(check([REPORTS], [user('bob')])).rejects.toThrow('pwc_tars is down');

    deps.fetchShares.mockRejectedValueOnce(new Error('pwc_tars is down'));
    await expect(check([REPORTS], [group('7')])).rejects.toThrow('pwc_tars is down');
  });
});
