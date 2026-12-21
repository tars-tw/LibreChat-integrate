import type { TTarsWorkflowShare } from 'librechat-data-provider';
import type { Response } from 'express';
import type { WorkflowShareDeps } from './share';
import type { TarsAccount } from '~/tars/users';
import {
  parseWorkflowShares,
  diffWorkflowShares,
  describeWorkflowShareChanges,
  createWorkflowSharesSaveHandler,
  createWorkflowSharesReadHandler,
} from './share';
import { buildWorkflowAccessDirectory } from './access';
import { TarsRequestError } from '~/tars/client';

const PROJECT_ID = '36caa181-5172-4d37-9eb9-3aced42e82c1';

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

/** Role 200 grants Workflow, 300 does not; 1 is the admin role. */
const directory = buildWorkflowAccessDirectory(
  [
    account('creator', { display_name: 'PwC_Milk' }),
    account('admin', { role_id: 1 }),
    account('co-owner'),
    account('editor'),
    account('alice', { display_name: 'Alice' }),
    account('no-workflow', { role_id: 300, display_name: 'Nobody' }),
    account('gone', { status: 'disabled' }),
  ],
  [],
  [
    { id: 1, librechat_menu_keys: '' },
    { id: 200, librechat_menu_keys: 'admin.langflow' },
    { id: 300, librechat_menu_keys: 'kb.list' },
  ],
);

const share = (
  principal_id: string,
  role: TTarsWorkflowShare['role'],
  overrides: Partial<TTarsWorkflowShare> = {},
): TTarsWorkflowShare => ({
  principal_type: 'user',
  principal_id,
  role,
  name: principal_id,
  email: null,
  is_active: true,
  ...overrides,
});

const PROJECT = {
  projectId: PROJECT_ID,
  name: 'Milk Project',
  ownerTarsId: 'creator',
  ownerIsSystem: false,
};

