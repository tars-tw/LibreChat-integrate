import { z } from 'zod';
import type {
  TTarsTraceRow,
  TTarsJsonField,
  TTarsMatchedSop,
  TTarsMessageTrace,
  TTarsTracePayload,
  TTarsTokenReportRange,
  TTarsEmbeddingSplitBy,
  TTarsEmbeddingGroupBy,
} from './types/tars';
import { tarsScenarioDesignerConfigSchema } from './designer';
import { Tools } from './types/tools';

/** A share target is not assigned tools the agent uses; `blocked` lists who lacks what. */
export const TARS_MCP_SHARE_BLOCKED = 'TARS_MCP_SHARE_BLOCKED';
/** An audience that cannot be checked one by one (everyone, a role) on an agent with MCP tools. */
export const TARS_MCP_PUBLIC_SHARE_BLOCKED = 'TARS_MCP_PUBLIC_SHARE_BLOCKED';
/** pwc_tars could not answer, so the share stays refused. */
export const TARS_MCP_SHARE_CHECK_UNAVAILABLE = 'TARS_MCP_SHARE_CHECK_UNAVAILABLE';

/** `status` of a document group whose import was canceled, while pwc_tars removes what it brought in. */
export const TARS_FILE_SYSTEM_LINK_CANCELING = 2;

/** A wrong password on a local pwc_tars account, with the tries left before it locks. */
export const TARS_LOGIN_INVALID_PASSWORD = 'TARS_LOGIN_INVALID_PASSWORD';
/** pwc_tars locked the account after too many wrong passwords in a row. */
export const TARS_LOGIN_ACCOUNT_LOCKED = 'TARS_LOGIN_ACCOUNT_LOCKED';
/** AD accepted the password, but pwc_tars has no default role and the user is in no imported group, so no account can be created. */
export const TARS_LOGIN_NO_DEFAULT_PERMISSION = 'TARS_LOGIN_NO_DEFAULT_PERMISSION';

/** Why pwc_tars refused a sign-in, when the login page can say more than the generic message; sent as the failure body. */
export type TTarsLoginAttempt = {
  code:
    | typeof TARS_LOGIN_INVALID_PASSWORD
    | typeof TARS_LOGIN_ACCOUNT_LOCKED
    | typeof TARS_LOGIN_NO_DEFAULT_PERMISSION;
  remainingAttempts?: number;
  retryAfterSeconds?: number;
};

const TARS_LOGIN_ATTEMPT_CODES = new Set<string>([
  TARS_LOGIN_INVALID_PASSWORD,
  TARS_LOGIN_ACCOUNT_LOCKED,
  TARS_LOGIN_NO_DEFAULT_PERMISSION,
]);

const isTarsLoginAttemptCode = (code?: string): code is TTarsLoginAttempt['code'] =>
  code != null && TARS_LOGIN_ATTEMPT_CODES.has(code);

/** Reads the refusal reason off a failed login's body; `undefined` for every other refusal. */
export const toTarsLoginAttempt = (
  data?: { code?: string; remainingAttempts?: number; retryAfterSeconds?: number } | null,
): TTarsLoginAttempt | undefined => {
  const code = data?.code;
  if (!isTarsLoginAttemptCode(code)) {
    return undefined;
  }
  return {
    code,
    remainingAttempts: data?.remainingAttempts,
    retryAfterSeconds: data?.retryAfterSeconds,
  };
};

/**
 * Shared pwc_tars data-source facts. Both the form in the browser and the
 * proxy in `packages/api` validate against these, so the two can never drift.
 */

/**
 * The application-database kinds the admin page offers.
 *
 * pwc_tars' own dropdown also lists CSV, but no CSV row can be stored:
 * `create_dataset_sql` requires host/port/username/password and
 * `test_connection` has no CSV handler. Oracle has a Service Name / SID toggle
 * upstream, yet neither create nor update reads those columns and every
 * consumer builds `oracle+oracledb://…?service_name={database_name}`, so
 * Oracle is Service-Name-only here.
 */
export const TARS_DATABASE_TYPES = ['PostgreSQL', 'MySQL', 'MSSQL', 'Oracle', 'SQLite'] as const;

export type TTarsDatabaseType = (typeof TARS_DATABASE_TYPES)[number];

/** Ports pwc_tars' form pre-fills. SQLite is file-backed and stores port 1. */
export const TARS_DEFAULT_PORTS: Partial<Record<TTarsDatabaseType, number>> = {
  PostgreSQL: 5432,
  MySQL: 3306,
  MSSQL: 1433,
  Oracle: 1521,
};

export const isTarsDatabaseType = (value: unknown): value is TTarsDatabaseType =>
  TARS_DATABASE_TYPES.includes(value as TTarsDatabaseType);

/** A file-backed connection is defined by its uploaded file, not by a host. */
export const isTarsFileDatabase = (dbType: string | null | undefined): boolean =>
  dbType === 'SQLite';

/** Extensions pwc_tars accepts for a SQLite upload (`ALLOWED_SQLITE_EXTENSIONS`). */
export const TARS_SQLITE_EXTENSIONS = ['.sqlite', '.db', '.sqlite3', '.s3db', '.sl3'];

/**
 * The file-server protocols the document-group page offers
 * (`dataset_file_system.mount_type`). pwc_tars' `test_connection` implements
 * exactly these four and rejects anything else.
 */
export const TARS_FILE_PROTOCOLS = ['SMB', 'FTP', 'SFTP', 'NFS'] as const;

export type TTarsFileProtocol = (typeof TARS_FILE_PROTOCOLS)[number];

/**
 * Ports pwc_tars' own form pre-fills. SFTP is 2022 rather than 22 because the
 * deployment maps the container's SSH port; every value stays editable.
 */
export const TARS_PROTOCOL_DEFAULT_PORTS: Record<TTarsFileProtocol, number> = {
  SMB: 445,
  FTP: 21,
  SFTP: 2022,
  NFS: 2049,
};

/**
 * How long a document-group connection test, and the knowledge-base import's
 * file listing, wait on pwc_tars: sys_config `FILE_SERVER_TIMEOUT_SECONDS`.
 * nginx in front of LibreChat and pwc_tars gives up at 600 seconds.
 */
export const TARS_FILE_SERVER_TIMEOUT = {
  key: 'FILE_SERVER_TIMEOUT_SECONDS',
  defaultSeconds: 300,
  minSeconds: 30,
  maxSeconds: 600,
} as const;

export const isTarsFileProtocol = (value: unknown): value is TTarsFileProtocol =>
  TARS_FILE_PROTOCOLS.includes(value as TTarsFileProtocol);

/** NFS authenticates by host export, so it takes no account or password. */
export const tarsProtocolNeedsCredentials = (protocol: string | null | undefined): boolean =>
  protocol === 'SMB' || protocol === 'FTP' || protocol === 'SFTP';

/** Only SMB sends a NetBIOS server name (`host_name`) alongside the address. */
export const tarsProtocolUsesHostName = (protocol: string | null | undefined): boolean =>
  protocol === 'SMB';

/**
 * The `model_profile.type` values pwc_tars's mirror of LiteLLM's model list writes:
 * CLOUD (provider-hosted), VLLM (on-premises), GOOGLE_VERTEX, AZURE_OPENAI. The model
 * admin page gives each its own badge; older type names still show as written.
 */
export const TARS_MODEL_TYPES = ['CLOUD', 'VLLM', 'GOOGLE_VERTEX', 'AZURE_OPENAI'] as const;

/**
 * What a model is for, kept in pwc_tars `model_profile.config.capability` (absent means chat).
 * Only chat models reach the chat model picker; image generation models serve the image tools
 * through the LiteLLM gateway.
 */
export const TARS_MODEL_CAPABILITIES = ['chat', 'transcription', 'image_generation'] as const;

export type TTarsModelCapability = (typeof TARS_MODEL_CAPABILITIES)[number];

export const isTarsModelCapability = (value: unknown): value is TTarsModelCapability =>
  TARS_MODEL_CAPABILITIES.includes(value as TTarsModelCapability);

/** The capability a stored `model_profile.config` declares; chat when it names none or cannot be read. */
export const tarsModelCapabilityOf = (config: string | null | undefined): TTarsModelCapability => {
  try {
    const parsed: unknown = JSON.parse(config || '{}');
    const capability =
      parsed != null && typeof parsed === 'object' && 'capability' in parsed
        ? parsed.capability
        : undefined;
    return isTarsModelCapability(capability) ? capability : 'chat';
  } catch {
    return 'chat';
  }
};

/**
 * The native tools that run a whole pwc_tars agent loop per call
 * (`/api/langflow-service/*`). Their replies carry that run's trace, which the
 * chat shows under the tool call the way pwc_tars's own chat does.
 */
export const TARS_CAPABILITY_TOOLS: ReadonlySet<string> = new Set([
  Tools.sql_agent,
  Tools.rag_agent,
  Tools.tars_agent,
  Tools.chart_agent,
  Tools.data_query,
  Tools.table_task,
]);

export const isTarsCapabilityToolName = (toolName: string | undefined | null): boolean =>
  typeof toolName === 'string' && TARS_CAPABILITY_TOOLS.has(toolName);

