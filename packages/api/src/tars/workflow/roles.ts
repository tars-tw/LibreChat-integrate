import { logger } from '@librechat/data-schemas';
import type { TTarsWorkflowShare, TTarsWorkflowShareRole } from 'librechat-data-provider';
import type { WorkflowAccessDirectory } from './access';
import { langflowServiceFetch } from '~/tars/langflow/client';
import { readWorkflowAccessDirectory } from './handlers';
import { workflowStanding } from './access';

/**
 * Workflow project sharing as LibreChat reads it: the projects pwc_tars (`sys_workflow_permission`)
 * shares with a person, directly or through an enabled group, each with the highest role. The
 * share dialog writes them (`./share`), Langflow enforces them on the Workflow page, and the same
 * people may pick and call the project's flows as agent tools (`~/langflow/access`).
 *
 * A share counts only while the person has Workflow, as on the Workflow page: a group member
 * without it neither enters the project nor finds it among the tools. Answers are cached per
 * person and dropped when a share is saved here; while pwc_tars cannot answer there are no shares,
 * never an error.
 */

export const WORKFLOW_PERMISSIONS_PATH = '/api/langflow-service/workflow-permissions';
export const WORKFLOW_PERMISSIONS_TIMEOUT_MS = 10_000;
const ROLES_TTL_MS = 30_000;
const FAILURE_TTL_MS = 5_000;
/** Past this many cached people, expired answers are swept before the next one is added. */
const SWEEP_THRESHOLD = 500;

/** The projects shared with someone, by project id (lower case), with their role. */
export type WorkflowProjectRoles = ReadonlyMap<string, TTarsWorkflowShareRole>;

interface PwcTarsUserRoles {
  projects: { project_id: string; role: TTarsWorkflowShareRole }[];
}

interface PwcTarsProjectShares {
  project_id: string;
  project_owner_id: string | null;
  principals: TTarsWorkflowShare[];
}

const NO_ROLES: WorkflowProjectRoles = new Map();

/**
 * pwc_tars `GET /workflow-permissions/user`: the projects shared with `tarsId`, or only
 * `projectId`. Their own projects are not listed, and a disabled or unknown user has none. Throws
 * when pwc_tars cannot answer.
 */
export async function fetchWorkflowProjectRoles(
  tarsId: string,
  projectId?: string,
): Promise<WorkflowProjectRoles> {
  const data = await langflowServiceFetch<PwcTarsUserRoles>(`${WORKFLOW_PERMISSIONS_PATH}/user`, {
    method: 'GET',
    timeoutMs: WORKFLOW_PERMISSIONS_TIMEOUT_MS,
    query: { user_id: tarsId, project_id: projectId },
  });
  return new Map(
    (data?.projects ?? []).map((project) => [project.project_id.toLowerCase(), project.role]),
  );
}

/**
 * pwc_tars `GET /workflow-permissions/project`: who `projectId` is shared with, users and groups,
 * disabled ones included (`is_active`). Throws when pwc_tars cannot answer.
 */
export async function fetchWorkflowProjectShares(projectId: string): Promise<TTarsWorkflowShare[]> {
  const data = await langflowServiceFetch<PwcTarsProjectShares>(
    `${WORKFLOW_PERMISSIONS_PATH}/project`,
    {
      method: 'GET',
      timeoutMs: WORKFLOW_PERMISSIONS_TIMEOUT_MS,
      query: { project_id: projectId },
    },
  );
  return data?.principals ?? [];
}

export interface WorkflowProjectRolesDeps {
  fetchRoles: (tarsId: string) => Promise<WorkflowProjectRoles>;
  readDirectory: () => Promise<WorkflowAccessDirectory>;
  now?: () => number;
}

export interface WorkflowProjectRolesCache {
  /**
   * The projects shared with `tarsId` that they may use now: none while they lack Workflow or
   * pwc_tars cannot answer. Never throws.
   */
  read: (tarsId: string) => Promise<WorkflowProjectRoles>;
  /** Drops every answer, so a saved share takes effect at once. */
  forget: () => void;
}

interface CachedRoles {
  expiresAt: number;
  roles: Promise<WorkflowProjectRoles>;
}

export function createWorkflowProjectRolesCache(
  deps: WorkflowProjectRolesDeps,
): WorkflowProjectRolesCache {
  const now = deps.now ?? Date.now;
  const cache = new Map<string, CachedRoles>();

  /** The directory read is shared by everyone, so it is asked first and spares pwc_tars the role
   *  read of the many people without Workflow. */
  const load = async (tarsId: string): Promise<WorkflowProjectRoles> => {
    const directory = await deps.readDirectory();
    if (workflowStanding(tarsId, directory) !== 'granted') {
      return NO_ROLES;
    }
    return deps.fetchRoles(tarsId);
  };

  const sweep = (at: number) => {
    if (cache.size < SWEEP_THRESHOLD) {
      return;
    }
    for (const [tarsId, entry] of cache) {
      if (entry.expiresAt <= at) {
        cache.delete(tarsId);
      }
    }
  };

  const read = (tarsId: string): Promise<WorkflowProjectRoles> => {
    const at = now();
    const cached = cache.get(tarsId);
    if (cached && cached.expiresAt > at) {
      return cached.roles;
    }
    sweep(at);
    const roles: Promise<WorkflowProjectRoles> = load(tarsId).catch((error: unknown) => {
      logger.warn(
        `[workflowShares] Could not read the projects shared with ${tarsId}; none for now: ${(error as Error).message}`,
      );
      const entry = cache.get(tarsId);
      if (entry?.roles === roles) {
        entry.expiresAt = Math.min(entry.expiresAt, now() + FAILURE_TTL_MS);
      }
      return NO_ROLES;
    });
    cache.set(tarsId, { expiresAt: at + ROLES_TTL_MS, roles });
    return roles;
  };

  return { read, forget: () => cache.clear() };
}

const rolesCache = createWorkflowProjectRolesCache({
  fetchRoles: (tarsId) => fetchWorkflowProjectRoles(tarsId),
  readDirectory: readWorkflowAccessDirectory,
});

/** {@link WorkflowProjectRolesCache.read} on this instance's cache (30 seconds). */
export const readWorkflowProjectRoles = (tarsId: string): Promise<WorkflowProjectRoles> =>
  rolesCache.read(tarsId);

/** {@link WorkflowProjectRolesCache.forget} on this instance's cache. */
export const forgetWorkflowProjectRoles = (): void => rolesCache.forget();
