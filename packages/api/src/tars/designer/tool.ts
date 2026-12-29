import { z } from 'zod';
import { logger } from '@librechat/data-schemas';
import { tool } from '@librechat/agents/langchain/tools';
import {
  TARS_DESIGNER_TOOLS,
  tarsScenarioVerdictOf,
  tarsScenarioSpecSchema,
} from 'librechat-data-provider';
import type {
  TTarsScenarioSpec,
  TTarsDesignerCard,
  TTarsDesignerStep,
  TTarsDesignerToolName,
  TTarsScenarioDesignerConfig,
} from 'librechat-data-provider';
import type { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { DesignerContext, DesignerDeps, DesignerProposal, DesignerUser } from './types';
import type { LangflowToolResult } from '~/tars/langflow/client';
import type { DesignerProbe } from './probe';
import {
  databasesOf,
  existingToolKeysOf,
  formatDesignerCatalog,
  loadDesignerCatalog,
} from './catalog';
import { langflowToolResult, LANGFLOW_TOOL_RESPONSE_FORMAT } from '~/tars/langflow/client';
import { describeVerdict, formatDesignerReport, formatGapReport } from './report';
import { reviewScenarioSpec, toDesignerAgentInput } from './review';
import { formatDesignerProbes, runDesignerProbes } from './probe';
import { getSafeErrorMetadata } from '~/utils/errors';
import { resolveCapabilityNotes } from './notes';
import { buildScenarioFlows } from './flows';
import { verifyScenario } from './verify';
import { designerTurnKey } from './store';

const STRING = { type: 'string' } as const;

const STRING_LIST = { type: 'array', items: STRING } as const;

const PROPOSAL_ID = {
  type: 'object',
  properties: {
    proposal_id: { type: 'string', description: 'The id tars_designer_propose returned.' },
  },
  required: ['proposal_id'],
} as const;

/**
 * What a spec looks like, for the model. It marks nothing required: a missing field is reported
 * by the spec's own validation, which names the field, where the tool runner's does not.
 */
const SPEC_SCHEMA = {
  type: 'object',
  properties: {
    title: STRING,
    request: { type: 'string', description: "The scenario in the customer's own words." },
    understanding: { type: 'string', description: 'How you read it, in a few sentences.' },
    agent: {
      type: 'object',
      properties: {
        name: STRING,
        description: STRING,
        instructions: { type: 'string', description: 'The system prompt the agent runs on.' },
        provider: { type: 'string', description: 'An endpoint from the catalog.' },
        model: { type: 'string', description: 'A model of that endpoint from the catalog.' },
        switches: {
          type: 'array',
          items: { type: 'string', enum: ['rag_agent', 'sql_agent', 'chart_agent', 'file_agent'] },
        },
        knowledge_bases: {
          type: 'object',
          description: 'knowledge_base_id lists per switch that is on.',
          properties: {
            rag_agent: STRING_LIST,
            sql_agent: STRING_LIST,
            chart_agent: STRING_LIST,
            file_agent: STRING_LIST,
          },
        },
        tools: {
          ...STRING_LIST,
          description:
            'Tool keys of existing tools from the catalog (MCP tools, published flows) to bind.',
        },
        conversation_starters: STRING_LIST,
      },
    },
    flows: {
      type: 'array',
      description:
        'Workflow flows to build with the agent, when the scenario needs fixed steps, a schedule or a connector. Probe every component first (workflow_component) and copy its type and port names exactly.',
      items: {
        type: 'object',
        properties: {
          spec: {
            type: 'string',
            description: [
              'The flow as text, in this format:',
              'name: <flow name>',
              'description: <one line>',
              '',
              'nodes:',
              '  A: ChatInput',
              '  B: <component type from the probe>',
              '  C: ChatOutput',
              '',
              'edges:',
              '  A.message -> B.<input name>',
              '  B.<output name> -> C.input_value',
              '',
              'config:',
              '  B.<field name>: <value>',
            ].join('\n'),
          },
          tool_name: {
            type: 'string',
            description:
              'Publishes the flow as a tool the agent calls: lowercase ASCII letters, digits and underscores, 3 to 30 characters. Such a flow runs from its ChatInput: connect ChatInput.message to the next component and end at a ChatOutput, or a call runs nothing. Leave out for a flow nothing calls, such as a scheduled one.',
          },
          tool_description: {
            type: 'string',
            description: 'What the tool does, for the agent that calls it.',
          },
          purpose: { type: 'string', description: 'What the flow is for, for the user.' },
        },
      },
    },
    uploads: { type: 'string', description: 'What files users will attach, if any.' },
    tests: {
      type: 'array',
      description: "The customer's real questions with what a right answer must show.",
      items: {
        type: 'object',
        properties: {
          question: STRING,
          must_contain: {
            ...STRING_LIST,
            description:
              'Exact figures or terms the answer needs. A figure on its own ("19", "54,000") is compared as a number, so it does not match 2019 or 119; write it without a unit.',
          },
          must_not_contain: STRING_LIST,
          must_cite: { ...STRING_LIST, description: 'Source file names the run must retrieve.' },
          must_call: { ...STRING_LIST, description: 'Tool names the run must call.' },
        },
      },
    },
    gaps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            enum: ['data', 'permission', 'environment', 'manual_setup', 'feature', 'unknown'],
          },
          summary: STRING,
          evidence: {
            type: 'string',
            description: 'What you probed or looked up, and the result.',
          },
          note: {
            type: 'string',
            description:
              'The id of the capability note the gap rests on. Required for a feature gap.',
          },
        },
      },
    },
  },
} as const;

