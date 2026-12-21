import type { TTarsWorkflowShare, TTarsWorkflowShareGap } from 'librechat-data-provider';
import type { WorkflowAccessDirectory } from './access';
import type { WorkflowProjectRoles } from './roles';
import { fetchWorkflowProjectRoles, fetchWorkflowProjectShares } from './roles';
import { readWorkflowAccessDirectory } from './handlers';
import { workflowStanding } from './access';

/**
 * Sharing an agent never hands on someone else's Workflow project: a person reaches its flows
 * only as its owner, or as someone the Workflow page shares it with while they have Workflow
 * (`~/langflow/access`). So an agent share check asks each target for the projects the agent's
 * flows come from, as runtime would: a user owns the project, or has it shared (directly or
 * through an enabled group) and has Workflow; a group has it shared with the group itself.
 * Admins get no exception. Each answer is read fresh, never from the access cache, so a check
 * that cannot reach pwc_tars fails rather than refusing everyone.
 */

/** A personal project an agent binds, as the check names it. */
export interface WorkflowShareProject {
  /** Lower case. */
  projectId: string;
  name: string;
  /** The owner's pwc_tars id. */
  owner: string;
}

/** A share target as pwc_tars identifies it. */
export interface WorkflowShareTarget {
  principal_type: 'user' | 'group';
  principal_id: string;
}

/** A target that may not use some of the projects, and why. */
export interface WorkflowShareMissing extends WorkflowShareTarget {
  projects: TTarsWorkflowShareGap[];
}

export interface WorkflowShareGapDeps {
  /** pwc_tars: the projects shared with a user, directly or through an enabled group. */
  fetchRoles: (tarsId: string) => Promise<WorkflowProjectRoles>;
  /** pwc_tars: who a project is shared with, users and groups. */
  fetchShares: (projectId: string) => Promise<TTarsWorkflowShare[]>;
  readDirectory: () => Promise<WorkflowAccessDirectory>;
}

const gap = (
  project: WorkflowShareProject,
  reason: TTarsWorkflowShareGap['reason'],
): TTarsWorkflowShareGap => ({ project_id: project.projectId, name: project.name, reason });

/** The targets among `targets` that may not use every one of `projects`. Throws when pwc_tars
 *  cannot answer. */
export type WorkflowShareGapCheck = (
  projects: WorkflowShareProject[],
  targets: WorkflowShareTarget[],
) => Promise<WorkflowShareMissing[]>;

export function createWorkflowShareGaps(deps: WorkflowShareGapDeps): WorkflowShareGapCheck {
  const userGaps = async (
    tarsId: string,
    projects: WorkflowShareProject[],
    directory: WorkflowAccessDirectory,
  ): Promise<TTarsWorkflowShareGap[]> => {
    const others = projects.filter((project) => project.owner !== tarsId);
    if (others.length === 0) {
      return [];
    }
    const roles = await deps.fetchRoles(tarsId);
    const granted = workflowStanding(tarsId, directory) === 'granted';
    return others.flatMap((project) => {
      if (!roles.has(project.projectId)) {
        return [gap(project, 'not_shared')];
      }
      return granted ? [] : [gap(project, 'no_workflow')];
    });
  };

  const checkUsers = async (
    users: WorkflowShareTarget[],
    projects: WorkflowShareProject[],
  ): Promise<WorkflowShareMissing[]> => {
    const directory = await deps.readDirectory();
    return Promise.all(
      users.map(async (user) => ({
        ...user,
        projects: await userGaps(user.principal_id, projects, directory),
      })),
    );
  };

  const checkGroups = async (
    groups: WorkflowShareTarget[],
    projects: WorkflowShareProject[],
  ): Promise<WorkflowShareMissing[]> => {
    const shares = await Promise.all(
      projects.map((project) => deps.fetchShares(project.projectId)),
    );
    return groups.map((group) => ({
      ...group,
      projects: projects.flatMap((project, index) => {
        const shared = shares[index].some(
          (share) =>
            share.principal_type === 'group' &&
            share.principal_id === group.principal_id &&
            share.is_active,
        );
        return shared ? [] : [gap(project, 'not_shared')];
      }),
    }));
  };

  return async (projects, targets) => {
    if (projects.length === 0 || targets.length === 0) {
      return [];
    }
    const users = targets.filter((target) => target.principal_type === 'user');
    const groups = targets.filter((target) => target.principal_type === 'group');
    const [userMissing, groupMissing] = await Promise.all([
      users.length > 0 ? checkUsers(users, projects) : [],
      groups.length > 0 ? checkGroups(groups, projects) : [],
    ]);
    return [...userMissing, ...groupMissing].filter((target) => target.projects.length > 0);
  };
}

/** {@link createWorkflowShareGaps} on pwc_tars and the Workflow directory. */
export const findWorkflowShareGaps: WorkflowShareGapCheck = createWorkflowShareGaps({
  fetchRoles: (tarsId) => fetchWorkflowProjectRoles(tarsId),
  fetchShares: fetchWorkflowProjectShares,
  readDirectory: readWorkflowAccessDirectory,
});
