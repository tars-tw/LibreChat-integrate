import { logger } from '@librechat/data-schemas';
import type {
  TTarsWorkflowShare,
  TTarsWorkflowShareRole,
  TTarsWorkflowShareBlock,
  TTarsWorkflowShareInput,
  TTarsWorkflowShareProject,
  TTarsWorkflowSharesResponse,
} from 'librechat-data-provider';
import type { Request, Response } from 'express';
import type { LangflowServiceFetchOptions } from '~/tars/langflow/client';
import type { TarsActionLogEntry } from '~/tars/syslogs';
import type { WorkflowAccessDirectory } from './access';
import type { WorkflowProjectOwner } from './service';
import {
  resolveLangflowOrigin,
  invalidateWorkflowShares,
  fetchWorkflowProjectOwner,
} from './service';
import { langflowServiceFetch } from '~/tars/langflow/client';
import { isWorkflowAdmin, workflowStanding } from './access';
import { readWorkflowAccessDirectory } from './handlers';
import { resolveWorkflowTicketSecret } from './ticket';
import { recordTarsActionLog } from '~/tars/syslogs';
import { tarsErrorReply } from '~/tars/client';

const PERMISSIONS_PATH = '/api/langflow-service/workflow-permissions';
const PWC_TARS_TIMEOUT_MS = 10_000;
/** More than a project is ever shared with, small enough to bound one save. */
const MAX_SHARES = 500;
const AUDIT_DESCRIPTION_LIMIT = 1000;
const PROJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const WORKFLOW_SHARE_ROLES: readonly TTarsWorkflowShareRole[] = [
  'viewer',
  'editor',
  'owner',
];

/** pwc_tars's own words for the roles, as its 系統操作稽核 reads them. */
const ROLE_LABELS: Record<TTarsWorkflowShareRole, string> = {
  viewer: '檢視者',
  editor: '編輯者',
  owner: '擁有者',
};

interface PwcTarsProjectShares {
  project_id: string;
  project_owner_id: string | null;
  principals: TTarsWorkflowShare[];
}

interface PwcTarsUserRoles {
  projects: { project_id: string; role: TTarsWorkflowShareRole }[];
}

export interface WorkflowShareDeps {
  readSecret: () => string | null;
  readOrigin: () => string | null;
  /** Langflow: the project and its creator, or null when there is no such project. */
  fetchProject: (
    origin: string,
    secret: string,
    projectId: string,
  ) => Promise<WorkflowProjectOwner | null>;
  /** Langflow: drop its cached share roles. */
  invalidate: (origin: string, secret: string) => Promise<void>;
  readDirectory: () => Promise<WorkflowAccessDirectory>;
  /** pwc_tars: who the project is shared with now. */
  readShares: (projectId: string) => Promise<TTarsWorkflowShare[]>;
  /** pwc_tars: the role a share gives `tarsId` on the project, directly or through a group. */
  readRole: (tarsId: string, projectId: string) => Promise<TTarsWorkflowShareRole | null>;
  /** pwc_tars: replace the project's share list, recorded as `actorTarsId`'s change. */
  saveShares: (
    project: WorkflowProjectOwner,
    shares: TTarsWorkflowShareInput[],
    actorTarsId: string,
  ) => Promise<void>;
  recordAudit: (actorTarsId: string, entry: TarsActionLogEntry) => Promise<void>;
}

const permissionsCall = <T>(
  path: string,
  options: Omit<LangflowServiceFetchOptions, 'timeoutMs'>,
) =>
  langflowServiceFetch<T>(`${PERMISSIONS_PATH}${path}`, {
    timeoutMs: PWC_TARS_TIMEOUT_MS,
    ...options,
  });

const defaultDeps: WorkflowShareDeps = {
  readSecret: () => resolveWorkflowTicketSecret(),
  readOrigin: () => resolveLangflowOrigin(),
  fetchProject: fetchWorkflowProjectOwner,
  invalidate: invalidateWorkflowShares,
  readDirectory: readWorkflowAccessDirectory,
  readShares: async (projectId) =>
    (
      await permissionsCall<PwcTarsProjectShares>('/project', {
        method: 'GET',
        query: { project_id: projectId },
      })
    )?.principals ?? [],
  readRole: async (tarsId, projectId) => {
    const data = await permissionsCall<PwcTarsUserRoles>('/user', {
      method: 'GET',
      query: { user_id: tarsId, project_id: projectId },
    });
    return data?.projects.find((project) => project.project_id === projectId)?.role ?? null;
  },
  saveShares: async (project, shares, actorTarsId) => {
    await permissionsCall('/project/save', {
      method: 'POST',
      tarsUserId: actorTarsId,
      body: {
        project_id: project.projectId,
        project_owner_id: project.ownerTarsId,
        principals: shares,
      },
    });
  },
  recordAudit: recordTarsActionLog,
};