/**
 * pwc_tars's built-in agent tools, called one at a time
 * (`POST /api/langflow-service/tools/<name>`) so the chat model here runs the
 * loop pwc_tars's own chat would, instead of handing the question to a nested
 * pwc_tars loop. LibreChat tool name → pwc_tars tool name.
 */
export const TARS_BUILTIN_TOOLS = {
  tars_knowledge_search: 'knowledge_search',
  tars_sql_schema: 'sql_schema',
  tars_sql_query: 'sql_query',
  tars_data_schema: 'data_schema',
  tars_data_query: 'data_query',
  tars_workbook_layout: 'workbook_layout',
  tars_create_chart: 'create_chart',
  tars_generate_file: 'generate_file',
  tars_table_task: 'run_table_task',
} as const;

export type TTarsBuiltinToolName = keyof typeof TARS_BUILTIN_TOOLS;

export type TTarsBuiltinTool = (typeof TARS_BUILTIN_TOOLS)[TTarsBuiltinToolName];

export const isTarsBuiltinToolName = (
  toolName: string | undefined | null,
): toolName is TTarsBuiltinToolName =>
  typeof toolName === 'string' &&
  Object.prototype.hasOwnProperty.call(TARS_BUILTIN_TOOLS, toolName);

/** The pwc_tars tool behind a LibreChat tool name; undefined for other tools. */
export const tarsBuiltinToolOf = (
  toolName: string | undefined | null,
): TTarsBuiltinTool | undefined =>
  isTarsBuiltinToolName(toolName) ? TARS_BUILTIN_TOOLS[toolName] : undefined;

/**
 * The switches that mount pwc_tars's built-in tools, named like their
 * `ephemeralAgent` flags. The chat sets them per turn; a saved agent persists
 * the tools themselves in `agent.tools`, so both read this one table. Each
 * switch is independent: file generation is its own switch, not a companion.
 */
export type TTarsToolSwitch = 'rag_agent' | 'sql_agent' | 'chart_agent' | 'file_agent';

export const TARS_SWITCH_TOOLS: Readonly<Record<TTarsToolSwitch, readonly TTarsBuiltinToolName[]>> =
  {
    rag_agent: ['tars_knowledge_search'],
    sql_agent: ['tars_sql_schema', 'tars_sql_query'],
    chart_agent: ['tars_create_chart'],
    file_agent: ['tars_generate_file'],
  };

export const TARS_TOOL_SWITCHES = Object.keys(TARS_SWITCH_TOOLS) as TTarsToolSwitch[];

/**
 * The knowledge bases a saved agent picked for each TARS switch (`agent.tars_knowledge_bases`).
 * A chat turn reaches a pick only where the acting user is on its chat list (`km_permission`);
 * a switch with nothing picked reaches no knowledge base. An agent binds no 專用腦.
 */
export type TTarsAgentKnowledgeBases = Partial<Record<TTarsToolSwitch, string[]>>;

/** Switches whose picks must carry a SQL database: the query, the chart and the file. */
export const TARS_DATABASE_SWITCHES: readonly TTarsToolSwitch[] = [
  'sql_agent',
  'chart_agent',
  'file_agent',
];

/** Switches that cannot be saved on an agent without at least one knowledge base picked. */
export const TARS_REQUIRED_KNOWLEDGE_SWITCHES: readonly TTarsToolSwitch[] = [
  'rag_agent',
  'sql_agent',
];

/** Switches that take a single pick: the query runs against exactly one database. */
export const TARS_SINGLE_KNOWLEDGE_SWITCHES: readonly TTarsToolSwitch[] = ['sql_agent'];

/** The switch that mounts a built-in tool; undefined for those no switch mounts (data, table task). */
export const tarsToolSwitchOf = (
  toolName: string | undefined | null,
): TTarsToolSwitch | undefined =>
  TARS_TOOL_SWITCHES.find((id) =>
    (TARS_SWITCH_TOOLS[id] as readonly string[]).includes(toolName ?? ''),
  );

/**
 * The knowledge bases an agent actually uses: the picks of every switch whose tools it
 * carries. A pick left behind on a switch that is off reaches nothing, so it asks nothing
 * of anyone the agent is shared with.
 */
export const tarsRequiredKnowledgeBaseIds = (
  tools: readonly string[] | undefined | null,
  picks: TTarsAgentKnowledgeBases | undefined | null,
): string[] => {
  const required = new Set<string>();
  for (const id of TARS_TOOL_SWITCHES) {
    const on = (TARS_SWITCH_TOOLS[id] as readonly string[]).some((tool) => tools?.includes(tool));
    for (const knowledgeBaseId of on ? (picks?.[id] ?? []) : []) {
      required.add(knowledgeBaseId);
    }
  }
  return [...required];
};

/** Whether the agent carries the knowledge search, the one tool whose sources can be downloaded. */
export const hasTarsKnowledgeSearch = (tools: readonly string[] | undefined | null): boolean =>
  TARS_SWITCH_TOOLS.rag_agent.some((name) => tools?.includes(name) === true);

/**
 * pwc_tars plugin tools that name the stored knowledge-base files they list or read
 * (`knowledge_files`), so their originals can be offered for download like a search's.
 */
export const TARS_SOURCE_FILE_PLUGIN_TOOLS = ['tars_plugin_read_knowledge_file'] as const;

/** Whether the agent carries a tool whose knowledge-base files can be downloaded. */
export const hasTarsSourceFileTool = (tools: readonly string[] | undefined | null): boolean =>
  hasTarsKnowledgeSearch(tools) ||
  TARS_SOURCE_FILE_PLUGIN_TOOLS.some((name) => tools?.includes(name) === true);

/**
 * Whether an agent offers the knowledge-base files its tools cite or read for download
 * (Agent Builder「參考資料下載」). The switch only counts while such a tool is still
 * equipped, so removing it closes the links as well.
 */
export const isTarsSourceDownloadEnabled = (
  agent: { tools?: readonly string[]; tars_source_download?: boolean } | undefined | null,
): boolean => agent?.tars_source_download === true && hasTarsSourceFileTool(agent.tools);

/**
 * Where LibreChat relays the files a knowledge search cites:
 * `/api/tars/kb-files/<scope>/<knowledge base>/<document>?sig=`. The scope is the saved
 * agent's id, or one of the two below for a chat without one.
 */
export const TARS_SOURCE_ROUTE = '/api/tars/kb-files';
/** A link minted in a 通用腦 chat, where the general knowledge base is open to every active user. */
export const TARS_SOURCE_SCOPE_GENERAL = '_general';
/** A link minted in any other chat without a saved agent. */
export const TARS_SOURCE_SCOPE_CHAT = '_chat';

/** Whether a link came from a saved agent rather than a chat without one. */
export const isTarsSourceAgentScope = (scope: string): boolean =>
  scope !== TARS_SOURCE_SCOPE_GENERAL && scope !== TARS_SOURCE_SCOPE_CHAT;

/** Whether a link points at the cited-file relay. */
export const isTarsSourceLink = (url: string | undefined | null): boolean =>
  typeof url === 'string' && url.startsWith(`${TARS_SOURCE_ROUTE}/`);

/** The scope a relay link was minted in, read without checking its signature. */
export function tarsSourceLinkScope(url: string | undefined | null): string | undefined {
  if (!isTarsSourceLink(url)) {
    return undefined;
  }
  return (url as string).slice(TARS_SOURCE_ROUTE.length + 1).split('/')[0] || undefined;
}

/**
 * pwc_tars plugin tools (`tars_tool_sdk`). An admin switches each plugin on per
 * brain inside `sys_domain.domain_functions` under `plugin:<name>`, next to the
 * built-in features; the chat only offers what that block enables. The helpers
 * below are shared by the browser (dropdown, brain editor) and `packages/api`
 * (tool naming, server-side allowlist) so the two never disagree on a key.
 */

/** LibreChat tool-name prefix; the pwc_tars plugin name follows it verbatim. */
export const TARS_PLUGIN_TOOL_PREFIX = 'tars_plugin_';

/** `domain_functions` key prefix pwc_tars uses (`SysConst.DOMAIN_FUNCTION_PLUGIN_PREFIX`). */
export const TARS_PLUGIN_FUNCTION_PREFIX = 'plugin:';

/** Marker pwc_tars' own editor writes so its chat can recognise plugin entries. */
export const TARS_PLUGIN_FUNCTION_KIND = 'plugin';

/** The two switches a brain carries for one plugin tool. */
export type TTarsPluginFunctionState = {
  enabled: boolean;
  default_value: boolean;
};

/** One `plugin:<name>` entry of `domain_functions`, as pwc_tars' editor stores it. */
export type TTarsPluginFunction = TTarsPluginFunctionState & {
  kind: typeof TARS_PLUGIN_FUNCTION_KIND;
  name: string;
  display_name: string;
  description: string;
};

/** The LibreChat tool name of a pwc_tars plugin. */
export const tarsPluginToolName = (pluginName: string): string =>
  `${TARS_PLUGIN_TOOL_PREFIX}${pluginName}`;

export const isTarsPluginToolName = (toolName: string | undefined | null): boolean =>
  typeof toolName === 'string' &&
  toolName.length > TARS_PLUGIN_TOOL_PREFIX.length &&
  toolName.startsWith(TARS_PLUGIN_TOOL_PREFIX);

