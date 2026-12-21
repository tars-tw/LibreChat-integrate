import type {
  TTarsMcpShareGap,
  TTarsMcpShareBlock,
  TTarsWorkflowShareGap,
  TTarsKnowledgeBaseShareGap,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';

type Localize = (key: TranslationKeys, values?: Record<string, string | number>) => string;

/** A long tool list would push the dialog's own controls off screen. */
const MAX_LISTED_TOOLS = 3;

function serverLabel(
  { server_name: server, no_access, tool_names }: TTarsMcpShareGap,
  localize: Localize,
): string {
  if (no_access) {
    return localize('com_ui_tars_mcp_share_gap_server', { server });
  }
  const listed = tool_names.slice(0, MAX_LISTED_TOOLS).join(', ');
  return localize('com_ui_tars_mcp_share_gap_tools', {
    server,
    tools:
      tool_names.length > MAX_LISTED_TOOLS
        ? localize('com_ui_tars_mcp_share_gap_more', { tools: listed, count: tool_names.length })
        : listed,
  });
}

/** Up to {@link MAX_LISTED_TOOLS} names, and how many there are when that is not all. */
function listedNames(names: string[], localize: Localize): string {
  const listed = names.slice(0, MAX_LISTED_TOOLS).join('、');
  return names.length > MAX_LISTED_TOOLS
    ? localize('com_ui_tars_mcp_share_gap_more', { tools: listed, count: names.length })
    : listed;
}

function knowledgeLabel(gaps: TTarsKnowledgeBaseShareGap[], localize: Localize): string {
  return localize('com_ui_tars_mcp_share_gap_knowledge_bases', {
    names: listedNames(
      gaps.map(({ name }) => name),
      localize,
    ),
  });
}

const WORKFLOW_GAP_KEYS: Record<TTarsWorkflowShareGap['reason'], TranslationKeys> = {
  not_shared: 'com_ui_tars_mcp_share_gap_workflow',
  no_workflow: 'com_ui_tars_mcp_share_gap_workflow_permission',
};

/** The Workflow projects one target may not use, one phrase per reason. */
function workflowLabels(gaps: TTarsWorkflowShareGap[], localize: Localize): string[] {
  const reasons: TTarsWorkflowShareGap['reason'][] = ['not_shared', 'no_workflow'];
  return reasons.flatMap((reason) => {
    const names = gaps.filter((gap) => gap.reason === reason).map(({ name }) => name);
    return names.length > 0
      ? [localize(WORKFLOW_GAP_KEYS[reason], { names: listedNames(names, localize) })]
      : [];
  });
}

/**
 * What one share target lacks: the knowledge bases it may not use in chat, the Workflow projects
 * of others it may not use, then each MCP server.
 */
export function shareGapLabel(
  {
    knowledge_bases: knowledgeBases = [],
    workflow_projects: workflowProjects = [],
    servers,
  }: TTarsMcpShareBlock,
  localize: Localize,
): string {
  return [
    ...(knowledgeBases.length > 0 ? [knowledgeLabel(knowledgeBases, localize)] : []),
    ...workflowLabels(workflowProjects, localize),
    ...servers.map((gap) => serverLabel(gap, localize)),
  ].join(', ');
}