type WorkflowShareRequest = Request<{ projectId?: string }> & { user?: { tarsId?: string } };

/** The project, the operator and the directory, once the operator may manage its shares. */
interface ShareOperator {
  origin: string;
  secret: string;
  tarsId: string;
  project: WorkflowProjectOwner;
  directory: WorkflowAccessDirectory;
}

const fail = (res: Response, status: number, error: string): null => {
  res.status(status).json({ error });
  return null;
};

const shareKey = (share: Pick<TTarsWorkflowShare, 'principal_type' | 'principal_id'>) =>
  `${share.principal_type}:${share.principal_id}`;

const displayNameOf = (tarsId: string, directory: WorkflowAccessDirectory): string => {
  const user = directory.users.get(tarsId);
  return user?.display_name?.trim() || user?.username || tarsId;
};

const projectOf = (
  project: WorkflowProjectOwner,
  directory: WorkflowAccessDirectory,
): TTarsWorkflowShareProject => ({
  projectId: project.projectId,
  name: project.name,
  ownerTarsId: project.ownerIsSystem ? null : project.ownerTarsId,
  ownerName:
    project.ownerIsSystem || !project.ownerTarsId
      ? null
      : displayNameOf(project.ownerTarsId, directory),
  ownerIsSystem: project.ownerIsSystem,
});

/**
 * Admits the creator, someone a share made an owner, or a pwc_tars admin — each of whom must
 * still have Workflow — and answers everyone else. A project of a Langflow account no pwc_tars
 * user is linked to cannot be shared, since pwc_tars would have no creator to record.
 */
async function admitOperator(
  req: WorkflowShareRequest,
  res: Response,
  deps: WorkflowShareDeps,
): Promise<ShareOperator | null> {
  const secret = deps.readSecret();
  const origin = deps.readOrigin();
  if (!secret || !origin) {
    return fail(res, 503, 'Workflow sign-in is not configured');
  }
  const tarsId = req.user?.tarsId;
  if (!tarsId) {
    return fail(res, 403, 'Workflow needs a pwc_tars account');
  }
  const projectId = req.params.projectId ?? '';
  if (!PROJECT_ID.test(projectId)) {
    return fail(res, 400, 'projectId must be a UUID');
  }

  let directory: WorkflowAccessDirectory;
  let project: WorkflowProjectOwner | null;
  try {
    [directory, project] = await Promise.all([
      deps.readDirectory(),
      deps.fetchProject(origin, secret, projectId.toLowerCase()),
    ]);
  } catch (error) {
    logger.error('[workflowShares] Could not read the project or the pwc_tars directory', error);
    return fail(res, 502, 'Failed to reach Langflow or pwc_tars');
  }
  if (workflowStanding(tarsId, directory) !== 'granted') {
    return fail(res, 403, 'pwc_tars menu access required');
  }
  if (!project) {
    return fail(res, 404, 'Project not found');
  }
  if (!project.ownerTarsId && !project.ownerIsSystem) {
    return fail(res, 409, 'This project belongs to no pwc_tars user and cannot be shared');
  }
  const operator = { origin, secret, tarsId, project, directory };
  if (project.ownerTarsId === tarsId || isWorkflowAdmin(tarsId, directory)) {
    return operator;
  }
  let role: TTarsWorkflowShareRole | null;
  try {
    role = await deps.readRole(tarsId, project.projectId);
  } catch (error) {
    logger.error('[workflowShares] Could not read the operator’s share role', error);
    return fail(res, 502, 'Failed to reach pwc_tars');
  }
  if (role !== 'owner') {
    return fail(res, 403, 'Only the project’s owners or an admin may share it');
  }
  return operator;
}

const relayPwcTarsError = (res: Response, error: unknown, label: string) => {
  logger.error(`[workflowShares] ${label}`, error);
  const { status, ...body } = tarsErrorReply(error, label);
  res.status(status >= 500 ? 502 : status).json(body);
};