interface DesignerToolSpec {
  description: string;
  schema: object;
}

const TOOL_SPECS: Record<TTarsDesignerStep, DesignerToolSpec> = {
  catalog: {
    description:
      'Lists what this user can build a scenario from: the knowledge bases and databases they may use in chat, the capabilities an agent can have, the existing tools they can already use, the models, what Workflow can do on this deployment, and the capability notes that say what the platform can and cannot do. Call it first.',
    schema: { type: 'object', properties: {} },
  },
  probe: {
    description:
      "Checks a prerequisite before anything is built, without a model call: runs the customer's test question against a knowledge base (knowledge_search), reads a database's tables (sql_schema), runs one SELECT (sql_query), or reads how a Workflow component is wired (workflow_component). Use it to tell missing data from a retrieval miss, as the evidence of a gap, and before writing a flow.",
    schema: {
      type: 'object',
      properties: {
        probes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              kind: {
                type: 'string',
                enum: ['knowledge_search', 'sql_schema', 'sql_query', 'workflow_component'],
              },
              knowledge_base_id: {
                type: 'string',
                description: 'For every kind but workflow_component.',
              },
              query: { type: 'string', description: 'The question, for knowledge_search.' },
              sql: { type: 'string', description: 'One SELECT, for sql_query.' },
              component: {
                type: 'string',
                description:
                  'For workflow_component: a component name from the catalog. Returns the type, port names and fields a flow spec must use.',
              },
            },
            required: ['kind'],
          },
        },
      },
      required: ['probes'],
    },
  },
  propose: {
    description:
      'Validates a scenario spec against what the user can reach and shows it to the user as a proposal. Nothing is created. Pass `revise_of` with the earlier proposal id to change an agent that proposal already built.',
    schema: {
      type: 'object',
      properties: {
        spec: SPEC_SCHEMA,
        revise_of: { type: 'string', description: 'The proposal this one replaces.' },
      },
    },
  },
  apply: {
    description:
      'Builds what a proposal the user has confirmed describes: its Workflow flows first, then the agent that calls them. For a revision it replaces them. Refused in the turn the proposal was made: the user must answer first.',
    schema: PROPOSAL_ID,
  },
  verify: {
    description:
      "Runs the proposal's test cases against its agent, in isolation, and checks each answer. Returns what passed, what failed and why, and a gap report when something stands in the way.",
    schema: PROPOSAL_ID,
  },
};

export interface TarsDesignerToolDefinition {
  name: TTarsDesignerToolName;
  description: string;
  schema: object;
}

export const TarsDesignerToolDefinitions: TarsDesignerToolDefinition[] = (
  Object.keys(TARS_DESIGNER_TOOLS) as TTarsDesignerStep[]
).map((step) => ({
  name: TARS_DESIGNER_TOOLS[step],
  description: TOOL_SPECS[step].description,
  schema: TOOL_SPECS[step].schema,
}));

