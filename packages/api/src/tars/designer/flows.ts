import { Constants, workflowMcpServerName } from 'librechat-data-provider';
import type {
  TTarsScenarioGap,
  TTarsScenarioFlow,
  TTarsDesignerBuiltFlow,
} from 'librechat-data-provider';
import type { DesignerBuiltFlow, DesignerContext, DesignerProposal } from './types';
import { WorkflowBuildError } from './workflow';
import { existingToolKeysOf } from './catalog';

/** Names a flow across the revisions of a proposal, so a revision replaces it instead of adding one. */
export const scenarioFlowKey = (flow: TTarsScenarioFlow, index: number): string =>
  flow.tool_name ?? `flow-${index}`;

export type ScenarioFlowsOutcome =
  | {
      ok: true;
      built: TTarsDesignerBuiltFlow[];
      /** Keys of the published flows, to bind to the agent. */
      toolKeys: string[];
      flowIds: Record<string, string>;
      /** What still has to be done by hand before the flows do their part. */
      gaps: TTarsScenarioGap[];
    }
  | { ok: false; reason: string; flowIds: Record<string, string> };

const POLL_INTERVAL_MS = 5_000;

const ACTIVE_TRIGGER_STATES = new Set(['active']);

/** The key the agent calls a published flow by: Langflow's tool name on its project's server. */
const toolKeyOf = (flow: DesignerBuiltFlow): string | undefined =>
  flow.toolName && flow.projectId
    ? `${flow.toolName}${Constants.mcp_delimiter}${workflowMcpServerName(flow.projectId)}`
    : undefined;

const pendingTriggersOf = (flow: DesignerBuiltFlow): string[] =>
  flow.triggers
    .filter((trigger) => !ACTIVE_TRIGGER_STATES.has(trigger.state))
    .map((trigger) => trigger.name || trigger.kind);

const triggerGap = (flow: DesignerBuiltFlow, pending: string[]): TTarsScenarioGap => ({
  kind: 'manual_setup',
  summary: `流程「${flow.name}」的觸發尚未啟用：${pending.join('、')}`,
  evidence:
    '流程已建立，觸發器停在未啟用的狀態。讓流程自動執行要由使用者本人在 Workflow 頁面開啟。',
  note: 'workflow-schedule',
});

/**
 * Waits for the published flows to show up among the user's tools. A project's first published
 * flow adds an MCP server, which this backend registers on a listing and at most once a minute.
 */
async function awaitToolKeys<Req>(
  wanted: string[],
  context: DesignerContext<Req>,
): Promise<string[]> {
  const deadline = Date.now() + context.config.flows.registerTimeoutMs;
  for (;;) {
    const listed = existingToolKeysOf({
      knowledgeBases: [],
      models: {},
      notes: [],
      servers: await context.deps.listTools(context.req).catch(() => []),
    });
    const missing = wanted.filter((key) => !listed.has(key));
    if (missing.length === 0 || Date.now() >= deadline) {
      return missing;
    }
    await context.deps.sleep(POLL_INTERVAL_MS);
  }
}

/**
 * Builds the flows of a confirmed proposal in the user's Workflow account, one after another,
 * and stops at the first Langflow turns down: the flows built before it stay, and are replaced
 * rather than duplicated when the scenario is proposed again.
 */
export async function buildScenarioFlows<Req>(
  proposal: DesignerProposal,
  context: DesignerContext<Req>,
): Promise<ScenarioFlowsOutcome> {
  const flowIds: Record<string, string> = { ...proposal.flowIds };
  const built: DesignerBuiltFlow[] = [];
  for (const [index, flow] of proposal.spec.flows.entries()) {
    const key = scenarioFlowKey(flow, index);
    try {
      const saved = await context.deps.buildFlow(
        context.user.tarsId,
        {
          spec: flow.spec,
          toolName: flow.tool_name,
          toolDescription: flow.tool_description || flow.purpose,
          flowId: flowIds[key],
        },
        context.config.flows.requestTimeoutMs,
      );
      flowIds[key] = saved.flowId;
      built.push(saved);
    } catch (error) {
      const reason = error instanceof WorkflowBuildError ? error.message : String(error);
      return { ok: false, reason: `第 ${index + 1} 個流程沒有建立：${reason}`, flowIds };
    }
  }
  const toolKeys = built.flatMap((flow) => toolKeyOf(flow) ?? []);
  const missing = toolKeys.length > 0 ? await awaitToolKeys(toolKeys, context) : [];
  if (missing.length > 0) {
    return {
      ok: false,
      reason: `流程已建立並發布，但還沒有出現在這位使用者的工具清單：${missing.join('、')}。稍後再呼叫一次 apply。`,
      flowIds,
    };
  }
  return {
    ok: true,
    toolKeys,
    flowIds,
    built: built.map((flow) => ({
      flowId: flow.flowId,
      name: flow.name,
      ...(toolKeyOf(flow) && { toolKey: toolKeyOf(flow) }),
      pendingTriggers: pendingTriggersOf(flow),
    })),
    gaps: built.flatMap((flow) => {
      const pending = pendingTriggersOf(flow);
      return pending.length > 0 ? [triggerGap(flow, pending)] : [];
    }),
  };
}