const isRole = (value: unknown): value is TTarsWorkflowShareRole =>
  WORKFLOW_SHARE_ROLES.includes(value as TTarsWorkflowShareRole);

/** The body's share list, each person or group once; a string naming what is wrong otherwise. */
export function parseWorkflowShares(body: unknown): TTarsWorkflowShareInput[] | string {
  const shares = (body as { shares?: unknown } | undefined)?.shares;
  if (!Array.isArray(shares)) {
    return 'shares must be an array';
  }
  if (shares.length > MAX_SHARES) {
    return `shares holds at most ${MAX_SHARES} entries`;
  }
  const parsed: TTarsWorkflowShareInput[] = [];
  const seen = new Set<string>();
  for (const entry of shares as Partial<TTarsWorkflowShareInput>[]) {
    const type = entry?.principal_type;
    const id = typeof entry?.principal_id === 'string' ? entry.principal_id.trim() : '';
    if ((type !== 'user' && type !== 'group') || !id || !isRole(entry?.role)) {
      return 'each share needs principal_type user or group, principal_id and role viewer, editor or owner';
    }
    const share = { principal_type: type, principal_id: id, role: entry.role };
    if (seen.has(shareKey(share))) {
      return `${id} is listed twice`;
    }
    seen.add(shareKey(share));
    parsed.push(share);
  }
  return parsed;
}

export interface WorkflowShareChanges {
  added: TTarsWorkflowShareInput[];
  rerolled: TTarsWorkflowShareInput[];
  removed: TTarsWorkflowShare[];
}

export function diffWorkflowShares(
  current: TTarsWorkflowShare[],
  wanted: TTarsWorkflowShareInput[],
): WorkflowShareChanges {
  const before = new Map(current.map((share) => [shareKey(share), share]));
  const wantedKeys = new Set(wanted.map(shareKey));
  return {
    added: wanted.filter((share) => !before.has(shareKey(share))),
    rerolled: wanted.filter((share) => {
      const role = before.get(shareKey(share))?.role;
      return role != null && role !== share.role;
    }),
    removed: current.filter((share) => !wantedKeys.has(shareKey(share))),
  };
}

const hasChanges = ({ added, rerolled, removed }: WorkflowShareChanges) =>
  added.length + rerolled.length + removed.length > 0;

/**
 * The individuals a save would add or re-role who do not have Workflow now. A group is never
 * refused: only its members with Workflow get in. Someone already shared, unchanged, stays.
 */
export function blockedWorkflowShares(
  changes: WorkflowShareChanges,
  directory: WorkflowAccessDirectory,
): TTarsWorkflowShareBlock[] {
  return [...changes.added, ...changes.rerolled].flatMap((share) => {
    if (share.principal_type !== 'user') {
      return [];
    }
    const standing = workflowStanding(share.principal_id, directory);
    if (standing === 'granted') {
      return [];
    }
    return [
      {
        principal_id: share.principal_id,
        name: displayNameOf(share.principal_id, directory),
        standing,
      },
    ];
  });
}

/** The 系統操作稽核 line for one save: who was added, re-roled and removed. */
export function describeWorkflowShareChanges(
  projectName: string,
  changes: WorkflowShareChanges,
  nameOf: (share: Pick<TTarsWorkflowShare, 'principal_type' | 'principal_id'>) => string,
): string {
  const label = (share: Pick<TTarsWorkflowShare, 'principal_type' | 'principal_id'>) =>
    share.principal_type === 'group' ? `群組 ${nameOf(share)}` : nameOf(share);
  const parts = [
    changes.added.length > 0 &&
      `新增 ${changes.added.map((share) => `${label(share)}（${ROLE_LABELS[share.role]}）`).join('、')}`,
    changes.rerolled.length > 0 &&
      changes.rerolled.map((share) => `${label(share)} 改為${ROLE_LABELS[share.role]}`).join('、'),
    changes.removed.length > 0 && `移除 ${changes.removed.map(label).join('、')}`,
  ].filter((part): part is string => !!part);
  const description = `設定 Workflow 專案「${projectName}」的分享：${parts.join('；')}`;
  return description.length > AUDIT_DESCRIPTION_LIMIT
    ? `${description.slice(0, AUDIT_DESCRIPTION_LIMIT - 1)}…`
    : description;
}

