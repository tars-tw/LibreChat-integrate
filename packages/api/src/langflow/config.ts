import { logger } from '@librechat/data-schemas';
import {
  sanitizeMCPTitle,
  workflowMcpServerName,
  TARS_WORKFLOW_MCP_SERVER_NAME,
  TARS_WORKFLOW_OUTPUT_FILE_REF_HEADER,
} from 'librechat-data-provider';
import type { TTarsWorkflowShareRole } from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';

/** The header that tells Langflow LibreChat has checked who may reach a personal project. */
export const WORKFLOW_ACCESS_HEADER = 'x-tars-workflow-access';
export const WORKFLOW_AGENT_SHARE_ACCESS = 'agent-share';

/** One `mcpServers` entry as librechat.yaml declares it. */
type McpEntry = NonNullable<AppConfig['mcpConfig']>[string];

/** The deprecated aggregate server (every project's flows in one list) the YAML entry names. */
const AGGREGATE_PATH = '/api/v1/tars/mcp/streamable';
const projectPath = (projectId: string) =>
  `/api/v1/tars/mcp/project/${encodeURIComponent(projectId)}/streamable`;
/** The least time between two config reloads a sync asks for. */
const REFRESH_INTERVAL_MS = 60_000;

/** A Langflow project holding a published flow (`GET /api/v1/tars/projects`). */
export interface WorkflowProject {
  projectId: string;
  name: string;
  description: string;
  owner: 'system' | 'personal';
  /** The pwc_tars user a personal project belongs to; null for a shared one. */
  tarsId: string | null;
}

export interface WorkflowMcpConfigDeps {
  /** Every project to register; null while Langflow is not configured. Throws when unreachable. */
  fetchProjects: () => Promise<WorkflowProject[] | null>;
  /** Advertise out-of-band output-file link support when LibreChat can fetch from Langflow. */
  outputFileLinks?: boolean;
}

/** A registered project server's project (lower case) and name, and its owner: a pwc_tars user
 *  id, or null for a shared project. */
interface ProjectServer {
  projectId: string;
  name: string;
  owner: string | null;
}

/** Someone's personal project server, as an agent share check names it. */
export interface WorkflowPersonalProject {
  serverName: string;
  /** Lower case. */
  projectId: string;
  name: string;
  /** The owner's pwc_tars id. */
  owner: string;
}

/** Each registered project server, by server name. */
let projectServers = new Map<string, ProjectServer>();
/** Project servers left out because their key was already taken; known, so not a reason to reload. */
let skipped = new Set<string>();
/** Whether project servers replaced the aggregate on the last load, even if there were none. */
let perProject = false;
let injectionFailed = false;
let lastRefresh = 0;
/** The last project list Langflow returned, registered again while it cannot answer. */
let lastProjects: WorkflowProject[] | null = null;

/**
 * Whether the last {@link withWorkflowMcpConfig} run failed to reach Langflow, so the caller can
 * schedule a config reload rather than wait for a restart.
 */
export function workflowMcpInjectionFailed(): boolean {
  return injectionFailed;
}

const isAggregateTemplate = (entry: McpEntry | undefined): entry is McpEntry & { url: string } =>
  entry != null &&
  'url' in entry &&
  typeof entry.url === 'string' &&
  entry.url.replace(/\/+$/, '').endsWith(AGGREGATE_PATH);

/** Tells Langflow to return output files as download links, which LibreChat can then fetch. */
function withOutputFileRefHeader(
  template: McpEntry & { url: string },
  enabled: boolean | undefined,
): McpEntry & { url: string } {
  if (!enabled) {
    return template;
  }
  const headers = 'headers' in template ? template.headers : undefined;
  return {
    ...template,
    headers: { ...headers, [TARS_WORKFLOW_OUTPUT_FILE_REF_HEADER]: '1' },
  };
}

/**
 * A personal project's entry tells Langflow that LibreChat has checked who may reach it: the
 * owner, someone the project is shared with, or someone the owner shared an agent built on it
 * with (`./access`, run before every connection and call). Langflow serves someone else's
 * personal project only on that word.
 */