const mockResponse = () => {
  const res = { set: jest.fn(), status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
};

const requestOf = (tarsId: string | undefined, body?: object, projectId = PROJECT_ID) =>
  ({ user: tarsId ? { tarsId } : {}, params: { projectId }, body }) as never;

const depsWith = (overrides: Partial<WorkflowShareDeps> = {}): WorkflowShareDeps => ({
  readSecret: () => 'secret',
  readOrigin: () => 'http://langflow:7860',
  fetchProject: jest.fn().mockResolvedValue(PROJECT),
  invalidate: jest.fn().mockResolvedValue(undefined),
  forgetRoles: jest.fn(),
  readDirectory: async () => directory,
  readShares: jest.fn().mockResolvedValue([share('editor', 'editor')]),
  readRole: jest.fn().mockResolvedValue(null),
  saveShares: jest.fn().mockResolvedValue(undefined),
  recordAudit: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

const read = async (tarsId: string | undefined, deps: WorkflowShareDeps, projectId?: string) => {
  const res = mockResponse();
  await createWorkflowSharesReadHandler(deps)(
    requestOf(tarsId, undefined, projectId),
    res as unknown as Response,
  );
  return res;
};

const save = async (tarsId: string, shares: object[], deps: WorkflowShareDeps) => {
  const res = mockResponse();
  await createWorkflowSharesSaveHandler(deps)(
    requestOf(tarsId, { shares }),
    res as unknown as Response,
  );
  return res;
};

describe('who may read and change a Workflow project’s shares', () => {
  it('lets the creator read them, naming the creator from pwc_tars', async () => {
    const deps = depsWith();
    const res = await read('creator', deps);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    expect(res.json).toHaveBeenCalledWith({
      project: {
        projectId: PROJECT_ID,
        name: 'Milk Project',
        ownerTarsId: 'creator',
        ownerName: 'PwC_Milk',
        ownerIsSystem: false,
      },
      shares: [share('editor', 'editor')],
    });
    expect(deps.readRole).not.toHaveBeenCalled();
  });

  it('lets someone a share made an owner in, and nobody with a lesser role', async () => {
    const owner = await read(
      'co-owner',
      depsWith({ readRole: jest.fn().mockResolvedValue('owner') }),
    );
    expect(owner.status).toHaveBeenCalledWith(200);

    const deps = depsWith({ readRole: jest.fn().mockResolvedValue('editor') });
    const editor = await read('editor', deps);
    expect(editor.status).toHaveBeenCalledWith(403);
    expect(deps.readRole).toHaveBeenCalledWith('editor', PROJECT_ID);
    expect(deps.readShares).not.toHaveBeenCalled();
  });

  it('lets a pwc_tars admin manage any project, the system account’s included', async () => {
    const deps = depsWith({
      fetchProject: jest
        .fn()
        .mockResolvedValue({ ...PROJECT, ownerTarsId: null, ownerIsSystem: true }),
    });
    const res = await read('admin', deps);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].project).toMatchObject({
      ownerTarsId: null,
      ownerName: null,
      ownerIsSystem: true,
    });
    expect(deps.readRole).not.toHaveBeenCalled();
  });

  it('refuses an operator who no longer has Workflow, even the creator of the project', async () => {
    const deps = depsWith({
      fetchProject: jest.fn().mockResolvedValue({ ...PROJECT, ownerTarsId: 'no-workflow' }),
    });
    const res = await read('no-workflow', deps);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(deps.readShares).not.toHaveBeenCalled();
  });

  it('answers a missing project, an unlinked one, a bad id and a missing account', async () => {
    const missing = await read(
      'admin',
      depsWith({ fetchProject: jest.fn().mockResolvedValue(null) }),
    );
    expect(missing.status).toHaveBeenCalledWith(404);

    const unlinked = await read(
      'admin',
      depsWith({ fetchProject: jest.fn().mockResolvedValue({ ...PROJECT, ownerTarsId: null }) }),
    );
    expect(unlinked.status).toHaveBeenCalledWith(409);

    const deps = depsWith();
    const badId = await read('admin', deps, 'not-a-uuid');
    expect(badId.status).toHaveBeenCalledWith(400);
    expect(deps.fetchProject).not.toHaveBeenCalled();

    expect((await read(undefined, depsWith())).status).toHaveBeenCalledWith(403);
  });

  it('answers 502 when Langflow cannot be reached, and 503 when it is not configured', async () => {
    const unreachable = await read(
      'creator',
      depsWith({ fetchProject: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')) }),
    );
    expect(unreachable.status).toHaveBeenCalledWith(502);

    const unconfigured = await read('creator', depsWith({ readSecret: () => null }));
    expect(unconfigured.status).toHaveBeenCalledWith(503);
  });
});

describe('saving a Workflow project’s shares', () => {
  it('saves, audits who changed and drops LibreChat’s and Langflow’s cached roles', async () => {
    const saved = [
      share('alice', 'viewer', { name: 'Alice' }),
      share('g-1', 'editor', {
        principal_type: 'group',
        name: '研發部',
      }),
    ];
    const deps = depsWith({
      readShares: jest
        .fn()
        .mockResolvedValueOnce([share('editor', 'editor'), share('co-owner', 'viewer')])
        .mockResolvedValueOnce(saved),
    });
    const wanted = [
      { principal_type: 'user', principal_id: 'alice', role: 'viewer' },
      { principal_type: 'group', principal_id: 'g-1', role: 'editor' },
      { principal_type: 'user', principal_id: 'co-owner', role: 'owner' },
    ];

    const res = await save('creator', wanted, deps);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(deps.saveShares).toHaveBeenCalledWith(PROJECT, wanted, 'creator');
    expect(deps.recordAudit).toHaveBeenCalledWith('creator', {
      action_type: 'UPDATE',
      module: 'workflow',
      target_type: 'project',
      target_name: 'Milk Project',
      description:
        '設定 Workflow 專案「Milk Project」的分享：新增 Alice（檢視者）、群組 研發部（編輯者）；co-owner 改為擁有者；移除 editor',
    });
    expect(deps.invalidate).toHaveBeenCalledWith('http://langflow:7860', 'secret');
    expect(deps.forgetRoles).toHaveBeenCalledTimes(1);
    expect(res.json.mock.calls[0][0].shares).toEqual(saved);
  });

  it('refuses individuals without Workflow, naming them, but never a group', async () => {
    const deps = depsWith({ readShares: jest.fn().mockResolvedValue([]) });
    const res = await save(
      'creator',
      [
        { principal_type: 'user', principal_id: 'no-workflow', role: 'viewer' },
        { principal_type: 'user', principal_id: 'gone', role: 'viewer' },
        { principal_type: 'user', principal_id: 'deleted-user', role: 'viewer' },
        { principal_type: 'group', principal_id: 'g-without-workflow', role: 'viewer' },
        { principal_type: 'user', principal_id: 'alice', role: 'editor' },
      ],
      deps,
    );

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: 'TARS_WORKFLOW_SHARE_NO_ACCESS',
      blocked: [
        { principal_id: 'no-workflow', name: 'Nobody', standing: 'revoked' },
        { principal_id: 'gone', name: 'gone', standing: 'disabled' },
        { principal_id: 'deleted-user', name: 'deleted-user', standing: 'deleted' },
      ],
    });
    expect(deps.saveShares).not.toHaveBeenCalled();
    expect(deps.recordAudit).not.toHaveBeenCalled();
    expect(deps.forgetRoles).not.toHaveBeenCalled();
  });

  it('keeps someone who lost Workflow when their share is left as it was', async () => {
    const deps = depsWith({
      readShares: jest
        .fn()
        .mockResolvedValue([share('no-workflow', 'viewer'), share('editor', 'editor')]),
    });
    const res = await save(
      'creator',
      [{ principal_type: 'user', principal_id: 'no-workflow', role: 'viewer' }],
      deps,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(deps.saveShares).toHaveBeenCalled();
  });

  it('writes nothing when nothing changed', async () => {
    const deps = depsWith();
    const res = await save(
      'creator',
      [{ principal_type: 'user', principal_id: 'editor', role: 'editor' }],
      deps,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(deps.saveShares).not.toHaveBeenCalled();
    expect(deps.recordAudit).not.toHaveBeenCalled();
    expect(deps.invalidate).not.toHaveBeenCalled();
    expect(deps.forgetRoles).not.toHaveBeenCalled();
  });

  it('relays pwc_tars’s reason for refusing a save', async () => {
    const deps = depsWith({
      saveShares: jest
        .fn()
        .mockRejectedValue(
          new TarsRequestError(400, '/save', '專案建立者本來就是擁有者，不需要分享給自己'),
        ),
    });
    const res = await save(
      'creator',
      [{ principal_type: 'user', principal_id: 'creator', role: 'viewer' }],
      deps,
    );

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: '專案建立者本來就是擁有者，不需要分享給自己' });
    expect(deps.recordAudit).not.toHaveBeenCalled();
    expect(deps.forgetRoles).not.toHaveBeenCalled();
  });

  it('still answers the save when the audit, the cache drop or the read-back fail', async () => {
    const deps = depsWith({
      readShares: jest
        .fn()
        .mockResolvedValueOnce([share('editor', 'editor', { name: 'Editor' })])
        .mockRejectedValueOnce(new Error('pwc_tars went away')),
      recordAudit: jest.fn().mockRejectedValue(new Error('audit down')),
      invalidate: jest.fn().mockRejectedValue(new Error('Langflow down')),
    });
    const res = await save(
      'creator',
      [
        { principal_type: 'user', principal_id: 'editor', role: 'owner' },
        { principal_type: 'user', principal_id: 'alice', role: 'viewer' },
      ],
      deps,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(deps.forgetRoles).toHaveBeenCalledTimes(1);
    expect(res.json.mock.calls[0][0].shares).toEqual([
      share('editor', 'owner', { name: 'Editor' }),
      {
        principal_type: 'user',
        principal_id: 'alice',
        role: 'viewer',
        name: 'Alice',
        is_active: true,
      },
    ]);
  });

  it('refuses a malformed body before asking anyone', async () => {
    const deps = depsWith();
    const res = await save('creator', [{ principal_type: 'role', principal_id: 'x' }], deps);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(deps.fetchProject).not.toHaveBeenCalled();
  });
});

describe('share list helpers', () => {
  it('reads each person or group once, with a known role', () => {
    expect(
      parseWorkflowShares({
        shares: [{ principal_type: 'user', principal_id: ' a ', role: 'owner' }],
      }),
    ).toEqual([{ principal_type: 'user', principal_id: 'a', role: 'owner' }]);
    expect(parseWorkflowShares({})).toBe('shares must be an array');
    expect(
      parseWorkflowShares({
        shares: [
          { principal_type: 'user', principal_id: 'a', role: 'viewer' },
          { principal_type: 'user', principal_id: 'a', role: 'owner' },
        ],
      }),
    ).toBe('a is listed twice');
    expect(
      parseWorkflowShares({
        shares: [
          { principal_type: 'user', principal_id: 'a', role: 'viewer' },
          { principal_type: 'group', principal_id: 'a', role: 'viewer' },
        ],
      }),
    ).toHaveLength(2);
    expect(
      typeof parseWorkflowShares({
        shares: [{ principal_type: 'user', principal_id: 'a', role: 'admin' }],
      }),
    ).toBe('string');
  });

  it('cuts a long audit line rather than losing it', () => {
    const added = Array.from({ length: 200 }, (_, index) => ({
      principal_type: 'user' as const,
      principal_id: `user-${index}`,
      role: 'viewer' as const,
    }));
    const line = describeWorkflowShareChanges(
      'P',
      diffWorkflowShares([], added),
      (entry) => entry.principal_id,
    );
    expect(line).toHaveLength(1000);
    expect(line.endsWith('…')).toBe(true);
  });
});
