import { logger } from '@librechat/data-schemas';
import { Constants } from 'librechat-data-provider';
import type { TTarsWorkflowSharedWithMe } from 'librechat-data-provider';
import type { WorkflowProjectRoles } from '~/tars/workflow/roles';
import type { WorkflowPersonalProject } from './config';
import {
  workflowProjectId,
  workflowProjectOwner,
  workflowPersonalProject,
  filterVisibleWorkflowMcpConfigs,
} from './config';

/**
 * A personal Workflow project (`workflow_<project>`) belongs to its owner, and Langflow serves it
 * to anyone else only when LibreChat vouches for the call (`WORKFLOW_ACCESS_HEADER`, sent on
 * every personal project's entry by `./config`). This module is where LibreChat decides. Someone
 * else may reach the project in two ways:
 *
 * - The project is shared with them on the Workflow page (pwc_tars's project sharing, any role,
 *   while they have Workflow): the whole project, listed among their tools like their own.
 * - An agent the project's owner built on it is shared with them (directly or through a group):
 *   only the flows that agent binds, and the project stays out of their tool list. That is how a
 *   Workflow author hands a flow to chosen people without sharing the project.
 *
 * Shared projects (the system account's) and anything that is not a project server pass. The
 * agent-share answer is cached briefly per user, project and tool, the project shares per user
 * (`~/tars/workflow/roles`); failures deny.
 */

const CACHE_TTL_MS = 30_000;

/** An agent that binds a tool of the project server in question. */
export interface WorkflowShareAgent {
  id: string;
  /** The LibreChat user id of whoever created the agent. */
  author: string;
  tools: string[];
}

export interface WorkflowShareUser {
  /** The LibreChat user id. */
  id: string;
  role?: string | null;
  idOnTheSource?: string | null;
}

export interface WorkflowShareAccessDeps {
  /** The agents whose tools name `serverName`. */
  findAgentsBindingServer: (serverName: string) => Promise<WorkflowShareAgent[]>;
  /** The LibreChat user id linked to a pwc_tars user, if any. */
  findUserIdByTarsId: (tarsId: string) => Promise<string | null | undefined>;
  /** The subset of `agentIds` the user may view: shared with them, a group of theirs, or public. */
  findViewableAgentIds: (user: WorkflowShareUser, agentIds: string[]) => Promise<string[]>;
  /** The projects shared with the pwc_tars user that they may use now, by project id. */
  findSharedProjects: (tarsId: string) => Promise<WorkflowProjectRoles>;
  /** The name the Workflow pages show for a pwc_tars user. */
  findUserName: (tarsId: string) => Promise<string>;
}

let deps: WorkflowShareAccessDeps | undefined;
const cache = new Map<string, { expiresAt: number; allowed: Promise<boolean> }>();

/** Unset, every personal project is refused to anyone but its owner, which is the safe direction. */
export function configureWorkflowShareAccess(next: WorkflowShareAccessDeps | undefined): void {
  deps = next;
  cache.clear();
}

/** Whether `serverName` is someone's personal project rather than a shared one or not a project. */
export function isPersonalWorkflowServer(serverName: string): boolean {
  return workflowProjectOwner(serverName) != null;
}

/** Whether `serverName` is a personal project of someone other than `tarsId`. */
function isOthersWorkflowServer(serverName: string, tarsId?: string | null): boolean {
  const owner = workflowProjectOwner(serverName);
  return owner != null && owner !== tarsId;
}

/** The projects shared with `tarsId`; none when unconfigured, unlinked or unreadable. */
async function sharedProjectsOf(tarsId?: string | null): Promise<WorkflowProjectRoles | undefined> {
  const access = deps;
  if (!access || !tarsId) {
    return undefined;
  }
  try {
    return await access.findSharedProjects(tarsId);
  } catch (error) {
    logger.warn(`[langflow/access] Could not read the projects shared with ${tarsId}`, error);
    return undefined;
  }
}

/**
 * {@link filterVisibleWorkflowMcpConfigs} with the projects shared with the user kept, so they
 * can pick its flows as agent tools. Reads the shares only when `configs` holds someone else's
 * personal project.
 */
export async function filterUsableWorkflowMcpConfigs<T>(
  configs: Record<string, T>,
  tarsId?: string | null,
): Promise<Record<string, T>> {
  const hidesAny = Object.keys(configs).some((name) => isOthersWorkflowServer(name, tarsId));
  const shared = hidesAny ? await sharedProjectsOf(tarsId) : undefined;
  return filterVisibleWorkflowMcpConfigs(configs, tarsId, shared);
}

/** A listed server, marked when it is a project someone else shared with the user. */
export type WorkflowShareMarked<T> =
  | T
  | (T & { tarsWorkflowSharedWithMe: TTarsWorkflowSharedWithMe });

/** The owner's name for the mark; their id when the directory cannot say. */
async function ownerNameOf(owner: string, access: WorkflowShareAccessDeps): Promise<string> {
  try {
    return await access.findUserName(owner);
  } catch (error) {
    logger.warn(`[langflow/access] Could not read the name of ${owner}`, error);
    return owner;
  }
}