/** The pwc_tars plugin name behind a LibreChat tool name; undefined for other tools. */
export const tarsPluginNameFromToolName = (toolName: string): string | undefined =>
  isTarsPluginToolName(toolName) ? toolName.slice(TARS_PLUGIN_TOOL_PREFIX.length) : undefined;

export const tarsPluginFunctionKey = (pluginName: string): string =>
  `${TARS_PLUGIN_FUNCTION_PREFIX}${pluginName}`;

/** Plugin names out of an untrusted `ephemeralAgent.tars_plugins`: strings only, trimmed, deduped. */
export const tarsPluginNamesOf = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const names = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') {
      continue;
    }
    const name = item.trim();
    if (name) {
      names.add(name);
    }
  }
  return Array.from(names);
};

type DomainFunctionsBlock = Record<string, unknown>;

const parseDomainFunctionsBlock = (raw: string | null | undefined): DomainFunctionsBlock => {
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as DomainFunctionsBlock)
      : {};
  } catch {
    return {};
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value != null && typeof value === 'object' && !Array.isArray(value);

/**
 * The plugin entries of a brain's `domain_functions`, keyed off the `plugin:`
 * prefix rather than the `kind` marker so an entry written back by a tool
 * that only knows the key (e.g. the embedded-site disable pass) still parses.
 */
export const parseTarsPluginFunctions = (
  domainFunctions: string | null | undefined,
): TTarsPluginFunction[] => {
  const block = parseDomainFunctionsBlock(domainFunctions);
  const entries: TTarsPluginFunction[] = [];
  for (const [key, value] of Object.entries(block)) {
    if (!key.startsWith(TARS_PLUGIN_FUNCTION_PREFIX) || !isRecord(value)) {
      continue;
    }
    const name =
      typeof value.name === 'string' && value.name
        ? value.name
        : key.slice(TARS_PLUGIN_FUNCTION_PREFIX.length);
    if (!name) {
      continue;
    }
    const enabled = value.enabled === true;
    entries.push({
      kind: TARS_PLUGIN_FUNCTION_KIND,
      name,
      enabled,
      default_value: enabled && value.default_value === true,
      display_name:
        typeof value.display_name === 'string' && value.display_name ? value.display_name : name,
      description: typeof value.description === 'string' ? value.description : '',
    });
  }
  return entries;
};

/** Plugin tools a brain offers in chat (switched on by the admin). */
export const enabledTarsPluginFunctions = (
  domainFunctions: string | null | undefined,
): TTarsPluginFunction[] =>
  parseTarsPluginFunctions(domainFunctions).filter((entry) => entry.enabled);

/** What a plugin entry needs from the scanned tool listing to be written. */
export type TTarsPluginFunctionSource = {
  name: string;
  display_name?: string;
  description?: string;
  /** Tools that failed pwc_tars' conformance check are never written. */
  ok?: boolean;
};

/**
 * Writes the plugin switches into a brain's `domain_functions`, replacing every
 * existing `plugin:*` entry (so a plugin removed from the folder drops out) and
 * leaving the built-in feature keys untouched. Mirrors pwc_tars'
 * `pluginFunctionEntries`: only conformant tools are written, and a plugin that
 * is not shown cannot be on by default.
 */
export const mergeTarsPluginFunctions = (
  domainFunctions: string | null | undefined,
  tools: TTarsPluginFunctionSource[],
  states: Record<string, Partial<TTarsPluginFunctionState> | undefined>,
): string => {
  const block = parseDomainFunctionsBlock(domainFunctions);
  const next: DomainFunctionsBlock = {};
  for (const [key, value] of Object.entries(block)) {
    if (!key.startsWith(TARS_PLUGIN_FUNCTION_PREFIX)) {
      next[key] = value;
    }
  }
  for (const tool of tools) {
    if (tool.ok === false || !tool.name) {
      continue;
    }
    const state = states[tool.name];
    const enabled = state?.enabled === true;
    const entry: TTarsPluginFunction = {
      kind: TARS_PLUGIN_FUNCTION_KIND,
      name: tool.name,
      enabled,
      default_value: enabled && state?.default_value === true,
      display_name: tool.display_name || tool.name,
      description: tool.description ?? '',
    };
    next[tarsPluginFunctionKey(tool.name)] = entry;
  }
  return JSON.stringify(next);
};

/**
 * pwc_tars reserves `sys_domain` id 100 for the general brain (通用腦) in its seed data
 * (`sql/2_insert_values/sys_domain.sql`: 150+ is agent-specific, 201+ is custom), so the
 * id is the reliable identifier — admins rename the domain freely.
 */
export const TARS_GENERAL_DOMAIN_ID = 100;

/**
 * pwc_tars `SysConst.GENERAL_KNOWLEDGE_BASE_ID` (通用知識庫): the one knowledge base
 * 通用腦 reaches, so a chat run without an agent that had 知識庫檢索 on searched it.
 */
export const TARS_GENERAL_KNOWLEDGE_BASE_ID = 'kmgeneral';

/**
 * Name of the custom endpoint serving pwc_tars local (vLLM) models — the one whose
 * `baseURL` is `tars://local` in librechat.yaml. The client never sees the base URL,
 * so it identifies the endpoint by this name; keep the two in step.
 */
export const TARS_LOCAL_ENDPOINT_NAME = 'vLLM';

/** Whether an endpoint name is the pwc_tars local (vLLM) endpoint. */
export const isTarsLocalEndpointName = (endpoint: string | null | undefined): boolean =>
  endpoint === TARS_LOCAL_ENDPOINT_NAME;

/**
 * The librechat.yaml `mcpServers` key the Langflow flows are published under. It is
 * product-facing: the agent builder's tool library and every chat tool-call card show it, and
 * it suffixes each flow's tool name (`<flow>_mcp_workflow`), so it carries the Workflow name
 * rather than the Langflow brand.
 */
export const TARS_WORKFLOW_MCP_SERVER_NAME = 'workflow';

const WORKFLOW_PROJECT_SERVER = new RegExp(`^${TARS_WORKFLOW_MCP_SERVER_NAME}_[0-9a-f]{8}$`);

/**
 * The `mcpServers` key of one Langflow project (`workflow_<first 8 hex of its id>`): each project
 * is its own MCP server, so an agent picks up a project's flows as a unit. Keyed by id rather than
 * name so a renamed project keeps its tools, and short so `<tool>_mcp_<server>` stays inside the
 * 64-character function-name limit (Langflow caps a tool name at 30).
 */
export const workflowMcpServerName = (projectId: string): string =>
  `${TARS_WORKFLOW_MCP_SERVER_NAME}_${projectId
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '')
    .slice(0, 8)}`;

/** Whether an `mcpServers` key publishes Langflow flows: a project's, or the deprecated aggregate. */
export const isWorkflowMcpServerName = (name: string | null | undefined): boolean =>
  name === TARS_WORKFLOW_MCP_SERVER_NAME || (name != null && WORKFLOW_PROJECT_SERVER.test(name));

/**
 * The reserved Workflow tool argument that carries the turn's attachments as signed references
 * (`[{id, filename, path}]`, `path` relative to LibreChat's origin). LibreChat adds it after the
 * model has produced its arguments, so the model never sees it; Langflow (`api/v1/tars/tools.py`)
 * removes it before the flow runs and hands the files to Chat Input only for a flow that opted in
 * by putting Chat Input's Files field on the node.
 */
export const TARS_WORKFLOW_FILES_ARGUMENT = '__librechat_files';

/**
 * The reserved argument that carries the attachments a call's file fields name to the pwc_tars MCP
 * gateway. LibreChat adds it after the model has produced its arguments; the gateway takes it off
 * before the call goes to pwc_tars, so neither the model nor the API ever sees it.
 */
export const TARS_MCP_FILES_ARGUMENT = '__tars_files';

/**
 * How a string field of an external MCP tool takes a file: its content as base64, or as a
 * `data:<type>;base64,<content>` URI. `none` keeps a field that looks like one an ordinary string.
 */
export const TARS_MCP_FILE_FIELD_MODES = ['base64', 'data_uri', 'none'] as const;

export type TTarsMcpFileFieldMode = (typeof TARS_MCP_FILE_FIELD_MODES)[number];

/**
 * One server's file fields as an admin set them: tool name -> field path -> mode. A path joins
 * nested names with dots and skips lists (`attachments.content`). A field left out is recognized
 * from the tool's own definition.
 */
export const tarsMcpFileFieldsSchema = z.record(
  z.string(),
  z.record(z.string(), z.enum(TARS_MCP_FILE_FIELD_MODES)),
);

export type TTarsMcpFileFields = z.infer<typeof tarsMcpFileFieldsSchema>;

/** Langflow flows are mirrored into agents under this id prefix (`packages/api/src/langflow/sync.ts`). */
export const TARS_LANGFLOW_AGENT_ID_PREFIX = 'agent_langflow_';

/** Whether an agent id names a Workflow agent mirrored from a Langflow flow. */
export const isTarsLangflowAgentId = (agentId: string | null | undefined): boolean =>
  agentId?.startsWith(TARS_LANGFLOW_AGENT_ID_PREFIX) === true;

/**
 * How the acting user reaches a listed agent: they wrote it, someone shared it with them
 * (user, group, role or public grant), or only the admin `manage:agents` capability shows it.
 */
export const TARS_AGENT_OWNERSHIP = { mine: 'mine', shared: 'shared', other: 'other' } as const;

export type TTarsAgentOwnership = (typeof TARS_AGENT_OWNERSHIP)[keyof typeof TARS_AGENT_OWNERSHIP];

/**
 * pwc_tars `SysConst` message statuses: how a message ended. LibreChat writes them
 * when it mirrors a turn and the audit report reads them back. `deleted` is pwc_tars's
 * soft delete, which replaces how the message ended.
 */
export const TARS_MESSAGE_STATUS = { deleted: 0, success: 1, failed: 2, interrupted: 3 } as const;

/**
 * `message_execution_trace.event_type` values (pwc_tars `agent_core/events.py`).
 * LibreChat builds these rows for the chats it mirrors and the audit timeline
 * reads them, so both sides name them from here.
 */
export const TARS_TRACE_EVENT = {
  request: 'request',
  requestRaw: 'request_raw',
  provenance: 'provenance',
  memoryContext: 'memory_context',
  toolMemory: 'tool_memory',
  longTermMemory: 'long_term_memory',
  toolContextReplay: 'tool_context_replay',
  turn: 'turn',
  thinking: 'thinking',
  text: 'text',
  toolCall: 'tool_call',
  toolResult: 'tool_result',
  usage: 'usage',
  messageStop: 'message_stop',
  status: 'status',
  error: 'error',
  langflowRoute: 'langflow_route',
  ragRetrieval: 'rag_retrieval',
  plan: 'plan',
  clarification: 'clarification',
  suggestedQuestions: 'suggested_questions',
  regenerateNotApplied: 'regenerate_not_applied',
} as const;

/** The `source` LibreChat puts on a trace it mirrors, which tells it from pwc_tars's own. */
export const TARS_MIRROR_SOURCE = 'librechat';

/**
 * Tools LibreChat's runtime mounts behind a switch, by what the audit panel files them
 * under. The names belong to the agents SDK and `packages/api`, which the client cannot
 * import, so `tars/runtime.spec.ts` there fails when one is added or renamed.
 */
export const TARS_AUDIT_RUNTIME_TOOLS: Readonly<
  Record<'code' | 'skill' | 'fileAuthoring' | 'support', readonly string[]>
> = {
  code: [
    'execute_code',
    'bash_tool',
    'run_tools_with_code',
    'run_tools_with_bash',
    'search_workspace',
    'list_workspace_files',
  ],
  skill: ['skill'],
  /** Mounted by both 執行程式碼 and 技能. */
  fileAuthoring: ['create_file', 'edit_file'],
  /** Mounted for other tools' sake; naming them would say nothing about the turn. */
  support: ['read_file', 'tool_search', 'ask_user_question', 'check_background_task'],
};

/**
 * How a trace field is read: `text` takes a string (a number is stringified,
 * as ids may be numeric), `scalar` a string or number, `texts` a list of
 * those, `object` any plain object as-is, `json` any value, `list` / `item`
 * plain objects read by their own fields. A value of the wrong kind is dropped.
 */
type TraceFieldKind =
  | 'text'
  | 'number'
  | 'boolean'
  | 'scalar'
  | 'texts'
  | 'object'
  | 'json'
  | { list: TraceSchema }
  | { item: TraceSchema };

type TraceSchema = { readonly [key: string]: TraceFieldKind };

type PlainObject = { [key: string]: TTarsJsonField };

const isPlainObject = (value: unknown): value is PlainObject =>
  value != null && typeof value === 'object' && !Array.isArray(value);

const traceText = (value: unknown): string | undefined => {
  if (typeof value === 'string') {
    return value;
  }
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : undefined;
};

const traceNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

function readTraceField(kind: TraceFieldKind, value: unknown): TTarsJsonField | undefined {
  if (value === undefined) {
    return undefined;
  }
  switch (kind) {
    case 'text':
      return traceText(value);
    case 'number':
      return traceNumber(value);
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined;
    case 'scalar':
      return typeof value === 'string' ? value : traceNumber(value);
    case 'texts':
      return Array.isArray(value)
        ? value.map(traceText).filter((item): item is string => item !== undefined)
        : undefined;
    case 'object':
      return isPlainObject(value) ? (value as TTarsJsonField) : undefined;
    case 'json':
      return value as TTarsJsonField;
    default:
      if ('list' in kind) {
        return Array.isArray(value)
          ? value.filter(isPlainObject).map((item) => readTraceFields(item, kind.list))
          : undefined;
      }
      return isPlainObject(value) ? readTraceFields(value, kind.item) : undefined;
  }
}

/** A copy of `source` whose schema fields have the kind the schema names; other keys pass through. */
function readTraceFields(
  source: PlainObject,
  schema: TraceSchema,
): { [key: string]: TTarsJsonField } {
  const result: { [key: string]: TTarsJsonField } = {};
  for (const [key, value] of Object.entries(source)) {
    const kind = schema[key];
    const read =
      kind && Object.prototype.hasOwnProperty.call(schema, key)
        ? readTraceField(kind, value)
        : value;
    if (read !== undefined && read !== null) {
      result[key] = read;
    }
  }
  return result;
}

/** The settings, beside the endpoint, that a replayed conversation keeps. */
export const TARS_REPLAY_SETTINGS = [
  'model',
  'agent_id',
  'reasoning_effort',
  'effort',
  'thinkingLevel',
] as const;

const TRACE_REQUEST_BODY_SCHEMA: TraceSchema = {
  reasoning_effort: 'text',
  upload_filename: 'text',
  upload_files: { list: { file_id: 'text', filename: 'text' } },
  is_database_bound: 'boolean',
  is_enable_web_search: 'boolean',
  is_file_generate_active: 'boolean',
  file_generate_type: 'text',
  file_generate_extra_prompt: 'text',
  file_generate_footer_text: 'text',
  file_generate_style_spec: 'json',
  is_enable_suggested_questions: 'boolean',
  is_mcp_enabled: 'boolean',
  is_enable_langflow: 'boolean',
  is_regenerate: 'boolean',
  replay_of: 'text',
  ephemeral_agent: 'object',
};

/** Every `TTarsTracePayload` field the audit panel reads, by the kind its type declares. */
const TRACE_PAYLOAD_SCHEMA: TraceSchema = {
  ...Object.fromEntries(
    [
      'type',
      'title',
      'source',
      'timing',
      'text',
      'output',
      'summary',
      'error_message',
      'query',
      'domain_name',
      'endpoint',
      'agent_id',
      'agent_name',
      'agent_fingerprint',
      'system_version',
      'sql_schema_injected',
      'provider',
      'model_name',
      'model_endpoint',
      'milvus_url',
      'rerank_backend',
      'rerank_model_name',
      'question',
      'finish_reason',
      'requested_at',
      'error_code',
      'message',
      'kind',
      'mode',
      'skipped_reason',
      'embedding_profile',
    ].map((key) => [key, 'text']),
  ),
  ...Object.fromEntries(
    [
      'model_output_limit',
      'output_len_chars',
      'status',
      'input_tokens',
      'output_tokens',
      'reasoning_tokens',
      'payload_original_chars',
      'temperature',
      'image_input_count',
      'retrieval_ms',
      'entry_count',
      'total_documents',
      'count',
      'wait_ms',
      'invoke_ms',
      'total_ms',
      'join_ms',
      'turn',
      'turn_index',
      'total_tools',
      'bound_tools',
      'deferred_tools',
      'baseline_schema_tokens',
      'bound_schema_tokens',
      'injected_context_tokens_est',
      'saved_schema_tokens_est',
      'tool_search_calls',
    ].map((key) => [key, 'number']),
  ),
  ...Object.fromEntries(
    [
      'truncated',
      'aborted',
      'estimated',
      'payload_truncated',
      'native_tool_calling',
      'context_available',
      'shadow_mode',
      'load_all_triggered',
    ].map((key) => [key, 'boolean']),
  ),
  ...Object.fromEntries(
    [
      'sources',
      'database_names',
      'knowledge_base_names',
      'langflow_names',
      'available_tools',
      'data_files',
      'degradation_notes',
      'knowledge_base_ids',
      'matched_sop_ids',
      'discovered_tools',
      'track_a_tools',
      'track_b_tools',
      'intersection_tools',
      'sop_only_tools',
      'search_only_tools',
      'core_tools',
      'recommended_tools',
    ].map((key) => [key, 'texts']),
  ),
  input: 'json',
  milvus_port: 'scalar',
  model_kwargs: 'object',
  channel_weights: 'object',
  payload: { item: TRACE_REQUEST_BODY_SCHEMA },
  retrieval_params: {
    item: { rerank_floor_ratio: 'number', score_threshold: 'number', default_limit: 'number' },
  },
  floor_filter: { item: { threshold: 'scalar' } },
  mcp_servers: { list: { name: 'text', title: 'text' } },
  applied_skills: { list: { name: 'text', trigger: 'text' } },
  matched_sops: {
    list: {
      id: 'text',
      name: 'text',
      description: 'text',
      triggers: 'texts',
      tools: 'texts',
      workflow_steps: 'texts',
    },
  },
  embedding_profiles: {
    list: {
      kb_id: 'text',
      kb_name: 'text',
      embedding_model_name: 'text',
      embedding_dims: 'number',
    },
  },
  records: {
    list: { memory_type: 'text', score: 'scalar', content: 'text', created_at: 'text' },
  },
  documents: {
    list: {
      id: 'text',
      file_id: 'text',
      filename: 'text',
      injected_as: 'text',
      milvus_pk: 'scalar',
    },
  },
  websites: { list: { name: 'text' } },
  rerank_by_kb: { list: { candidates_in: 'number', backend: 'text' } },
  channel_hits: { list: { milvus_pk: 'scalar' } },
  options: { list: { label: 'text' } },
  items: { list: { status: 'text', content: 'text' } },
};

const nullableText = (value: unknown): string | null => traceText(value) ?? null;

/** One trace row, or null when it is not an object; a missing id or order falls back to its position. */
function normalizeTraceRow(raw: unknown, index: number): TTarsTraceRow | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const row: TTarsTraceRow = {
    id: traceText(raw.id) ?? `row-${index}`,
    seq: traceNumber(raw.seq) ?? index,
    message_id: traceText(raw.message_id) ?? '',
    event_type: traceText(raw.event_type) ?? '',
    turn: traceNumber(raw.turn) ?? null,
    tool_name: nullableText(raw.tool_name),
    tool_use_id: nullableText(raw.tool_use_id),
    parent_id: nullableText(raw.parent_id),
    attempt: traceNumber(raw.attempt) ?? 1,
    retry_of: nullableText(raw.retry_of),
    started_at: nullableText(raw.started_at),
    ended_at: nullableText(raw.ended_at),
    duration_ms: traceNumber(raw.duration_ms) ?? null,
    ok: typeof raw.ok === 'boolean' ? raw.ok : null,
    payload: isPlainObject(raw.payload)
      ? (readTraceFields(raw.payload, TRACE_PAYLOAD_SCHEMA) as TTarsTracePayload)
      : null,
  };
  for (const key of ['created_at', 'user_id', 'conversation_id', 'domain_id'] as const) {
    if (raw[key] !== undefined) {
      row[key] = nullableText(raw[key]);
    }
  }
  return row;
}

