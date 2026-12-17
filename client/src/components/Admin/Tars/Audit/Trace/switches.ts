import { TARS_TRACE_EVENT } from 'librechat-data-provider';
import type { TTarsTraceRow } from 'librechat-data-provider';
import type { TraceSummary } from './summary';
import type { Localize } from './layout';
import type { ToolUse } from './outcome';
import { callToolUse, betterToolUse, inReadingOrder } from './outcome';
import { requestFlag } from './layout';
import { stringList } from './values';

export type TarsSwitchKind =
  | 'database'
  | 'webSearch'
  | 'knowledge'
  | 'fileGenerate'
  | 'suggested'
  | 'mcp'
  | 'langflow';

/** One of pwc_tars's own chat switches: whether it was on, and how the run's use of it went. */
export type TarsSwitch = {
  kind: TarsSwitchKind;
  /** null when the truncated request_raw cannot say. */
  on: boolean | null;
  use: ToolUse;
  names: string[];
};

/** pwc_tars's own tools (`agent_core/tools`) by the switch that gives them to the model. */
const SWITCH_OF_TOOL: ReadonlyMap<string, TarsSwitchKind> = new Map<string, TarsSwitchKind>([
  ['sql_schema', 'database'],
  ['sql_query', 'database'],
  ['web_search', 'webSearch'],
  ['web_fetch', 'webSearch'],
  ['knowledge_search', 'knowledge'],
  ['knowledge_full_scan', 'knowledge'],
  ['read_knowledge_file', 'knowledge'],
  ['query_knowledge_table', 'knowledge'],
  ['view_source_page', 'knowledge'],
  ['generate_file', 'fileGenerate'],
  ['langflow_run', 'langflow'],
]);

function usedSwitches(
  trace: TTarsTraceRow[],
  mcpServers: readonly string[],
): Map<TarsSwitchKind, ToolUse> {
  const used = new Map<TarsSwitchKind, ToolUse>();
  const add = (kind: TarsSwitchKind, use: ToolUse = 'used') =>
    used.set(kind, betterToolUse(use, used.get(kind) ?? 'unused'));
  for (const row of trace) {
    const { event_type: type, tool_name: tool, payload } = row;
    if (type === TARS_TRACE_EVENT.ragRetrieval) {
      add('knowledge');
    } else if (type === TARS_TRACE_EVENT.suggestedQuestions && (payload?.count ?? 0) > 0) {
      add('suggested');
    } else if (type === TARS_TRACE_EVENT.toolCall || type === TARS_TRACE_EVENT.toolResult) {
      const owner = SWITCH_OF_TOOL.get(tool ?? '');
      /** As in the call counts, only a LibreChat call is ever told apart as cancelled. */
      const use = callToolUse(trace, row, false);
      /** An MCP tool may have any name; only its title says which server it came from. */
      if (mcpServers.some((server) => payload?.title?.startsWith(`${server}: `))) {
        add('mcp', use);
      } else if (owner) {
        add(owner, use);
      }
    }
  }
  return used;
}

/** pwc_tars's own chat: every switch it has, for the panel and the report alike. */
export function resolveTarsSwitches({
  trace,
  requestRow,
  provenanceRow,
  rawPayload,
  rawTruncated,
  isLangflowRoute,
}: Pick<
  TraceSummary,
  'trace' | 'requestRow' | 'provenanceRow' | 'rawPayload' | 'rawTruncated' | 'isLangflowRoute'
>): TarsSwitch[] {
  const request = requestRow?.payload;
  const knowledgeBases = stringList(request?.knowledge_base_names);
  const mcpServers = Array.isArray(provenanceRow?.payload?.mcp_servers)
    ? provenanceRow.payload.mcp_servers
    : [];
  const servers = stringList(mcpServers.map((server) => server?.name));
  const fileType = rawPayload.is_file_generate_active ? rawPayload.file_generate_type : null;
  const used = usedSwitches(trace, servers);
  const flag = (value: unknown) => requestFlag(rawTruncated, value);
  const toSwitch = (
    kind: TarsSwitchKind,
    on: boolean | null,
    names: string[] = [],
  ): TarsSwitch => ({ kind, on: used.has(kind) || on, use: used.get(kind) ?? 'unused', names });

  return inReadingOrder([
    toSwitch('database', flag(rawPayload.is_database_bound), stringList(request?.database_names)),
    toSwitch('webSearch', flag(rawPayload.is_enable_web_search)),
    toSwitch('knowledge', knowledgeBases.length > 0, knowledgeBases),
    toSwitch(
      'fileGenerate',
      flag(rawPayload.is_file_generate_active),
      fileType ? [String(fileType).toUpperCase()] : [],
    ),
    toSwitch('suggested', flag(rawPayload.is_enable_suggested_questions !== false)),
    toSwitch('mcp', flag(rawPayload.is_mcp_enabled), servers),
    {
      ...toSwitch(
        'langflow',
        isLangflowRoute || flag(rawPayload.is_enable_langflow),
        stringList(request?.langflow_names),
      ),
      use: isLangflowRoute ? 'used' : (used.get('langflow') ?? 'unused'),
    },
  ]);
}

/** Whether the model thought: its thinking is in the trace, or the provider counted tokens for it. */
export const didReason = (trace: readonly TTarsTraceRow[]): boolean =>
  trace.some(
    ({ event_type: type, parent_id: parentId, payload }) =>
      (type === TARS_TRACE_EVENT.thinking && !parentId) ||
      (type === TARS_TRACE_EVENT.usage && !payload?.source && (payload?.reasoning_tokens ?? 0) > 0),
  );

const LABEL_KEYS = {
  database: 'com_ui_tars_audit_trace_database',
  webSearch: 'com_ui_tars_audit_trace_web_search',
  knowledge: 'com_ui_tars_audit_trace_kb_retrieval',
  fileGenerate: 'com_ui_tars_audit_trace_file_generate',
  suggested: 'com_ui_tars_audit_trace_suggested_question',
} as const;

/** MCP and Langflow are names, the same in every language. */
const NAMES = { mcp: 'MCP', langflow: 'Langflow' } as const;

export const tarsSwitchLabel = (localize: Localize, kind: TarsSwitchKind): string =>
  kind === 'mcp' || kind === 'langflow' ? NAMES[kind] : localize(LABEL_KEYS[kind]);