/**
 * `configs` (a user's server listing) with each project someone else shared with `tarsId` marked
 * `tarsWorkflowSharedWithMe`: its owner's name and the user's role, which the tool library shows,
 * since Langflow names every default project the same. Copies what it marks, never the shared
 * configs themselves; reads nothing when the listing holds no one else's project.
 */
export async function markWorkflowSharedWithMe<T extends object>(
  configs: Record<string, T>,
  tarsId?: string | null,
): Promise<Record<string, WorkflowShareMarked<T>>> {
  const access = deps;
  const others = Object.entries(configs).filter(([name]) => isOthersWorkflowServer(name, tarsId));
  const shared = others.length > 0 ? await sharedProjectsOf(tarsId) : undefined;
  if (!access || !shared?.size) {
    return configs;
  }
  const marks = await Promise.all(
    others.map(async ([name, config]) => {
      const projectId = workflowProjectId(name);
      const role = projectId ? shared.get(projectId) : undefined;
      const owner = workflowProjectOwner(name);
      if (!role || !owner) {
        return null;
      }
      const mark: TTarsWorkflowSharedWithMe = { ownerName: await ownerNameOf(owner, access), role };
      return [name, { ...config, tarsWorkflowSharedWithMe: mark }] as const;
    }),
  );
  const marked: Record<string, WorkflowShareMarked<T>> = { ...configs };
  for (const entry of marks) {
    if (entry) {
      marked[entry[0]] = entry[1];
    }
  }
  return marked;
}

/** Whether the project behind `serverName` is shared with `tarsId`, any role. */
async function isSharedWithUser(serverName: string, tarsId: string): Promise<boolean> {
  const projectId = workflowProjectId(serverName);
  if (!projectId) {
    return false;
  }
  return (await sharedProjectsOf(tarsId))?.has(projectId) === true;
}

/**
 * Whether `tools` bind `toolName` on `serverName`, or any of its flows without a `toolName`. The
 * whole-server key binds every flow; the server marker alone binds none.
 */
function bindsWorkflowTool(tools: string[], serverName: string, toolName?: string): boolean {
  const suffix = `${Constants.mcp_delimiter}${serverName}`;
  return tools.some((tool) => {
    if (!tool.endsWith(suffix)) {
      return false;
    }
    const name = tool.slice(0, -suffix.length);
    if (name === Constants.mcp_all) {
      return true;
    }
    return name !== Constants.mcp_server && (toolName == null || name === toolName);
  });
}

/**
 * The personal projects whose flows `tools` (an agent's tool keys) bind, each once: a flow or the
 * whole-server key binds its project, the server marker alone binds nothing. An agent share check
 * asks the share targets for these (`~/tars/mcp/share`).
 */
export function boundWorkflowProjects(tools: string[]): WorkflowPersonalProject[] {
  const projects = new Map<string, WorkflowPersonalProject>();
  for (const tool of tools) {
    const at = tool.lastIndexOf(Constants.mcp_delimiter);
    if (at <= 0 || tool.slice(0, at) === Constants.mcp_server) {
      continue;
    }
    const project = workflowPersonalProject(tool.slice(at + Constants.mcp_delimiter.length));
    if (project) {
      projects.set(project.serverName, project);
    }
  }
  return [...projects.values()];
}

async function sharedByOwner(
  serverName: string,
  owner: string,
  user: WorkflowShareUser,
  toolName: string | undefined,
  access: WorkflowShareAccessDeps,
): Promise<boolean> {
  const ownerUserId = await access.findUserIdByTarsId(owner);
  if (!ownerUserId) {
    return false;
  }
  const candidates = (await access.findAgentsBindingServer(serverName)).filter(
    (agent) => agent.author === ownerUserId && bindsWorkflowTool(agent.tools, serverName, toolName),
  );
  if (candidates.length === 0) {
    return false;
  }
  const viewable = await access.findViewableAgentIds(
    user,
    candidates.map((agent) => agent.id),
  );
  return viewable.length > 0;
}

/**
 * Whether `user` (pwc_tars id `tarsId`) may reach `serverName`, and with a `toolName`, that flow:
 * the owner, someone the project is shared with (every flow), or someone an agent of the owner's
 * reaches it through (the flows it binds). Without a linked account or a configured lookup, only
 * the owner gets in.
 */
export async function canUseWorkflowMcpServer(
  serverName: string,
  user: Partial<WorkflowShareUser> | undefined,
  tarsId: string | null,
  toolName?: string,
): Promise<boolean> {
  const owner = workflowProjectOwner(serverName);
  if (owner == null || owner === tarsId) {
    return true;
  }
  const access = deps;
  if (!access || !tarsId) {
    return false;
  }
  if (await isSharedWithUser(serverName, tarsId)) {
    return true;
  }
  if (!user?.id) {
    return false;
  }
  const principal: WorkflowShareUser = {
    id: user.id,
    role: user.role,
    idOnTheSource: user.idOnTheSource,
  };
  const key = `${user.id}\u0000${serverName}\u0000${toolName ?? ''}`;
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.allowed;
  }
  const allowed = sharedByOwner(serverName, owner, principal, toolName, access).catch((error) => {
    logger.warn(
      `[langflow/access] Could not check the agent shares for "${serverName}"; refusing`,
      error,
    );
    cache.delete(key);
    return false;
  });
  cache.set(key, { expiresAt: now + CACHE_TTL_MS, allowed });
  return allowed;
}