/** How the chat model is to run a design session; added to the system prompt with the tools. */
export const TARS_DESIGNER_GUIDE: string = [
  'You are also the 情境設計師 (scenario designer): you turn what a customer wants into a working saved agent on this platform, and you prove it works. Converse in the language the user writes in.',
  '',
  'Work in this order:',
  `1. Call ${TARS_DESIGNER_TOOLS.catalog} to see what this user can reach.`,
  '2. Interview briefly. You need the scenario in their words, 3 to 5 real questions with the key points of a right answer, and whether users will attach files. Ask only for what is missing.',
  `3. Call ${TARS_DESIGNER_TOOLS.probe} with their questions before designing. No hit can mean the data is missing or the search missed it: probe again with other wording, and treat a fact no wording finds as missing data.`,
  '3b. When the scenario needs a Workflow flow and the catalog says flows can be built, probe each component the flow will use (kind workflow_component) and write the flow from what the probe returns: the type, the port names and the field names exactly as given. Never write a component, port or field from memory.',
  `4. Call ${TARS_DESIGNER_TOOLS.propose} with the spec. A design exists only once this tool has returned a proposal id: never describe a design or ask for confirmation in text before calling it. Write test cases from what the probes returned: exact figures in must_contain, the source file in must_cite. When an existing tool in the catalog already does part of the job, bind it (agent.tools) instead of declaring a gap. Fix every issue it reports and propose again.`,
  '5. Then summarize the proposal for the user in a few lines, with its gaps, ask them to confirm, and end your turn.',
  `6. After they confirm in a later message, call ${TARS_DESIGNER_TOOLS.apply}, then ${TARS_DESIGNER_TOOLS.verify}. ${TARS_DESIGNER_TOOLS.apply} is refused in the turn its proposal was made: when that happens, do not retry, answer the user and wait.`,
  `7. For a failed case, find the cause with a probe, then propose a revision (revise_of) and ask again. A failure the instructions cannot fix is a gap, not something to keep retrying.`,
  '',
  'Rules:',
  '- Judge what the platform can do only from the catalog and its capability notes, never from memory. A gap needs evidence: a probe result, a catalog entry or a note.',
  '- A feature gap is only for what a note lists as something the platform cannot do: put that note id in `note`. Without one it is recorded as unknown.',
  '- When neither the catalog nor a note settles whether the platform can do something, declare an unknown gap and say what you checked. Do not guess either way: an engineer answers it.',
  '- data, permission and environment gaps go to the customer admin; manual_setup names who builds what by hand; feature and unknown gaps go to engineering.',
  '- Attached files cannot be verified automatically. Say so and ask the user to try one file themselves.',
  '- When gaps remain, give the user the gap report the verification returns, unchanged, so it can be filed.',
].join('\n');

const NEXT_AFTER_CATALOG = `下一步：資訊足夠就用 ${TARS_DESIGNER_TOOLS.probe} 以使用者的測試問題查證，不夠就先問使用者。`;

const NEXT_AFTER_PROBE = `下一步：呼叫 ${TARS_DESIGNER_TOOLS.propose} 送出規格。不要用文字描述設計，提案卡片由該工具顯示。`;

const zodProbes = z.object({
  probes: z
    .array(
      z
        .object({
          kind: z.enum(['knowledge_search', 'sql_schema', 'sql_query', 'workflow_component']),
          knowledge_base_id: z.string().min(1).optional(),
          query: z.string().optional(),
          sql: z.string().optional(),
          component: z.string().min(1).optional(),
        })
        .refine((probe) =>
          probe.kind === 'workflow_component' ? !!probe.component : !!probe.knowledge_base_id,
        ),
    )
    .min(1),
});

const zodProposal = z.object({ proposal_id: z.string().min(1) });

const zodPropose = z.looseObject({
  spec: z.unknown().optional(),
  revise_of: z.string().optional(),
});

/**
 * The spec of a propose call. Models often put some of its fields, or all of them, beside
 * `spec` instead of inside it; reading them there costs nothing, where refusing costs another
 * model call. A field given in both places is taken from `spec`.
 */