/**
 * A message trace as pwc_tars serves it (`get_message_execution_trace` → `data`),
 * with every field the audit panel reads held to the kind its type declares:
 * rows that are not objects are dropped, and a field of the wrong kind is
 * dropped or defaulted, so a reader can trust the types instead of re-checking
 * each value. Null when there is no message at all.
 */
export function normalizeTarsMessageTrace(raw: unknown): TTarsMessageTrace | null {
  if (!isPlainObject(raw) || !isPlainObject(raw.message)) {
    return null;
  }
  const message = raw.message;
  const user = raw.user;
  return {
    message: {
      id: traceText(message.id) ?? '',
      conversation_id: nullableText(message.conversation_id),
      model_name: nullableText(message.model_name),
      created_at: nullableText(message.created_at),
      ip_addr: nullableText(message.ip_addr),
      query: nullableText(message.query),
      response: nullableText(message.response),
      status: traceNumber(message.status) ?? null,
      error_message: nullableText(message.error_message),
      response_latency: traceNumber(message.response_latency) ?? null,
    },
    user: isPlainObject(user)
      ? {
          id: traceText(user.id) ?? '',
          username: nullableText(user.username),
          email: nullableText(user.email),
          user_groups: Array.isArray(user.user_groups)
            ? user.user_groups.filter(isPlainObject).map((group) => ({
                id: traceText(group.id) ?? '',
                name: traceText(group.name) ?? '',
              }))
            : [],
        }
      : null,
    trace: Array.isArray(raw.trace)
      ? raw.trace.map(normalizeTraceRow).filter((row): row is TTarsTraceRow => row !== null)
      : [],
    unapplied_regenerate_count: traceNumber(raw.unapplied_regenerate_count) ?? 0,
    conversation_history: Array.isArray(raw.conversation_history)
      ? raw.conversation_history
          .filter(isPlainObject)
          .map((entry) => ({ role: traceText(entry.role) ?? '', content: entry.content ?? null }))
      : [],
  };
}