/**
 * `GET /api/tars/workflow/projects/:projectId/shares`: who a project is shared with, for its
 * creator, someone a share made an owner, or a pwc_tars admin.
 */
export function createWorkflowSharesReadHandler(
  overrides: Partial<WorkflowShareDeps> = {},
): (req: WorkflowShareRequest, res: Response) => Promise<void> {
  const deps = { ...defaultDeps, ...overrides };
  return async (req, res) => {
    const operator = await admitOperator(req, res, deps);
    if (!operator) {
      return;
    }
    try {
      const shares = await deps.readShares(operator.project.projectId);
      const body: TTarsWorkflowSharesResponse = {
        project: projectOf(operator.project, operator.directory),
        shares,
      };
      res.set('Cache-Control', 'private, no-store');
      res.status(200).json(body);
    } catch (error) {
      relayPwcTarsError(res, error, 'Could not read the project’s shares');
    }
  };
}

/**
 * `PUT /api/tars/workflow/projects/:projectId/shares` `{ shares }`: replaces the project's share
 * list. Someone added or re-roled without Workflow is refused with 409 and the list of them; a
 * saved change goes to pwc_tars's 系統操作稽核 (pwc_tars's own route records none) and Langflow
 * drops its cached roles. Neither follow-up can undo the save, so their failures are logged.
 */
export function createWorkflowSharesSaveHandler(
  overrides: Partial<WorkflowShareDeps> = {},
): (req: WorkflowShareRequest, res: Response) => Promise<void> {
  const deps = { ...defaultDeps, ...overrides };
  return async (req, res) => {
    const wanted = parseWorkflowShares(req.body);
    if (typeof wanted === 'string') {
      res.status(400).json({ error: wanted });
      return;
    }
    const operator = await admitOperator(req, res, deps);
    if (!operator) {
      return;
    }
    const { project, directory, tarsId } = operator;

    let current: TTarsWorkflowShare[];
    try {
      current = await deps.readShares(project.projectId);
    } catch (error) {
      relayPwcTarsError(res, error, 'Could not read the project’s shares');
      return;
    }
    const changes = diffWorkflowShares(current, wanted);
    const reply = (shares: TTarsWorkflowShare[]) => {
      const body: TTarsWorkflowSharesResponse = { project: projectOf(project, directory), shares };
      res.set('Cache-Control', 'private, no-store');
      res.status(200).json(body);
    };
    if (!hasChanges(changes)) {
      reply(current);
      return;
    }
    const blocked = blockedWorkflowShares(changes, directory);
    if (blocked.length > 0) {
      res.status(409).json({ error: 'TARS_WORKFLOW_SHARE_NO_ACCESS', blocked });
      return;
    }

    try {
      await deps.saveShares(project, wanted, tarsId);
    } catch (error) {
      relayPwcTarsError(res, error, 'Could not save the project’s shares');
      return;
    }

    let saved: TTarsWorkflowShare[] | null = null;
    try {
      saved = await deps.readShares(project.projectId);
    } catch (error) {
      logger.warn(
        `[workflowShares] Saved, but could not read the shares back: ${(error as Error).message}`,
      );
    }
    const names = new Map(
      [...current, ...(saved ?? [])].map((share) => [shareKey(share), share.name]),
    );
    const nameOf = (share: Pick<TTarsWorkflowShare, 'principal_type' | 'principal_id'>) =>
      names.get(shareKey(share)) ||
      (share.principal_type === 'user'
        ? displayNameOf(share.principal_id, directory)
        : share.principal_id);

    try {
      await deps.recordAudit(tarsId, {
        action_type: 'UPDATE',
        module: 'workflow',
        target_type: 'project',
        target_name: project.name,
        description: describeWorkflowShareChanges(project.name, changes, nameOf),
      });
    } catch (error) {
      logger.error('[workflowShares] Saved, but could not audit the change', error);
    }
    try {
      await deps.invalidate(operator.origin, operator.secret);
    } catch (error) {
      logger.warn(
        `[workflowShares] Langflow keeps its cached roles until they expire: ${(error as Error).message}`,
      );
    }

    const before = new Map(current.map((share) => [shareKey(share), share]));
    reply(
      saved ??
        wanted.map((share) => ({
          is_active: true,
          ...before.get(shareKey(share)),
          ...share,
          name: nameOf(share),
        })),
    );
  };
}