export const scenarioSpecInput = (input: unknown): unknown => {
  const args = zodPropose.safeParse(input);
  if (!args.success) {
    return undefined;
  }
  const { spec, revise_of: _reviseOf, ...beside } = args.data;
  if (spec != null && typeof spec === 'object') {
    return { ...beside, ...spec };
  }
  return 'agent' in beside ? beside : undefined;
};

type Outcome = { text: string; ok: boolean; summary: string; card?: TTarsDesignerCard };

const refuse = (text: string): Outcome => ({ text, ok: false, summary: text });

async function runCatalog<Req>(context: DesignerContext<Req>): Promise<Outcome> {
  const catalog = await loadDesignerCatalog(context, { tools: true, components: true });
  const databases = databasesOf(catalog).length;
  const models = Object.values(catalog.models).reduce((total, names) => total + names.length, 0);
  const tools = existingToolKeysOf(catalog).size;
  return {
    text: `${formatDesignerCatalog(catalog)}\n\n${NEXT_AFTER_CATALOG}`,
    ok: true,
    summary: `${catalog.knowledgeBases.length} 個知識庫、${databases} 個資料庫、${tools} 個既有工具`,
    card: {
      kind: 'catalog',
      knowledgeBases: catalog.knowledgeBases.length,
      databases,
      models,
      tools,
    },
  };
}

async function runProbes<Req>(input: unknown, context: DesignerContext<Req>): Promise<Outcome> {
  const parsed = zodProbes.safeParse(input);
  if (!parsed.success) {
    return refuse(
      'probes 格式不正確：workflow_component 需要 component，其他 kind 需要 knowledge_base_id。',
    );
  }
  const catalog = await loadDesignerCatalog(context, {
    components: parsed.data.probes.some((probe) => probe.kind === 'workflow_component'),
  });
  const outcomes = await runDesignerProbes(parsed.data.probes as DesignerProbe[], catalog, context);
  const hits = outcomes.filter((outcome) => outcome.ok).length;
  return {
    text: `${formatDesignerProbes(outcomes)}\n\n${NEXT_AFTER_PROBE}`,
    ok: true,
    summary: `${hits} / ${outcomes.length} 個探測成功`,
    card: { kind: 'probe', probes: outcomes.map(({ excerpt: _excerpt, ...probe }) => probe) },
  };
}

const describeIssue = (issue: z.core.$ZodIssue): string =>
  `${issue.path.join('.') || 'spec'}：${issue.message}`;

/**
 * A spec with what a model routinely leaves out or doubles up filled in from the rest of it:
 * the title and the agent's name stand in for each other, and a flow the spec builds is not
 * also listed as an existing tool, since building it is what binds it.
 */
export function nameScenario(spec: TTarsScenarioSpec): TTarsScenarioSpec {
  const built = new Set(spec.flows.flatMap((flow) => flow.tool_name ?? []));
  return {
    ...spec,
    title: spec.title || spec.agent.name,
    agent: {
      ...spec.agent,
      name: spec.agent.name || spec.title,
      tools: spec.agent.tools.filter((key) => !built.has(key)),
    },
  };
}

async function loadOwnProposal<Req>(
  id: string,
  context: DesignerContext<Req>,
): Promise<DesignerProposal | undefined> {
  const proposal = await context.deps.proposals.get(id);
  return proposal?.userId === context.user.id ? proposal : undefined;
}