function projectHeaders(
  template: McpEntry & { url: string },
  project: WorkflowProject,
): { headers?: Record<string, string | undefined> } {
  if (project.owner !== 'personal') {
    return {};
  }
  const headers = 'headers' in template ? template.headers : undefined;
  return { headers: { ...headers, [WORKFLOW_ACCESS_HEADER]: WORKFLOW_AGENT_SHARE_ACCESS } };
}

function projectEntry(template: McpEntry & { url: string }, project: WorkflowProject): McpEntry {
  const name = workflowMcpServerName(project.projectId);
  return {
    ...template,
    ...projectHeaders(template, project),
    url: template.url.replace(/\/+$/, '').replace(AGGREGATE_PATH, projectPath(project.projectId)),
    title: sanitizeMCPTitle(project.name, name),
    /** Langflow names every user's default project like the shared account's ("Starter
     *  Project"), so the agent builder marks a shared one with an icon. */
    ...(project.owner === 'system' && { tarsWorkflowShared: true }),
    description: project.description || template.description,
    /** One boot probe per project buys nothing: the headers name the chatting user, so every
     *  connection is per-user anyway. */
    startup: false,
  };
}

/**
 * Splits the YAML `workflow` entry into one MCP server per Langflow project
 * (`workflow_<project>`, titled after the project), so an agent picks up a project's flows as a
 * unit. The entry is the template: every project server keeps its headers and timeout and points
 * at `/api/v1/tars/mcp/project/<id>/streamable` instead of the aggregate. Personal projects are
 * registered for everyone and hidden from all but their owner and the people they are shared with
 * by {@link filterVisibleWorkflowMcpConfigs}; Langflow serves them to anyone else only on
 * LibreChat's word (`./access`).
 *
 * Leaves the config untouched when the entry is not the Langflow aggregate or Langflow is not
 * configured. A Langflow that predates per-project servers (404) keeps the aggregate. An unreachable
 * one registers the projects it last listed, so a reload during a hiccup does not take the project
 * agents' tools away, or the aggregate when it has never answered; either way
 * {@link workflowMcpInjectionFailed} has the caller reload. The projects the visibility filter
 * reads are replaced only once the new list is in, so the config still being served stays filtered
 * while Langflow is asked.
 */
export async function withWorkflowMcpConfig(
  appConfig: AppConfig,
  deps: WorkflowMcpConfigDeps,
): Promise<AppConfig> {
  injectionFailed = false;
  const template = appConfig?.mcpConfig?.[TARS_WORKFLOW_MCP_SERVER_NAME];
  const preparedTemplate = isAggregateTemplate(template)
    ? withOutputFileRefHeader(template, deps.outputFileLinks)
    : undefined;
  const projects = preparedTemplate ? await listProjects(deps) : null;
  if (!preparedTemplate || projects == null) {
    if (preparedTemplate && preparedTemplate !== template && appConfig.mcpConfig) {
      appConfig.mcpConfig = {
        ...appConfig.mcpConfig,
        [TARS_WORKFLOW_MCP_SERVER_NAME]: preparedTemplate,
      };
    }
    publish(new Map(), new Set(), false);
    return appConfig;
  }

  const { [TARS_WORKFLOW_MCP_SERVER_NAME]: _aggregate, ...mcpConfig } = appConfig.mcpConfig ?? {};
  const nextServers = new Map<string, ProjectServer>();
  const nextSkipped = new Set<string>();
  for (const project of projects) {
    const name = workflowMcpServerName(project.projectId);
    if (mcpConfig[name] != null) {
      nextSkipped.add(name);
      logger.warn(
        `[langflow/config] "${name}" is already taken; project "${project.name}" (${project.projectId}) is not registered`,
      );
      continue;
    }
    mcpConfig[name] = projectEntry(preparedTemplate, project);
    nextServers.set(name, {
      projectId: project.projectId.toLowerCase(),
      name: project.name,
      owner: project.tarsId,
    });
  }
  appConfig.mcpConfig = mcpConfig;
  publish(nextServers, nextSkipped, true);
  return appConfig;
}