/**
 * Embedding usage report facts (pwc_tars `embedding_usage_log`). The report page
 * and the admin proxy in `packages/api` validate against these.
 */

/** What a report can be broken down by, in the order the report page offers them. */
export const TARS_EMBEDDING_DIMENSIONS: readonly TTarsEmbeddingSplitBy[] = [
  'purpose',
  'domain',
  'knowledge_base',
  'model',
];

/** Every `group_by` pwc_tars accepts; only `day` can be split by a dimension. */
export const TARS_EMBEDDING_GROUP_BY: readonly TTarsEmbeddingGroupBy[] = [
  'day',
  ...TARS_EMBEDDING_DIMENSIONS,
];

/** The longest range pwc_tars summarizes (`MAX_RANGE_DAYS` in `embedding_usage_report.py`). */
export const TARS_EMBEDDING_MAX_RANGE_DAYS = 366;

const DAY_MS = 86_400_000;

export function isTarsEmbeddingGroupBy(value: unknown): value is TTarsEmbeddingGroupBy {
  return (
    typeof value === 'string' && (TARS_EMBEDDING_GROUP_BY as readonly string[]).includes(value)
  );
}

export function isTarsEmbeddingSplitBy(value: unknown): value is TTarsEmbeddingSplitBy {
  return (
    typeof value === 'string' && (TARS_EMBEDDING_DIMENSIONS as readonly string[]).includes(value)
  );
}

/** Whether a range covers more days than pwc_tars summarizes, counting both ends. */
export function isTarsEmbeddingRangeTooLong({ start_date, end_date }: TTarsTokenReportRange) {
  return (
    (Date.parse(end_date) - Date.parse(start_date)) / DAY_MS + 1 > TARS_EMBEDDING_MAX_RANGE_DAYS
  );
}

/** pwc_tars integration levers, `tars` in librechat.yaml. */
/** LiteLLM's `GENERIC_CLIENT_ID` unless `tars.litellm.signIn.clientId` names another. */
export const TARS_LITELLM_SIGN_IN_CLIENT_ID = 'tars-llm';