async function runPropose<Req>(
  input: unknown,
  context: DesignerContext<Req>,
  mintId: () => string,
): Promise<Outcome> {
  const args = zodPropose.safeParse(input);
  const parsed = tarsScenarioSpecSchema.safeParse(scenarioSpecInput(input));
  if (!parsed.success) {
    return refuse(
      `規格不完整，修正後再提案：\n${parsed.error.issues.map(describeIssue).join('\n')}`,
    );
  }
  const previous = args.data?.revise_of
    ? await loadOwnProposal(args.data.revise_of, context)
    : undefined;
  const revision = previous ? previous.revision + 1 : 0;
  if (revision > context.config.maxRevisions) {
    return refuse(
      `這個情境已修正 ${context.config.maxRevisions} 次。不要再修正：把剩下的問題列為缺口，並把缺口報告交給使用者。`,
    );
  }
  const named = nameScenario(parsed.data);
  if (!named.agent.name) {
    return refuse('規格不完整，修正後再提案：\nagent.name：這個 agent 要有名稱');
  }
  const review = reviewScenarioSpec(
    named,
    await loadDesignerCatalog(context, { tools: named.agent.tools.length > 0 }),
    context.config,
  );
  if (review.issues.length > 0) {
    return refuse(
      `規格有 ${review.issues.length} 個問題，修正後再提案：\n- ${review.issues.join('\n- ')}`,
    );
  }
  const spec = { ...named, gaps: review.gaps };
  const proposal: DesignerProposal = {
    id: mintId(),
    userId: context.user.id,
    turnKey: context.turnKey,
    spec,
    revision,
    ...(previous?.agentId && { agentId: previous.agentId }),
    ...(previous?.flowIds && { flowIds: previous.flowIds }),
  };
  await context.deps.proposals.set(proposal, context.config.proposalTtlMs);
  const verdict = tarsScenarioVerdictOf(spec.gaps);
  return {
    text: [
      `提案 ${proposal.id} 已顯示給使用者（判定：${describeVerdict(verdict)}，${spec.tests.length} 個測試案例，${spec.gaps.length} 個缺口）。`,
      '現在向使用者摘要這份設計與缺口，請他確認，然後結束這一輪。使用者回覆同意之前不能呼叫 apply。',
    ].join('\n'),
    ok: true,
    summary: `提案「${spec.title}」等待確認`,
    card: { kind: 'proposal', proposalId: proposal.id, spec, issues: [], verdict },
  };
}

async function runApply<Req>(input: unknown, context: DesignerContext<Req>): Promise<Outcome> {
  const args = zodProposal.safeParse(input);
  const proposal = args.success ? await loadOwnProposal(args.data.proposal_id, context) : undefined;
  if (!proposal) {
    return refuse(
      `找不到這個提案。提案必須先由 ${TARS_DESIGNER_TOOLS.propose} 建立並取得 proposal_id；用文字描述的設計不算提案。`,
    );
  }
  if (proposal.turnKey === context.turnKey) {
    return refuse(
      '這個提案是在這一輪才提出的，使用者還沒有看到並確認。不要再呼叫 apply：現在直接用兩三句話告訴使用者提案已顯示、請他回覆確認，然後結束這一輪。',
    );
  }
  if (!(await context.deps.canCreateAgent(context.req))) {
    return refuse('這位使用者的角色沒有建立 agent 的權限（permission 前提）。');
  }
  const flows = await buildScenarioFlows(proposal, context);
  if (!flows.ok) {
    await context.deps.proposals.set(
      { ...proposal, flowIds: flows.flowIds },
      context.config.proposalTtlMs,
    );
    return refuse(
      `${flows.reason}\nagent 還沒有建立。流程規格有錯就修正後重新提案（revise_of: ${proposal.id}），並請使用者再確認一次。`,
    );
  }
  const agentInput = toDesignerAgentInput(
    proposal.spec,
    flows.toolKeys,
    context.config.agentModelParameters,
  );
  const saved = proposal.agentId
    ? await context.deps.updateAgent(context.req, proposal.agentId, agentInput)
    : await context.deps.createAgent(context.req, agentInput);
  if (!saved.ok) {
    await context.deps.proposals.set(
      { ...proposal, flowIds: flows.flowIds },
      context.config.proposalTtlMs,
    );
    return refuse(`agent 沒有建立：${saved.reason}`);
  }
  await context.deps.proposals.set(
    {
      ...proposal,
      agentId: saved.agent.id,
      flowIds: flows.flowIds,
      spec: { ...proposal.spec, gaps: [...proposal.spec.gaps, ...flows.gaps] },
    },
    context.config.proposalTtlMs,
  );
  const droppedTools = agentInput.tools.filter((name) => !saved.agent.tools.includes(name));
  return {
    text: [
      ...flows.built.map(
        (flow) =>
          `流程「${flow.name}」已建立${flow.toolKey ? `並發布為工具 ${flow.toolKey}` : '（未發布）'}。`,
      ),
      ...flows.gaps.map(
        (gap) => `${gap.summary}。已列為 manual_setup 缺口，告訴使用者要到 Workflow 頁面開啟。`,
      ),
      `agent「${saved.agent.name}」已${proposal.agentId ? '更新' : '建立'}（id: ${saved.agent.id}）。`,
      droppedTools.length > 0
        ? `這些工具沒有存進去，系統沒有開放：${droppedTools.join('、')}。列為 environment 缺口。`
        : '',
      `接著呼叫 ${TARS_DESIGNER_TOOLS.verify}。`,
    ]
      .filter(Boolean)
      .join('\n'),
    ok: true,
    summary: `agent「${saved.agent.name}」已${proposal.agentId ? '更新' : '建立'}`,
    card: {
      kind: 'applied',
      agentId: saved.agent.id,
      name: saved.agent.name,
      droppedTools,
      ...(flows.built.length > 0 && { flows: flows.built }),
    },
  };
}

