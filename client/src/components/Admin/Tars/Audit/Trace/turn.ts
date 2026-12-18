import {
  Tools,
  Constants,
  SkillsScope,
  splitMCPToolKey,
  TARS_TRACE_EVENT,
  TARS_SWITCH_TOOLS,
  TARS_MIRROR_SOURCE,
  stripAgentIdSuffix,
  isEphemeralAgentId,
  isTarsPluginToolName,
  isTarsBuiltinToolName,
  isWorkflowMcpServerName,
  TARS_AUDIT_RUNTIME_TOOLS,
  tarsPluginNameFromToolName,
} from 'librechat-data-provider';
import type {
  TTarsTraceRow,
  TTarsTraceNames,
  TTarsTraceAgent,
  TEphemeralAgent,
  TTarsMessageTrace,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import type { Localize } from './layout';
import type { ToolUse } from './outcome';
import { TOOL_USES, callToolUse, betterToolUse, inReadingOrder } from './outcome';
import { ownValue, stringList } from './values';
import { modelPathText } from './provider';
import { agentLabel } from '../helpers';
import { toolLabel } from './icons';

/**
 * What a LibreChat turn ran with, read from the trace its mirror wrote. pwc_tars's
 * own messages have their own switches and never come through here.
 */

/** Whether LibreChat wrote this trace, rather than pwc_tars's own chat. */
export const isMirroredTrace = (requestRow: TTarsTraceRow | undefined): boolean =>
  requestRow?.payload?.source === TARS_MIRROR_SOURCE;

/**
 * The turn's reasoning effort as the composer names it. A level nobody picked is
 * the composer's 自動, not off: the model then decides for itself, and one that
 * thought anyway is stored as `default`. Only an explicit `none` is off.
 */
export function mirroredEffort(value: string | null | undefined): string {
  const effort = value?.toLowerCase().trim();
  return !effort || effort === 'default' ? 'auto' : effort;
}

/** The saved agent the turn ran; null for 通用腦. */
export function savedAgentIdOf(requestRow: TTarsTraceRow | undefined): string | null {
  const agentId = requestRow?.payload?.agent_id;
  return agentId && !isEphemeralAgentId(agentId) ? stripAgentIdSuffix(agentId) : null;
}

export type TurnToolKind =
  | 'web_search'
  | 'sql_agent'
  | 'rag_agent'
  | 'chart_agent'
  | 'file_agent'
  | 'spreadsheet'
  | 'execute_code'
  | 'file_search'
  | 'skills'
  | 'artifacts'
  | 'plugin'
  | 'workflow'
  | 'mcp'
  | 'other';

/** One thing the turn had on, with how the model's use of it went. */
export type TurnTool = {
  kind: TurnToolKind;
  use: ToolUse;
  /** What it reached: knowledge bases, MCP servers, a plugin, skills. */
  names: string[];
  /** Skills the turn carried without the model calling them, by name. */
  triggers?: ReadonlyMap<string, TranslationKeys>;
};

export type TurnTools = {
  tools: TurnTool[];
  /** False when the trace cannot say what was on, so an empty list is not "nothing". */
  recorded: boolean;
};

/** Every label is the one the chat's own tools menu shows. */
export const TURN_TOOL_LABEL_KEYS: Record<TurnToolKind, TranslationKeys> = {
  web_search: 'com_ui_web_search',
  sql_agent: 'com_ui_tars_sql_agent',
  rag_agent: 'com_ui_tars_rag_agent',
  chart_agent: 'com_ui_tars_chart_agent',
  file_agent: 'com_ui_tars_file_agent',
  spreadsheet: 'com_ui_tool_name_data_query',
  execute_code: 'com_ui_run_code',
  file_search: 'com_ui_tool_name_file_search',
  skills: 'com_ui_skills',
  artifacts: 'com_ui_artifacts',
  plugin: 'com_ui_tars_audit_trace_plugin',
  workflow: 'com_ui_langflow',
  mcp: 'com_ui_mcp_servers',
  other: 'com_ui_tars_audit_trace_tools_misc',
};

type ToolSwitch = {
  kind: TurnToolKind;
  tools: readonly string[];
  on: (switches: TEphemeralAgent) => boolean;
};

/** The chat's switches in the order its tools menu lists them, with the tools each mounts. */
const TOOL_SWITCHES: readonly ToolSwitch[] = [
  { kind: 'web_search', tools: [Tools.web_search], on: (s) => s.web_search === true },
  {
    kind: 'sql_agent',
    tools: [...TARS_SWITCH_TOOLS.sql_agent, Tools.sql_agent],
    on: (s) => s.sql_agent === true,
  },
  {
    kind: 'rag_agent',
    tools: [...TARS_SWITCH_TOOLS.rag_agent, Tools.rag_agent],
    on: (s) => s.rag_agent === true,
  },
  {
    kind: 'chart_agent',
    tools: [...TARS_SWITCH_TOOLS.chart_agent, Tools.chart_agent],
    on: (s) => s.chart_agent === true,
  },
  {
    kind: 'file_agent',
    tools: [...TARS_SWITCH_TOOLS.file_agent],
    on: (s) => s.file_agent === true,
  },
  {
    kind: 'execute_code',
    tools: TARS_AUDIT_RUNTIME_TOOLS.code,
    on: (s) => s.execute_code === true,
  },
  { kind: 'file_search', tools: [Tools.file_search], on: (s) => s.file_search === true },
  { kind: 'skills', tools: TARS_AUDIT_RUNTIME_TOOLS.skill, on: (s) => s.skills === true },
];

const SWITCH_BY_TOOL = new Map<string, TurnToolKind>(
  TOOL_SWITCHES.flatMap(({ kind, tools }) => tools.map((tool) => [tool, kind] as const)),
);

const SUPPORT_TOOLS: ReadonlySet<string> = new Set(TARS_AUDIT_RUNTIME_TOOLS.support);

/** Two switches mount these, so they count under whichever the turn had on, once used. */
const FILE_AUTHORING_TOOLS: ReadonlySet<string> = new Set(TARS_AUDIT_RUNTIME_TOOLS.fileAuthoring);

/** The spreadsheet tools a saved agent may still carry from before the `tars_*` built-ins. */
const SPREADSHEET_TOOLS: ReadonlySet<string> = new Set([Tools.data_query, Tools.table_task]);

/** How a skill got into the turn when the model did not call it. */
const SKILL_TRIGGER_KEYS: Record<string, TranslationKeys> = {
  manual: 'com_ui_tars_audit_trace_skill_manual',
  always_apply: 'com_ui_tars_audit_trace_skill_always',
};

/** The skill a `skill` tool call asked for. */
function calledSkill({ tool_name: toolName, payload }: TTarsTraceRow): string | null {
  const input = payload?.input;
  if (toolName !== 'skill' || !input || typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }
  return typeof input.skillName === 'string' && input.skillName ? input.skillName : null;
}

const ARTIFACT_MARKER = ':::artifact';

/** The server an MCP tool belongs to; null for any other tool. */
const mcpServerOf = (toolName: string): string | null => splitMCPToolKey(toolName)[1] || null;

const serverKind = (server: string): TurnToolKind =>
  isWorkflowMcpServerName(server) ? 'workflow' : 'mcp';

/** The switch, server or plugin a tool counts under; null for a support tool. */
function toolOwner(toolName: string): { kind: TurnToolKind; name?: string } | null {
  const server = mcpServerOf(toolName);
  if (server) {
    return { kind: serverKind(server), name: server };
  }
  if (isTarsPluginToolName(toolName)) {
    return { kind: 'plugin', name: tarsPluginNameFromToolName(toolName) };
  }
  const kind = SWITCH_BY_TOOL.get(toolName);
  if (kind) {
    return { kind };
  }
  if (isTarsBuiltinToolName(toolName) || SPREADSHEET_TOOLS.has(toolName)) {
    return { kind: 'spreadsheet' };
  }
  return SUPPORT_TOOLS.has(toolName) ? null : { kind: 'other', name: toolName };
}

const bestUse = (entries: readonly [string, ToolUse][]): ToolUse =>
  entries.reduce<ToolUse>((best, [, use]) => betterToolUse(best, use), 'unused');

const KIND_ORDER = Object.keys(TURN_TOOL_LABEL_KEYS) as TurnToolKind[];

/**
 * What the turn had on and how the model's use of it went. A chat's switches come
 * from the composer; a saved agent ignores those and carries its tools instead,
 * so only its tool list counts. A tool the trace shows being called counts as on
 * either way: an older trace of a saved agent lists no tools at all, which only the
 * agent's own settings can tell from an agent that has none.
 */
export function resolveTurnTools(
  { trace, message, agent }: Pick<TTarsMessageTrace, 'trace' | 'message' | 'agent'>,
  requestRow: TTarsTraceRow | undefined,
  provenanceRow: TTarsTraceRow | undefined,
  raw: { switches: TEphemeralAgent | null | undefined; truncated: boolean },
  interrupted: boolean,
): TurnTools {
  const savedAgent = savedAgentIdOf(requestRow) != null;
  const switches = savedAgent ? {} : (raw.switches ?? {});
  const available = stringList(provenanceRow?.payload?.available_tools);
  /** Kind → name → its best use; a kind with nothing to name is held under ''. */
  const found = new Map<TurnToolKind, Map<string, ToolUse>>();
  const add = (kind: TurnToolKind, name = '', use: ToolUse = 'unused') => {
    const names = found.get(kind) ?? new Map<string, ToolUse>();
    names.set(name, betterToolUse(use, names.get(name) ?? 'unused'));
    found.set(kind, names);
  };
  const addTool = (toolName: string, use: ToolUse) => {
    if (FILE_AUTHORING_TOOLS.has(toolName)) {
      if (use !== 'unused') {
        /** File authoring tools are shared by execute_code and skills; attribute to execute_code when on. */
        add(found.has('execute_code') ? 'execute_code' : 'skills', '', use);
      }
      return;
    }
    const owner = toolOwner(toolName);
    if (owner) {
      add(owner.kind, owner.name, use);
    }
  };

  TOOL_SWITCHES.filter(({ on }) => on(switches)).forEach(({ kind }) => add(kind));
  if (switches.artifacts) {
    add('artifacts', '', message.response?.includes(ARTIFACT_MARKER) ? 'used' : 'unused');
  }
  stringList(switches.tars_plugins).forEach((name) => add('plugin', name));
  if (!savedAgent) {
    const mcpServers = Array.isArray(provenanceRow?.payload?.mcp_servers)
      ? provenanceRow.payload.mcp_servers
      : [];
    stringList(mcpServers.map((server) => server?.name))
      .filter((name) => name !== Constants.mcp_clear)
      .forEach((name) => add(serverKind(name), name));
  }
  available.forEach((name) => addTool(name, 'unused'));
  for (const row of trace) {
    const isCall =
      row.event_type === TARS_TRACE_EVENT.toolCall ||
      row.event_type === TARS_TRACE_EVENT.toolResult;
    if (!isCall || !row.tool_name) {
      continue;
    }
    const use = callToolUse(trace, row, interrupted);
    addTool(row.tool_name, use);
    const skill = calledSkill(row);
    if (skill) {
      add('skills', skill, use);
    }
  }

  const triggers = new Map<string, TranslationKeys>();
  for (const skill of provenanceRow?.payload?.applied_skills ?? []) {
    const label = ownValue(SKILL_TRIGGER_KEYS, skill?.trigger ?? '');
    if (skill?.name && label) {
      add('skills', skill.name, 'used');
      triggers.set(skill.name, label);
    }
  }

  const tools = KIND_ORDER.flatMap((kind): TurnTool[] => {
    const entries = [...(found.get(kind) ?? [])];
    if (kind === 'rag_agent' && entries.length > 0) {
      return [
        {
          kind,
          use: bestUse(entries),
          names: stringList(requestRow?.payload?.knowledge_base_names),
        },
      ];
    }
    if (kind === 'skills' && entries.length > 0) {
      return [
        {
          kind,
          use: bestUse(entries),
          names: entries.map(([name]) => name).filter(Boolean),
          triggers,
        },
      ];
    }
    /** Servers are told apart by how they went, so one that worked does not vouch for the rest. */
    return TOOL_USES.flatMap((use) => {
      const matching = entries.filter(([, entryUse]) => entryUse === use);
      return matching.length
        ? [{ kind, use, names: matching.map(([name]) => name).filter(Boolean) }]
        : [];
    });
  });
  const hadNoTools = agent?.at_run === true && agent.tools.length === 0;
  const recorded = available.length > 0 || (savedAgent ? hadNoTools : !raw.truncated);
  return { tools: inReadingOrder(tools), recorded };
}

/** The tools the model was offered, the non-MCP ones first and then one group per server. */
export type ToolGroup = { server: string | null; names: string[] };

export function groupAvailableTools(available: readonly string[]): ToolGroup[] {
  const groups = new Map<string | null, string[]>([[null, []]]);
  for (const name of available) {
    const server = mcpServerOf(name);
    groups.set(server, [...(groups.get(server) ?? []), name]);
  }
  return [...groups].flatMap(([server, names]) => (names.length ? [{ server, names }] : []));
}

/** An MCP server or Workflow project by its title; its config key when it has none. */
export const serverLabel = (names: TTarsTraceNames | undefined, server: string): string =>
  ownValue(names?.servers ?? {}, server) ?? server;

/** A tool group's heading: LibreChat's own tools, or the server's kind and name. */
export const toolGroupLabel = (
  localize: Localize,
  names: TTarsTraceNames | undefined,
  server: string | null,
): string =>
  server == null
    ? localize('com_ui_tars_audit_trace_tools_builtin')
    : `${localize(TURN_TOOL_LABEL_KEYS[serverKind(server)])} ${serverLabel(names, server)}`;

/** What a tool reached, each by the name the chat shows. */
export const turnToolNames = (
  localize: Localize,
  names: TTarsTraceNames | undefined,
  tool: TurnTool,
): string[] => {
  if (tool.kind === 'mcp' || tool.kind === 'workflow') {
    return tool.names.map((name) => serverLabel(names, name));
  }
  if (tool.kind === 'skills') {
    return tool.names.map((name) => {
      const trigger = tool.triggers?.get(name);
      return trigger ? `${name}${localize(trigger)}` : name;
    });
  }
  return tool.kind === 'other' ? tool.names.map((name) => toolLabel(localize, name)) : tool.names;
};

/**
 * The agent the turn ran, as the report's list names it: 通用腦 without a saved one, and an
 * id marked as deleted when the agent is gone. The bare id when the name could not be read.
 */
export function turnAgentLabel(
  localize: Localize,
  requestRow: TTarsTraceRow | undefined,
  names: TTarsTraceNames | undefined,
): string {
  const agentId = savedAgentIdOf(requestRow);
  if (agentId != null && names?.agent === undefined) {
    return agentId;
  }
  return agentLabel({ agent_id: agentId, agent_name: names?.agent ?? null }, localize);
}

/** The version the turn ran, as the agent's version history numbers it; null when unknown. */
export const agentVersionLabel = (
  localize: Localize,
  agent: TTarsTraceAgent | undefined,
): string | null =>
  agent?.at_run && agent.version != null
    ? localize('com_ui_agent_version_title', { versionNumber: agent.version })
    : null;

/** Whether the settings shown are the ones the turn ran with; null when they are and still stand. */
export function agentVersionNote(agent: TTarsTraceAgent): TranslationKeys | null {
  if (!agent.at_run) {
    return 'com_ui_tars_audit_trace_agent_current';
  }
  return agent.changed_since ? 'com_ui_tars_audit_trace_agent_changed' : null;
}

function agentSkillsText(
  localize: Localize,
  { skills, skills_scope: scope }: TTarsTraceAgent,
  separator: string,
): string | null {
  if (scope === SkillsScope.all) {
    return localize('com_ui_skills_mode_all');
  }
  if (scope !== SkillsScope.selected) {
    return null;
  }
  return skills.length ? skills.join(separator) : localize('com_ui_tars_audit_trace_agent_unset');
}

/**
 * LibreChat's own tools by the switch that mounts them, as the chat's tools menu names them. The
 * file tools come with 執行程式碼 or 技能 and the support tools with whatever needs them, so
 * neither is named beside those.
 */
export function builtinToolNames(localize: Localize, keys: readonly string[]): string[] {
  const kinds = new Set(keys.map((key) => SWITCH_BY_TOOL.get(key)));
  const authored = kinds.has('execute_code') || kinds.has('skills');
  const labels = keys.flatMap((key) => {
    const owner = toolOwner(key);
    if (!owner || (authored && FILE_AUTHORING_TOOLS.has(key))) {
      return [];
    }
    return owner.kind === 'other' || owner.kind === 'plugin'
      ? toolLabel(localize, key)
      : localize(TURN_TOOL_LABEL_KEYS[owner.kind]);
  });
  return [...new Set(labels)];
}

/** The tools the model was offered, by group; a group of support tools alone is left out. */
export const availableToolRows = (
  localize: Localize,
  available: readonly string[],
  names: TTarsTraceNames | undefined,
): { server: string | null; label: string; tools: string[] }[] =>
  groupAvailableTools(available).flatMap(({ server, names: keys }) => {
    const tools =
      server == null
        ? builtinToolNames(localize, keys)
        : keys.map((key) => toolLabel(localize, key));
    return tools.length ? [{ server, label: toolGroupLabel(localize, names, server), tools }] : [];
  });

/**
 * The tools the agent was saved with: LibreChat's own by the switch that mounts them, then each
 * MCP server's. A server kept without named tools offers whatever it has.
 */
export function agentToolRows(
  localize: Localize,
  agent: TTarsTraceAgent,
  names: TTarsTraceNames | undefined,
): { server: string | null; label: string; tools: string[] }[] {
  return groupAvailableTools(agent.tools).map(({ server, names: keys }) => {
    const label = toolGroupLabel(localize, names, server);
    if (server == null) {
      return { server, label, tools: builtinToolNames(localize, keys) };
    }
    const named = keys.filter(
      (key) => !key.startsWith(Constants.mcp_all) && !key.startsWith(Constants.mcp_server),
    );
    const whole = named.length === 0 || keys.some((key) => key.startsWith(Constants.mcp_all));
    return {
      server,
      label,
      tools: whole
        ? [localize('com_ui_tars_mcp_all_tools')]
        : named.map((key) => toolLabel(localize, key)),
    };
  });
}

/**
 * The agent's settings under the labels of the agent builder; what was never set is left out.
 * `isModel` marks the model, which the panel draws with its provider as everywhere else.
 */
export function agentSettingRows(
  localize: Localize,
  agent: TTarsTraceAgent,
  separator: string,
): { label: string; value: string; isModel: boolean }[] {
  const rows: [TranslationKeys, string | null][] = [
    ['com_ui_description', agent.description],
    ['com_ui_model', modelPathText(agent.provider, agent.model)],
    ['com_ui_agent_recursion_limit', agent.recursion_limit?.toLocaleString() ?? null],
    ['com_ui_skills', agentSkillsText(localize, agent, separator)],
    ['com_ui_agent_handoffs', agent.handoffs.join(separator)],
    ['com_ui_agent_subagents', agent.subagents.join(separator)],
  ];
  return rows.flatMap(([key, value]) =>
    value ? [{ label: localize(key), value, isModel: key === 'com_ui_model' }] : [],
  );
}

export type UsageSource = 'model' | 'tool' | 'subagent' | 'summarization';

export const USAGE_SOURCE_LABEL_KEYS: Record<UsageSource, TranslationKeys> = {
  model: 'com_ui_tars_audit_trace_model_label',
  tool: 'com_ui_tars_audit_trace_tool_label',
  subagent: 'com_ui_agent_subagents',
  summarization: 'com_ui_tars_audit_trace_status_kind_compact',
};

export type UsageShare = { source: UsageSource; input: number; output: number };

const usageSourceOf = (row: TTarsTraceRow): UsageSource => {
  const source = row.payload?.source;
  return source === 'tool' || source === 'subagent' || source === 'summarization'
    ? source
    : 'model';
};

/** The turn's tokens by what spent them, the chat model's own first. */
export function usageShares(usageRows: readonly TTarsTraceRow[]): UsageShare[] {
  const totals = new Map<UsageSource, UsageShare>();
  for (const row of usageRows) {
    const source = usageSourceOf(row);
    const share = totals.get(source) ?? { source, input: 0, output: 0 };
    totals.set(source, {
      source,
      input: share.input + (row.payload?.input_tokens ?? 0),
      output: share.output + (row.payload?.output_tokens ?? 0),
    });
  }
  return (Object.keys(USAGE_SOURCE_LABEL_KEYS) as UsageSource[]).flatMap(
    (source) => totals.get(source) ?? [],
  );
}