export const tarsConfigSchema = z.object({
  /** Newest charts and files TARS tools generated earlier in a conversation that every turn
   *  re-lists for the model, outside the summarizable history. `0` lists none. */
  generatedLinksLimit: z.number().int().min(0).max(200).default(20),
  /** How long My Tools, the chat menu and the admin list wait for an OIDC MCP server's tools. */
  directToolCatalogTimeoutMs: z.number().int().min(1000).max(120000).default(10000),
  /** The conversation's attachments sent along with each Workflow (Langflow) tool call. A flow
   *  receives them only once it opts in, so enabling this changes nothing for other flows. */
  workflowFiles: z
    .object({
      enabled: z.boolean().default(true),
      /** Attachments per call, the message being answered first, then earlier ones up the thread. */
      maxFiles: z.number().int().min(1).max(50).default(10),
      /** Excel workbooks (xlsx / xls) too, sent as the original file for a flow's Excel 資料分析
       *  tools to query. `false` keeps them out. */
      spreadsheets: z.boolean().default(true),
      /** Largest workbook served to a flow; a larger one is refused (413) and the flow runs without it. */
      spreadsheetMaxBytes: z
        .number()
        .int()
        .min(1)
        .max(100 * 1024 * 1024)
        .default(15 * 1024 * 1024),
    })
    .prefault({}),
  /** Files an MCP tool returns (a binary resource `blob`, `audio`, a Workflow `resource_link`, or
   *  a text file of a type in `textTypes`): saved as attachments of the reply, and documents also
   *  read into the tool result so the model can use them in the same turn. */
  mcpFiles: z
    .object({
      enabled: z.boolean().default(true),
      /** Largest single file saved; a larger one is described to the model and dropped. Workflow
       *  (Langflow) tools deliver files out-of-band over HTTP, so they are bounded here rather than
       *  by SSE line limits. Inline MCP servers are still capped by their transport first, base64
       *  included: 16MB over HTTP (`MCP_STREAMABLE_HTTP_MAX_RESPONSE_BYTES`, 5MB SSE line) and
       *  10MB over stdio; pwc_tars caps its relay at `MCP_FILE_CONTENT_MAX_BYTES` (default 10MB). */
      maxBytes: z
        .number()
        .int()
        .min(1)
        .max(512 * 1024 * 1024)
        .default(50 * 1024 * 1024),
      /** Largest combined byte total across all files returned by one tool call. */
      maxTotalBytes: z
        .number()
        .int()
        .min(1)
        .max(1024 * 1024 * 1024)
        .default(100 * 1024 * 1024),
      /** Per-file HTTP timeout when downloading out-of-band Workflow output files from Langflow. */
      downloadTimeoutMs: z.number().int().min(1000).max(300_000).default(60_000),
      /** Characters of a document's text added to the tool result; `0` saves the file only. */
      maxTextChars: z.number().int().min(0).max(1_000_000).default(30_000),
      /** Text content saved as a file too, by MIME type; other text (plain, Markdown, code) stays
       *  text only, so a tool that reads files does not leave an attachment per read. A resource
       *  whose `_meta` sets `tars/attachment` is saved whatever its type. pwc_tars relays HTTP text
       *  as a file only for its `MCP_TEXT_FILE_TYPES` (CSV, TSV) or an attachment response. */
      textTypes: z
        .array(z.string().trim().toLowerCase().min(1))
        .default(['text/csv', 'application/csv', 'text/tab-separated-values']),
      /** Download links in an MCP tool's output (a `resource_link`, or an http(s) URL anywhere in
       *  its text or JSON), fetched by LibreChat and saved as attachments of the reply like the
       *  files above, so the user never follows a link the browser cannot open. Every host by
       *  default; each hop, redirects included, must resolve to a public address or one
       *  `allowedAddresses` exempts. Fetched without credentials, and only a response that is a
       *  file (not a web page, a JSON reply or an inline image) is kept. `maxBytes`,
       *  `maxTotalBytes` and `downloadTimeoutMs` apply. */
      links: z
        .object({
          enabled: z.boolean().default(true),
          /** Limits the hosts whose links are fetched, in `mcpSettings.allowedDomains` syntax
           *  (`reports.example.com`, `*.example.com`, `https://host:8443`); empty fetches from
           *  every host. */
          allowedDomains: z.array(z.string().trim().min(1)).default([]),
          /** `host:port` pairs on private addresses a link may reach (an intranet report server),
           *  as in `mcpSettings.allowedAddresses`; anything else private is refused at connect
           *  time. */
          allowedAddresses: z.array(z.string().trim().min(1)).default([]),
          /** Links fetched from one tool result; the rest are left as text. */
          maxLinks: z.number().int().min(1).max(20).default(5),
        })
        .prefault({}),
    })
    .prefault({}),
  /** Attachments sent to an MCP tool whose definition takes a file. The model only names one of the
   *  conversation's own attachments; pwc_tars (for the servers it runs) or LibreChat (for the ones
   *  it connects to) reads it and sends it on. Off, a call that needs a file is refused with a
   *  message instead of going out without it. */
  mcpFileInputs: z
    .object({
      enabled: z.boolean().default(true),
      /** Largest attachment a tool may receive; a larger one stops the call. pwc_tars holds it to
       *  its own `LIBRECHAT_DATA_FILE_MAX_BYTES` (default 100MB) as well. */
      maxBytes: z
        .number()
        .int()
        .min(1)
        .max(100 * 1024 * 1024)
        .default(100 * 1024 * 1024),
      /** Combined size of the attachments one call may send, never held below `maxBytes`. The
       *  files of a server LibreChat connects to itself travel as base64 in one JSON body, and
       *  Node cannot build a string of more than 512M characters. */
      maxTotalBytes: z
        .number()
        .int()
        .min(1)
        .max(300 * 1024 * 1024)
        .default(100 * 1024 * 1024),
      /** Attachments one call may send. */
      maxFiles: z.number().int().min(1).max(50).default(10),
    })
    .prefault({}),
  /** Files the user could not upload, told to the model with their next message, so it can say why
   *  a file is missing. Off, only the notice on the page does. */
  failedUploads: z
    .object({
      enabled: z.boolean().default(true),
      /** Files named to the model, the newest first to stay. */
      maxFiles: z.number().int().min(1).max(50).default(10),
    })
    .prefault({}),
  /** 情境設計師: chat tools that design, build and verify a saved agent for a scenario. */
  scenarioDesigner: tarsScenarioDesignerConfigSchema,
  /** 「重現這則訊息」 in the message audit. Off, the button is hidden and its routes answer 404. */
  messageReplay: z.object({ enabled: z.boolean().default(true) }).prefault({}),
  /** The copies of an audited message's attachments that replaying it makes for the auditor. */
  replayFiles: z
    .object({
      /** Days until a copy is removed, even while the replayed conversation still names it. */
      retentionDays: z.number().int().min(1).max(365).default(7),
      /** Largest combined size one replay copies; files past it are named as left out. */
      maxTotalBytes: z
        .number()
        .int()
        .min(1)
        .max(1024 * 1024 * 1024)
        .default(100 * 1024 * 1024),
    })
    .prefault({}),
  /** PDFs read into text by pwc_tars's knowledge-base reader (`POST
   *  /api/langflow-service/documents/parse`) wherever LibreChat parses a document for a model
   *  that takes documents as text (a vLLM model): the text layer and tables as a knowledge base
   *  reads them, figures and scanned pages by a vision model through the gateway. When pwc_tars
   *  cannot answer, the PDF's text layer is read here. Off by default. */
  documentParsing: z
    .object({
      enabled: z.boolean().default(false),
      /** The pwc_tars model that reads figures and scans; unset, the chat's own model when
       *  pwc_tars lists it, else pwc_tars's default. */
      model: z.string().trim().min(1).optional(),
      /** Pages per document the model may read, the earliest first; `0` leaves it to pwc_tars's
       *  `PDF_VISION_MAX_PAGES`. */
      maxVisionPages: z.number().int().min(0).max(1000).default(10),
      /** How long an upload waits for pwc_tars before reading the text layer here instead. */
      timeoutMs: z.number().int().min(5000).max(900_000).default(180_000),
      /** How long a document's reading is reused for the same file and model, so a document
       *  read again on each turn is sent once. `0` keeps nothing. */
      cacheTtlMs: z
        .number()
        .int()
        .min(0)
        .max(7 * 24 * 60 * 60 * 1000)
        .default(6 * 60 * 60 * 1000),
    })
    .prefault({}),
  /** The LiteLLM gateway every pwc_tars model is managed in and called through. */
  litellm: z
    .object({
      /** LiteLLM's Admin UI as an admin's browser reaches it (e.g. `https://litellm.example.com/ui`);
       *  模型管理 links there. Unset, the page only says where models are managed. */
      adminUrl: z.string().url().optional(),
      /** How often an open page asks whether the gateway's models changed, to show a new model
       *  without a reload. `0` turns it off. */
      modelRefreshMs: z.number().int().min(0).max(3600000).default(60000),
      /** Signing in to LiteLLM's Admin UI with the LibreChat account (LibreChat as its OpenID
       *  provider). On while `TARS_LITELLM_SSO_SECRET` is set; these name the one client. */
      signIn: z
        .object({
          /** LiteLLM's `GENERIC_CLIENT_ID`. */
          clientId: z.string().min(1).default(TARS_LITELLM_SIGN_IN_CLIENT_ID),
          /** LiteLLM's callback (`<PROXY_BASE_URL>/sso/callback`), the only address a code is
           *  sent to. Unset, it is `/sso/callback` on `adminUrl`'s origin. */
          redirectUri: z.string().url().optional(),
        })
        .prefault({}),
    })
    .prefault({}),
  /** pwc_tars's personal memory (Memory Assist): recalled before each turn, updated after it. */
  memoryAssist: z
    .object({
      enabled: z.boolean().default(true),
      /** How long a turn waits for the recall before going on without memory. */
      contextTimeoutMs: z.number().int().min(500).max(30000).default(6000),
      /** How often an open memory panel re-reads the list, which background updates change.
       *  `0` turns it off, leaving a re-read on opening the panel and on returning to the tab. */
      panelRefreshMs: z.number().int().min(0).max(3600000).default(30000),
      /** How long adding, editing, deleting or clearing memory waits for pwc_tars, which
       *  re-embeds the whole profile on each write. pwc_tars finishes a write it has started,
       *  so past this the panel says the change may still land instead of calling it failed. */
      writeTimeoutMs: z.number().int().min(5000).max(300000).default(60000),
    })
    .prefault({}),
  /** Dynamic tool recommendation & personal SOP engine backed by pwc_tars `/api/tool-memory`.
   *  Admin values stored in pwc_tars `sys_config` override these deployment fallback defaults. */
  toolMemory: z
    .object({
      enabled: z.boolean().default(false),
      shadowMode: z.boolean().default(false),
      recommendTimeoutMs: z.number().int().min(300).max(5000).default(1200),
      toolCountThreshold: z.number().int().min(5).max(100).default(20),
      maxInitialTools: z.number().int().min(3).max(30).default(12),
      maxInitialSchemaTokens: z.number().int().min(1000).max(20000).default(4500),
      loadAllAfterSearches: z.number().int().min(1).max(5).default(2),
    })
    .prefault({}),
  /** Chat mirrors and token usage reports that failed while pwc_tars was down or slow, kept in
   *  Mongo and sent again by the cluster leader. Off, a failed write is only logged. */
  outbox: z
    .object({
      enabled: z.boolean().default(true),
      /** How often the leader sends the writes that are due. */
      intervalMs: z.number().int().min(5000).max(3600000).default(60000),
      /** Writes sent per round; a round stops early while pwc_tars does not answer. */
      batchSize: z.number().int().min(1).max(1000).default(50),
      /** How long a write is retried before it is given up and logged as lost. */
      maxAgeMs: z
        .number()
        .int()
        .min(60000)
        .max(30 * 24 * 60 * 60 * 1000)
        .default(7 * 24 * 60 * 60 * 1000),
    })
    .prefault({}),
  /** The pwc_tars token quotas (Token 額度), checked before a model is called. Off, only the
   *  composer refuses a user over quota and a direct API call goes through. */
  tokenQuota: z
    .object({
      enabled: z.boolean().default(true),
      /** How long a turn waits for pwc_tars; past it the turn goes on unchecked. */
      timeoutMs: z.number().int().min(500).max(30000).default(5000),
    })
    .prefault({}),
  /** Enterprise file decryption integration (single global API configured in pwc_tars). */
  fileDecryption: z
    .object({
      enabled: z.boolean().default(true),
      policyCacheTtlMs: z.number().int().min(1000).max(300_000).default(30_000),
      timeoutMs: z.number().int().min(5000).max(900_000).default(120_000),
    })
    .prefault({}),
});