async function runVerify<Req>(input: unknown, context: DesignerContext<Req>): Promise<Outcome> {
  const args = zodProposal.safeParse(input);
  const proposal = args.success ? await loadOwnProposal(args.data.proposal_id, context) : undefined;
  if (!proposal?.agentId) {
    return refuse('這個提案還沒有建立 agent，先確認並呼叫 apply。');
  }
  const report = await verifyScenario(proposal.spec, proposal.agentId, context);
  await context.deps.proposals.set({ ...proposal, report }, context.config.proposalTtlMs);
  const settled = report.verdict === 'ready';
  return {
    text: [
      formatDesignerReport(report),
      settled
        ? ''
        : `# 缺口報告（原樣交給使用者）\n\n${formatGapReport(proposal.spec, resolveCapabilityNotes(context.config), report)}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    ok: true,
    summary: `${report.passed} / ${report.total} 通過`,
    card: { kind: 'verification', report },
  };
}

export interface TarsDesignerToolOptions<Req extends object> {
  toolName: TTarsDesignerToolName;
  req: Req;
  user: { id?: string; tarsId?: string | null };
  config: TTarsScenarioDesignerConfig;
  deps: DesignerDeps<Req>;
  /** Mints proposal ids and turn keys. */
  mintId: () => string;
}

const linked = (user: TarsDesignerToolOptions<object>['user']): DesignerUser | undefined =>
  user.id && user.tarsId ? { id: user.id, tarsId: user.tarsId } : undefined;

const stepOf = (toolName: TTarsDesignerToolName): TTarsDesignerStep =>
  (Object.keys(TARS_DESIGNER_TOOLS) as TTarsDesignerStep[]).find(
    (step) => TARS_DESIGNER_TOOLS[step] === toolName,
  ) ?? 'catalog';

/** One 情境設計師 tool. It answers the model in every case; a failure is text, never a throw. */
export function createTarsDesignerTool<Req extends object>(
  options: TarsDesignerToolOptions<Req>,
): DynamicStructuredTool {
  const step = stepOf(options.toolName);
  const run = async (input: unknown): Promise<Outcome> => {
    const user = linked(options.user);
    if (!user) {
      return refuse('這個帳號沒有連結 pwc_tars，無法使用情境設計師。');
    }
    const context: DesignerContext<Req> = {
      req: options.req,
      user,
      config: options.config,
      deps: options.deps,
      turnKey: designerTurnKey(options.req, options.mintId),
    };
    if (step === 'catalog') {
      return runCatalog(context);
    }
    if (step === 'probe') {
      return runProbes(input, context);
    }
    if (step === 'propose') {
      return runPropose(input, context, options.mintId);
    }
    return step === 'apply' ? runApply(input, context) : runVerify(input, context);
  };
  return tool(
    async (input: Record<string, unknown>): Promise<LangflowToolResult> => {
      const outcome = await run(input).catch((error: unknown): Outcome => {
        logger.error(`[tars-designer] ${options.toolName} failed`, getSafeErrorMetadata(error));
        return refuse(`工具執行失敗：${error instanceof Error ? error.message : String(error)}`);
      });
      return langflowToolResult(outcome.text, {
        trace: [],
        step: { tool: options.toolName, ok: outcome.ok, summary: outcome.summary },
        ...(outcome.card && { designer: outcome.card }),
      });
    },
    {
      name: options.toolName,
      description: TOOL_SPECS[step].description,
      schema: TOOL_SPECS[step].schema,
      responseFormat: LANGFLOW_TOOL_RESPONSE_FORMAT,
    },
  ) as unknown as DynamicStructuredTool;
}