function publish(
  nextServers: Map<string, ProjectServer>,
  nextSkipped: Set<string>,
  split: boolean,
) {
  projectServers = nextServers;
  skipped = nextSkipped;
  perProject = split;
}

/** The projects to register, or null to keep the aggregate. */
async function listProjects(deps: WorkflowMcpConfigDeps): Promise<WorkflowProject[] | null> {
  try {
    const projects = await deps.fetchProjects();
    lastProjects = projects;
    return projects;
  } catch (error) {
    if ((error as { status?: number }).status === 404) {
      logger.warn(
        '[langflow/config] Langflow has no per-project Workflow servers yet; keeping the aggregate server',
      );
      return null;
    }
    injectionFailed = true;
    logger.warn(
      `[langflow/config] Could not list Langflow projects; ${lastProjects ? 'registering the last list' : 'keeping the aggregate server'}: ${(error as Error).message}`,
    );
    return lastProjects;
  }
}

/**
 * The pwc_tars user a registered project server belongs to: null for a shared project, undefined
 * when `serverName` is not a registered project server.
 */
export function workflowProjectOwner(serverName: string): string | null | undefined {
  return projectServers.get(serverName)?.owner;
}

/** The Langflow project (lower case) a registered project server serves, if `serverName` is one. */
export function workflowProjectId(serverName: string): string | undefined {
  return projectServers.get(serverName)?.projectId;
}

/** The personal project `serverName` serves, if it is a registered personal project server. */
export function workflowPersonalProject(serverName: string): WorkflowPersonalProject | undefined {
  const server = projectServers.get(serverName);
  if (!server?.owner) {
    return undefined;
  }
  return { serverName, projectId: server.projectId, name: server.name, owner: server.owner };
}

const isVisible = (owner: string | null | undefined, tarsId?: string | null) =>
  owner === undefined || owner === null || owner === tarsId;

/**
 * Drops every other user's personal project servers from a resolved MCP config map, but those of
 * the projects `sharedProjects` holds (shared with the user; `filterUsableWorkflowMcpConfigs` in
 * `./access` reads them). The config is shared by everyone, so a listing that skips this shows
 * each user's project names to all.
 */
export function filterVisibleWorkflowMcpConfigs<T>(
  configs: Record<string, T>,
  tarsId?: string | null,
  sharedProjects?: ReadonlyMap<string, TTarsWorkflowShareRole>,
): Record<string, T> {
  if (projectServers.size === 0) {
    return configs;
  }
  return Object.fromEntries(
    Object.entries(configs).filter(([name]) => {
      const server = projectServers.get(name);
      return (
        server == null ||
        isVisible(server.owner, tarsId) ||
        sharedProjects?.has(server.projectId) === true
      );
    }),
  );
}

/**
 * Whether the registered project servers no longer match what Langflow publishes to this user (a
 * project gained its first published flow, lost its last, or changed hands), at most once per
 * {@link REFRESH_INTERVAL_MS}: the caller reloads the config, which registers them anew. Never
 * true while the aggregate server is still registered in their place. Langflow's list for a user
 * holds the shared account's projects and their own, never one shared with them, so only those
 * are compared.
 */
export function claimWorkflowConfigRefresh(
  serverNames: Iterable<string>,
  tarsId?: string | null,
  now: number = Date.now(),
): boolean {
  if (!perProject || now - lastRefresh < REFRESH_INTERVAL_MS) {
    return false;
  }
  const expected = new Set(serverNames);
  const registered = new Set(
    [...projectServers].flatMap(([name, server]) =>
      isVisible(server.owner, tarsId) ? [name] : [],
    ),
  );
  const stale =
    [...expected].some((name) => !registered.has(name) && !skipped.has(name)) ||
    [...registered].some((name) => !expected.has(name));
  if (stale) {
    lastRefresh = now;
  }
  return stale;
}