/** The audit report's agent filter value for chats that ran no saved agent. */
export const TARS_AUDIT_NO_AGENT = '__no_agent__';

/** pwc_tars's edit limits for a memory record (`record_format.py`). */
export const TARS_MEMORY_LIMITS = {
  profileMaxItems: 30,
  profileMaxItemChars: 200,
  semanticMaxChars: 500,
} as const;

export type TTarsMemoryType = 'profile' | 'semantic';

/** One record of a user's pwc_tars personal memory, in the shape it is edited. */
export interface TTarsMemory {
  id: string;
  conversation_id: string | null;
  memory_type: TTarsMemoryType;
  /** A profile's stored text, or a semantic record's fact without its metadata. */
  content: string;
  /** A profile's lines, one stable preference each; null on a semantic record. */
  items: string[] | null;
  category: string | null;
  reason: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export type TTarsMemoryAssistConfig = z.infer<typeof tarsConfigSchema>['memoryAssist'];
export type TTarsToolMemoryConfig = z.infer<typeof tarsConfigSchema>['toolMemory'];
export type TTarsWorkflowFilesConfig = z.infer<typeof tarsConfigSchema>['workflowFiles'];
export type TTarsReplayFilesConfig = z.infer<typeof tarsConfigSchema>['replayFiles'];
export type TTarsConfig = z.infer<typeof tarsConfigSchema>;
export type TTarsMcpFilesConfig = z.infer<typeof tarsConfigSchema>['mcpFiles'];
export type TTarsMcpFileInputsConfig = z.infer<typeof tarsConfigSchema>['mcpFileInputs'];
export type TTarsFailedUploadsConfig = z.infer<typeof tarsConfigSchema>['failedUploads'];
export type TTarsTokenQuotaConfig = z.infer<typeof tarsConfigSchema>['tokenQuota'];
export type TTarsOutboxConfig = z.infer<typeof tarsConfigSchema>['outbox'];
export type TTarsDocumentParsingConfig = z.infer<typeof tarsConfigSchema>['documentParsing'];
export type TTarsLiteLLMConfig = z.infer<typeof tarsConfigSchema>['litellm'];
export type TTarsFileDecryptionConfig = z.infer<typeof tarsConfigSchema>['fileDecryption'];

export type TTarsDecryptTlsMode = 'custom_ca' | 'system' | 'insecure_skip_verify';
export type TTarsDecryptAuthType = 'bearer' | 'api_key_header' | 'basic' | 'none';
export type TTarsDecryptTokenMode = 'shared' | 'user_optional' | 'user_required';
export type TTarsDecryptUserIdMode = 'fixed' | 'user_optional' | 'user_required';
export type TTarsDecryptTriggerMode = 'magic_bytes' | 'always';
export type TTarsDecryptFailurePolicy = 'fail_closed' | 'fallback_original';

/** Validation bounds mirrored from pwc_tars `tool_memory/settings.py`. */
export const TARS_TOOL_MEMORY_BOUNDS = {
  toolCountThreshold: { min: 5, max: 100 },
  maxInitialTools: { min: 3, max: 30 },
  maxInitialSchemaTokens: { min: 1000, max: 20000 },
  recommendTimeoutMs: { min: 300, max: 5000 },
  loadAllAfterSearches: { min: 1, max: 5 },
} as const;

export interface TTarsToolMemorySettings {
  enabled: boolean;
  shadow_mode: boolean;
  tool_count_threshold: number;
  max_initial_tools: number;
  max_initial_schema_tokens: number;
  recommend_timeout_ms: number;
  load_all_after_searches: number;
  embedding_model_profile_id: string;
  router_model_name: string;
  distiller_model_name: string;
}

export type TTarsToolMemorySettingsUpdate = Partial<TTarsToolMemorySettings>;

export interface TTarsToolMemoryEmbeddingOption {
  id: string;
  name: string;
  display_name: string;
  embedding_dims: number | null;
  source: 'local' | 'cloud';
  provider: string;
  api_key_configured: boolean;
  description: string;
}

export interface TTarsToolMemoryChatModelOption {
  id: string;
  name: string;
  display_name: string;
  type: string;
}

export interface TTarsToolMemoryWarmupStatus {
  profile_id: string;
  status: 'ready' | 'warming' | 'error' | 'not_started' | string;
  collection_name?: string | null;
  error?: string | null;
}

export interface TTarsToolMemorySettingsPayload {
  settings: TTarsToolMemorySettings;
  defaults: TTarsToolMemorySettings;
  available_embedding_models: TTarsToolMemoryEmbeddingOption[];
  available_chat_models: TTarsToolMemoryChatModelOption[];
  embedding_warmup: TTarsToolMemoryWarmupStatus;
  updated_by: string | null;
  updated_name: string | null;
  updated_at: string | null;
  changed_keys?: string[];
  embedding_profile_changed?: boolean;
}

export interface TTarsToolMemoryAudit {
  mode: 'light' | 'filtered' | 'disabled' | 'skipped';
  shadow_mode: boolean;
  skipped_reason: string | null;
  embedding_profile: string | null;
  retrieval_ms: number | null;
  total_tools: number;
  bound_tools: number;
  deferred_tools: number;
  baseline_schema_tokens?: number;
  bound_schema_tokens?: number;
  injected_context_tokens_est?: number;
  saved_schema_tokens_est: number;
  matched_sop_ids: string[];
  matched_sops?: TTarsMatchedSop[];
  track_a_tools?: string[];
  track_b_tools?: string[];
  intersection_tools?: string[];
  sop_only_tools?: string[];
  search_only_tools?: string[];
  core_tools?: string[];
  recommended_tools?: string[];
  tool_search_calls: number;
  load_all_triggered: boolean;
  discovered_tools: string[];
}
export type TTarsDecryptRequestBodyMode = 'raw_binary' | 'multipart_form' | 'json_base64';
export type TTarsDecryptResponseBodyMode = 'raw_binary' | 'json_base64';

export interface TTarsDecryptMagicHeader {
  offset: number;
  format: 'ascii' | 'hex';
  value: string;
}

export interface TTarsDecryptKeyValue {
  name: string;
  value: string;
}

export interface TTarsDecryptCaInfo {
  count?: number;
  subject?: string;
  issuer?: string;
  not_before?: string;
  not_after?: string;
  is_expired?: boolean;
  days_remaining?: number;
  fingerprint_sha256?: string;
  error?: string;
}

export interface TTarsDecryptScopes {
  librechat_chat: boolean;
  kb_upload: boolean;
  file_server_sync: boolean;
  tars_chat: boolean;
  workflow: boolean;
  admin_imports: boolean;
}

/** The non-secret decryption rules pwc_tars publishes, which every caller checks a file against first. */
export interface TTarsDecryptPolicy {
  enabled: boolean;
  trigger_mode: TTarsDecryptTriggerMode;
  magic_headers: TTarsDecryptMagicHeader[];
  include_extensions: string[];
  exclude_extensions: string[];
  scopes: Partial<TTarsDecryptScopes>;
  max_file_bytes: number;
  on_failure: TTarsDecryptFailurePolicy;
}

/** Off: nothing is decrypted. */
export const TARS_DECRYPT_DISABLED_POLICY: TTarsDecryptPolicy = {
  enabled: false,
  trigger_mode: 'magic_bytes',
  magic_headers: [],
  include_extensions: [],
  exclude_extensions: ['key'],
  scopes: {},
  max_file_bytes: 100 * 1024 * 1024,
  on_failure: 'fail_closed',
};

/**
 * Applies while pwc_tars has never answered: a file with the default signature is still treated as
 * encrypted, so it is refused rather than used as ciphertext.
 */
export const TARS_DECRYPT_UNKNOWN_POLICY: TTarsDecryptPolicy = {
  ...TARS_DECRYPT_DISABLED_POLICY,
  enabled: true,
  magic_headers: [{ offset: 0, format: 'ascii', value: 'IGEF' }],
};

/** Every LibreChat channel shares pwc_tars's `librechat_chat` scope switch. */
const TARS_DECRYPT_CHANNEL_SCOPES: Record<string, keyof TTarsDecryptScopes> = {
  librechat_chat: 'librechat_chat',
  librechat_image: 'librechat_chat',
  librechat_avatar: 'librechat_chat',
  librechat_stt: 'librechat_chat',
  librechat_skill: 'librechat_chat',
  librechat_convo_import: 'librechat_chat',
  librechat_mcp_output: 'librechat_chat',
  tars_mcp_file_input: 'librechat_chat',
};

const HEX_PATTERN = /^[0-9a-f]+$/i;

const ruleOffset = (rule: TTarsDecryptMagicHeader): number =>
  typeof rule.offset === 'number' && Number.isInteger(rule.offset) && rule.offset >= 0
    ? rule.offset
    : 0;

/** A rule's bytes, or `null` for one that is empty or malformed (hex as strict as Python's `bytes.fromhex`). */
function tarsDecryptRuleBytes(rule: TTarsDecryptMagicHeader | undefined): Uint8Array | null {
  if (!rule?.value) {
    return null;
  }
  if (rule.format !== 'hex') {
    return new TextEncoder().encode(rule.value);
  }
  const cleaned = rule.value.replace(/\s+/g, '');
  if (cleaned.length === 0 || cleaned.length % 2 !== 0 || !HEX_PATTERN.test(cleaned)) {
    return null;
  }
  const bytes = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** How many leading bytes of a file the policy's signature rules need to see. */
export function tarsDecryptProbeBytes(policy: TTarsDecryptPolicy): number {
  let maxEnd = 64;
  for (const rule of policy.magic_headers ?? []) {
    const bytes = tarsDecryptRuleBytes(rule);
    if (bytes) {
      maxEnd = Math.max(maxEnd, ruleOffset(rule) + bytes.length);
    }
  }
  return maxEnd;
}

const normalizeExtensions = (list: unknown): string[] =>
  Array.isArray(list)
    ? list
        .map((item) =>
          typeof item === 'string' ? item.trim().toLowerCase().replace(/^\./, '') : '',
        )
        .filter(Boolean)
    : [];

function extensionOf(filename: string): string {
  const base = (filename || '').split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/**
 * Whether a file needs decryption, from its first bytes and its name. Must agree with
 * `matches_trigger` in pwc_tars (`apps/services/file_decryption/service.py`) and `matches_policy`
 * in langflow_tars (`lfx/base/tars/decryption.py`).
 */
export function matchesTarsDecryptPolicy(
  head: Uint8Array,
  filename: string,
  channel: string,
  policy: TTarsDecryptPolicy,
): boolean {
  if (!policy.enabled) {
    return false;
  }
  const scopeKey = TARS_DECRYPT_CHANNEL_SCOPES[channel] ?? 'librechat_chat';
  if (policy.scopes?.[scopeKey] === false) {
    return false;
  }
  const ext = extensionOf(filename);
  if (ext && normalizeExtensions(policy.exclude_extensions).includes(ext)) {
    return false;
  }
  const include = normalizeExtensions(policy.include_extensions);
  if (include.length > 0 && (!ext || !include.includes(ext))) {
    return false;
  }
  if (policy.trigger_mode === 'always') {
    return true;
  }
  return (policy.magic_headers ?? []).some((rule) => {
    const pattern = tarsDecryptRuleBytes(rule);
    const offset = ruleOffset(rule);
    if (!pattern || head.length < offset + pattern.length) {
      return false;
    }
    return pattern.every((byte, i) => head[offset + i] === byte);
  });
}

export interface TTarsDecryptSettings {
  id: string;
  is_enabled: boolean;
  decrypt_url: string;
  http_method: 'POST' | 'PUT';
  health_check_url: string;
  health_check_method: 'GET' | 'POST' | 'HEAD';
  timeout_seconds: number;
  max_file_size_mb: number;
  retry_count: number;
  tls_mode: TTarsDecryptTlsMode;
  has_custom_ca: boolean;
  custom_ca_info: TTarsDecryptCaInfo | null;
  auth_type: TTarsDecryptAuthType;
  token_mode: TTarsDecryptTokenMode;
  auth_config: Record<string, string>;
  has_secret: boolean;
  secret_preview?: string | null;
  has_default_token: boolean;
  user_id_config: {
    mode: TTarsDecryptUserIdMode;
    default_value: string;
    fallback_value: string;
  };
  trigger_config: {
    mode: TTarsDecryptTriggerMode;
    magic_headers: TTarsDecryptMagicHeader[];
    include_extensions: string[];
    exclude_extensions: string[];
    on_failure: TTarsDecryptFailurePolicy;
  };
  request_config: {
    body_mode: TTarsDecryptRequestBodyMode;
    content_type: string;
    headers: TTarsDecryptKeyValue[];
    query_params: TTarsDecryptKeyValue[];
    multipart: {
      file_field: string;
      extra_fields: TTarsDecryptKeyValue[];
    };
    json_template: string;
  };
  response_config: {
    body_mode: TTarsDecryptResponseBodyMode;
    json_data_path: string;
    passthrough_status_codes: number[];
    error_message_paths: string[];
  };
  scopes: TTarsDecryptScopes;
  last_test_at: string | null;
  last_test_status: 'success' | 'failed' | null;
  last_test_detail: Record<string, unknown> | null;
  updated_at: string | null;
  updated_by: string | null;
  updated_name: string | null;
}

export interface TTarsDecryptSettingsInput {
  is_enabled?: boolean;
  decrypt_url?: string;
  http_method?: 'POST' | 'PUT';
  health_check_url?: string;
  health_check_method?: 'GET' | 'POST' | 'HEAD';
  timeout_seconds?: number;
  max_file_size_mb?: number;
  retry_count?: number;
  tls_mode?: TTarsDecryptTlsMode;
  ca_cert_pem?: string | null;
  clear_custom_ca?: boolean;
  auth_type?: TTarsDecryptAuthType;
  token_mode?: TTarsDecryptTokenMode;
  auth_config?: Record<string, string>;
  auth_secret?: string | null;
  clear_secret?: boolean;
  user_id_config?: TTarsDecryptSettings['user_id_config'];
  trigger_config?: TTarsDecryptSettings['trigger_config'];
  request_config?: TTarsDecryptSettings['request_config'];
  response_config?: TTarsDecryptSettings['response_config'];
  scopes?: TTarsDecryptScopes;
}

export interface TTarsDecryptVariable {
  name: string;
  description: string;
  scope: string;
  value: string;
}

export interface TTarsDecryptHealthResult {
  ok: boolean;
  http_status: number;
  duration_ms: number;
  tls_mode: string;
  body_preview: string;
}

export interface TTarsDecryptTestResult {
  ok: boolean;
  status: string;
  trigger_matched: boolean;
  trigger_reason: string | null;
  resolved_user_id: string | null;
  input_bytes: number;
  output_bytes: number;
  http_status: number;
  duration_ms: number;
  detected_format_before: string;
  detected_format_after: string;
}

export interface TTarsDecryptLogEntry {
  id: string;
  source_channel: string;
  user_id: string | null;
  resolved_user_id: string | null;
  filename: string;
  file_ext: string | null;
  status: 'decrypted' | 'passthrough' | 'skipped' | 'failed' | 'fallback_original';
  input_bytes: number;
  output_bytes: number;
  http_status: number | null;
  duration_ms: number;
  error_code: string | null;
  error_summary: string | null;
  created_at: string | null;
}

export interface TTarsDecryptLogPage {
  items: TTarsDecryptLogEntry[];
  total: number;
  page: number;
  page_size: number;
}

export interface TTarsDecryptUserSetting {
  user_id: string;
  custom_user_id: string;
  has_secret: boolean;
  secret_preview?: string | null;
  updated_at: string | null;
  is_enabled: boolean;
  token_mode: TTarsDecryptTokenMode;
  user_id_mode: TTarsDecryptUserIdMode;
  can_configure: boolean;
  requires_token: boolean;
  allows_token: boolean;
  requires_user_id: boolean;
  allows_user_id: boolean;
}

export interface TTarsDecryptUserSettingInput {
  custom_user_id?: string;
  auth_secret?: string;
  clear_secret?: boolean;
}

/** Resource `_meta` key an MCP server (pwc_tars / Langflow for attachment responses) sets on a
 *  part it sends as a file, so it is saved whatever `tars.mcpFiles.textTypes` lists. */
export const MCP_ATTACHMENT_META_KEY = 'tars/attachment';

/** ResourceLink `_meta` key Langflow sets with the signed relative download path
 *  (`/api/v1/tars/output-files/...`) when the caller advertised `x-tars-output-file-ref: 1`. */
export const MCP_WORKFLOW_FILE_META_KEY = 'tars/workflowFile';

/** Request header LibreChat adds to Workflow MCP servers when it can fetch output files over HTTP. */
export const TARS_WORKFLOW_OUTPUT_FILE_REF_HEADER = 'x-tars-output-file-ref';

/** The providers pwc_tars keeps a token quota for, by their display names. */
export const TARS_TOKEN_PROVIDER_LABELS = {
  openai: 'OpenAI',
  gemini: 'Gemini',
  anthropic: 'Anthropic',
} as const;

export type TTarsMeteredProvider = keyof typeof TARS_TOKEN_PROVIDER_LABELS;

/** The quota a model spends, by the same rule as pwc_tars's `resolve_provider`; null when none. */
export function resolveTarsTokenProvider(
  model: string | null | undefined,
): TTarsMeteredProvider | null {
  const name = model?.toLowerCase();
  if (!name) {
    return null;
  }
  if (name.includes('gemini')) {
    return 'gemini';
  }
  if (name.includes('gpt') || name.includes('openai')) {
    return 'openai';
  }
  if (name.includes('claude') || name.includes('anthropic')) {
    return 'anthropic';
  }
  return null;
}
