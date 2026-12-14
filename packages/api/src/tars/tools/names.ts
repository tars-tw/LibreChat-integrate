import {
  AgentCapabilities,
  TARS_SWITCH_TOOLS,
  TARS_TOOL_SWITCHES,
  isTarsPluginToolName,
  isTarsBuiltinToolName,
} from 'librechat-data-provider';
import type { TEphemeralAgent, TTarsBuiltinToolName } from 'librechat-data-provider';
import { isTarsConfigured } from '~/tars/client';

export type TarsToolToggles = Pick<
  TEphemeralAgent,
  'sql_agent' | 'rag_agent' | 'chart_agent' | 'file_agent'
>;

const KNOWLEDGE_TOOL: TTarsBuiltinToolName = 'tars_knowledge_search';
const SPREADSHEET_TOOLS: TTarsBuiltinToolName[] = ['tars_data_schema', 'tars_data_query'];
const TABLE_TASK_TOOL: TTarsBuiltinToolName = 'tars_table_task';
/** Shows an .xlsx cell by cell, so generate_file can fill it in place; csv / xls have no layout to show. */
const WORKBOOK_LAYOUT_TOOL: TTarsBuiltinToolName = 'tars_workbook_layout';

/** The tool whose presence on a turn means the chat switched the database on. */
export const TARS_DATABASE_SWITCH_TOOL: TTarsBuiltinToolName = 'tars_sql_query';

/**
 * The librechat.yaml capability each tool additionally needs — the one its
 * chat switch belongs to, so a switch the deployment disabled reaches nothing
 * through the direct tools either. The row-by-row task searches the knowledge
 * bases, so it follows knowledge search. Tools absent here are gated by TARS
 * alone.
 */
const TOOL_CAPABILITIES: Partial<Record<TTarsBuiltinToolName, AgentCapabilities>> = {
  tars_knowledge_search: AgentCapabilities.rag_agent,
  tars_table_task: AgentCapabilities.rag_agent,
  tars_sql_schema: AgentCapabilities.sql_agent,
  tars_sql_query: AgentCapabilities.sql_agent,
  tars_create_chart: AgentCapabilities.chart_agent,
  tars_generate_file: AgentCapabilities.file_agent,
};

export function tarsBuiltinToolCapability(toolName: string): AgentCapabilities | undefined {
  return isTarsBuiltinToolName(toolName) ? TOOL_CAPABILITIES[toolName] : undefined;
}

/**
 * The pwc_tars tools the chat's switches put on a turn, each switch on its own. A switch
 * listed in `endpoints.agents.hiddenTools` is not offered in the chat menu, so it mounts
 * nothing even when a toggle the browser remembers from before still sends it.
 */
export function tarsToolsForToggles(
  toggles?: TarsToolToggles | null,
  hiddenTools?: readonly string[],
): TTarsBuiltinToolName[] {
  const hidden = new Set(hiddenTools);
  return TARS_TOOL_SWITCHES.filter((name) => toggles?.[name] === true && !hidden.has(name)).flatMap(
    (name) => TARS_SWITCH_TOOLS[name],
  );
}

/**
 * The tools a viewer's basic agent summary lists: upstream's upload tools plus the agent's
 * pwc_tars built-ins. The chat reads them to tell whether 知識庫檢索 is on before offering the
 * picked knowledge bases' prompts and the composer's knowledge-base picker; names only, nothing
 * of the agent's configuration rides along.
 */
export function withTarsSummaryTools(
  summaryTools: readonly string[],
  tools?: readonly string[] | null,
): string[] {
  const builtins = tools?.filter((tool) => isTarsBuiltinToolName(tool)) ?? [];
  return [...new Set([...summaryTools, ...builtins])];
}

/**
 * Whether a saved agent may persist this tool. pwc_tars's built-ins and plugins
 * are native tools rather than manifest entries, so the agent save filter would
 * otherwise drop them; the per-turn capability and scope gates still run in
 * ToolService.
 */
export function isPersistableTarsTool(toolName: string | undefined | null): boolean {
  return (isTarsBuiltinToolName(toolName) || isTarsPluginToolName(toolName)) && isTarsConfigured();
}

/**
 * Adds the spreadsheet tools for a conversation whose memory holds csv / xlsx
 * files. The row-by-row task only makes sense against knowledge bases, so it
 * comes along only when knowledge search is already on the turn; the workbook
 * layout only when one of `filenames` is an .xlsx.
 */
export function withTarsSpreadsheetTools(
  tools: readonly string[],
  filenames: readonly string[] = [],
): string[] {
  const next = new Set(tools);
  for (const tool of SPREADSHEET_TOOLS) {
    next.add(tool);
  }
  if (filenames.some((name) => name.toLowerCase().endsWith('.xlsx'))) {
    next.add(WORKBOOK_LAYOUT_TOOL);
  }
  if (next.has(KNOWLEDGE_TOOL)) {
    next.add(TABLE_TASK_TOOL);
  }
  return [...next];
}
