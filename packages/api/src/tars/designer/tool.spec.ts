import {
  Tools,
  TARS_DESIGNER_TOOLS,
  tarsScenarioDesignerConfigSchema,
} from 'librechat-data-provider';
import type { TTarsDesignerCard, TTarsDesignerToolName } from 'librechat-data-provider';
import type {
  DesignerRun,
  DesignerDeps,
  DesignerProposal,
  DesignerFlowInput,
  DesignerAgentInput,
  DesignerToolServer,
} from './types';
import { createTarsDesignerTool, scenarioSpecInput } from './tool';
import { createDesignerProposalStore } from './store';
import { WorkflowBuildError } from './workflow';

type Req = { turn: number };

const HR = 'kb-hr';

const spec = {
  title: '人資規章助手',
  request: '員工自己問核薪問題',
  understanding: '以人資知識庫回答並附出處',
  agent: {
    name: '人資規章助手',
    instructions: '先檢索再回答',
    provider: 'vLLM',
    model: 'Qwen',
    switches: ['rag_agent'],
    knowledge_bases: { rag_agent: [HR] },
  },
  tests: [
    { question: 'L3-B 中位數？', must_contain: ['54000'], must_cite: ['核薪辦法'] },
    { question: '報銷期限？', must_contain: ['7個工作日'] },
  ],
};

const ERP: DesignerToolServer = {
  name: 'tars_erp',
  title: 'ERP',
  workflow: false,
  tools: [{ key: 'get_order_mcp_tars_erp', name: 'get_order', description: '查訂單' }],
};

const PROJECT = 'aaaaaaaa-0000-4000-8000-000000000001';

/** The server a project's published flows appear under, once this backend has registered it. */
const projectServer = (keys: string[]): DesignerToolServer => ({
  name: 'workflow_aaaaaaaa',
  title: '我的專案',
  workflow: true,
  tools: keys.map((key) => ({ key, name: key, description: '' })),
});

function setup(
  runs: DesignerRun[],
  overrides: Partial<DesignerDeps<Req>> = {},
  settings: object = {},
) {
  const cache = new Map<string, unknown>();
  const builds: DesignerFlowInput[] = [];
  const slept: number[] = [];
  const created: DesignerAgentInput[] = [];
  const updated: { agentId: string; input: DesignerAgentInput }[] = [];
  const asked: string[] = [];
  const deps: DesignerDeps<Req> = {
    listKnowledgeBases: async () => [{ id: HR, name: '人資知識庫', description: null }],
    runBuiltin: async () => {
      throw new Error('not probed here');
    },
    listModels: async () => ({ vLLM: ['Qwen'] }),
    listTools: async () => [
      ERP,
      projectServer(
        builds.flatMap((flow) => (flow.toolName ? [`${flow.toolName}_mcp_workflow_aaaaaaaa`] : [])),
      ),
    ],
    listWorkflowComponents: async () => [
      { category: 'triggers', name: 'Schedule Trigger', type: 'ScheduleTrigger' },
      { category: 'tars', name: 'TARS Tool', type: 'ext:tars:TarsToolComponent@extra' },
    ],
    buildFlow: async (_tarsId, flow) => {
      builds.push(flow);
      return {
        flowId: flow.flowId ?? `flow-${builds.length}`,
        name: `流程 ${builds.length}`,
        projectId: PROJECT,
        toolName: flow.toolName ?? null,
        triggers: [],
      };
    },
    describeComponents: async (_tarsId, types) =>
      Object.fromEntries(
        types.map((type) => [
          type,
          {
            type,
            outputs: [{ name: 'content', types: ['Message'] }],
            inputs: [],
            fields: [{ name: 'tool_name', type: 'str' }],
          },
        ]),
      ),
    sleep: async (ms) => {
      slept.push(ms);
    },
    canCreateAgent: async () => true,
    createAgent: async (_req, input) => {
      created.push(input);
      return { ok: true, agent: { id: 'agent_1', name: input.name, tools: input.tools } };
    },
    updateAgent: async (_req, agentId, input) => {
      updated.push({ agentId, input });
      return { ok: true, agent: { id: agentId, name: input.name, tools: input.tools } };
    },
    runAgent: async (_req, input) => {
      asked.push(input.text);
      return runs[asked.length - 1];
    },
    proposals: createDesignerProposalStore({
      get: async (key) => cache.get(key),
      set: async (key, value) => cache.set(key, value),
    }),
    ...overrides,
  };
  let minted = 0;
  const call = async (req: Req, step: keyof typeof TARS_DESIGNER_TOOLS, input: object) => {
    const tool = createTarsDesignerTool({
      toolName: TARS_DESIGNER_TOOLS[step] as TTarsDesignerToolName,
      req,
      user: { id: 'user-1', tarsId: 'tars-1' },
      config: tarsScenarioDesignerConfigSchema.parse({ enabled: true, ...settings }),
      deps,
      mintId: () => `id-${++minted}`,
    });
    const message = await tool.invoke({
      id: 'call-1',
      name: tool.name,
      args: input,
      type: 'tool_call',
    });
    const artifact = message.artifact?.[Tools.tars_trace];
    return {
      text: String(message.content),
      ok: artifact?.step?.ok as boolean,
      card: artifact?.designer as TTarsDesignerCard | undefined,
    };
  };
  const stored = (id: string) => cache.get(id) as DesignerProposal;
  return { call, created, updated, asked, stored, builds, slept };
}

const proposalIdOf = (card: TTarsDesignerCard | undefined): string => {
  if (card?.kind !== 'proposal') {
    throw new Error('expected a proposal card');
  }
  return card.proposalId;
};

const { name: _agentName, ...unnamed } = spec.agent;

const passing: DesignerRun = {
  ok: true,
  text: '中位數為 54,000 元',
  toolCalls: [{ name: 'tars_knowledge_search', args: '{}', output: '' }],
  sources: ['XX科技核薪辦法.docx'],
};

describe('情境設計師 tools', () => {
  it('refuses to build a proposal in the turn that proposed it, then builds it in the next', async () => {
    const { call, created, stored } = setup([]);
    const turn = { turn: 1 };
    const proposal_id = proposalIdOf((await call(turn, 'propose', { spec })).card);

    const sameTurn = await call(turn, 'apply', { proposal_id });
    expect(sameTurn.ok).toBe(false);
    expect(created).toEqual([]);

    const nextTurn = await call({ turn: 2 }, 'apply', { proposal_id });
    expect(nextTurn.card).toEqual({
      kind: 'applied',
      agentId: 'agent_1',
      name: '人資規章助手',
      droppedTools: [],
    });
    expect(created[0]).toMatchObject({
      tools: ['tars_knowledge_search'],
      tars_knowledge_bases: { rag_agent: [HR] },
    });
    expect(stored(proposal_id).agentId).toBe('agent_1');
  });

  it('starts the agents it builds on the model parameters the deployment sets, and on none otherwise', async () => {
    const plain = setup([]);
    const first = proposalIdOf((await plain.call({ turn: 1 }, 'propose', { spec })).card);
    await plain.call({ turn: 2 }, 'apply', { proposal_id: first });

    const frugal = setup([], {}, { agentModelParameters: { thinkingLevel: 'minimal' } });
    const second = proposalIdOf((await frugal.call({ turn: 1 }, 'propose', { spec })).card);
    await frugal.call({ turn: 2 }, 'apply', { proposal_id: second });

    expect(plain.created[0]).not.toHaveProperty('model_parameters');
    expect(frugal.created[0].model_parameters).toEqual({ thinkingLevel: 'minimal' });
  });

  it('titles a proposal that names no title after its agent', async () => {
    const { call } = setup([]);
    const { title: _title, request: _request, ...untitled } = spec;

    const { ok, card } = await call({ turn: 1 }, 'propose', { spec: untitled });

    expect(ok).toBe(true);
    expect(card?.kind === 'proposal' && card.spec.title).toBe('人資規章助手');
  });

  it('names an agent after the scenario, and takes a flow it builds off the existing tools', async () => {
    const { call } = setup([], {}, { flows: { enabled: true } });
    const flow = {
      spec: 'name: 查訂單\n\nnodes:\n  A: ChatInput\n  B: ChatOutput\n\nedges:\n  A.message -> B.input_value\n',
      tool_name: 'lookup_order',
    };
    const loose = {
      ...spec,
      agent: { ...unnamed, tools: ['lookup_order', 'get_order_mcp_tars_erp'] },
      flows: [flow],
    };

    const { ok, card } = await call({ turn: 1 }, 'propose', { spec: loose });

    expect(ok).toBe(true);
    expect(card?.kind === 'proposal' && card.spec.agent).toMatchObject({
      name: '人資規章助手',
      tools: ['get_order_mcp_tars_erp'],
    });
  });

  it('asks for a name when a spec gives neither a title nor an agent name', async () => {
    const { call } = setup([]);
    const { title: _title, ...untitled } = spec;
    const nameless = { ...untitled, agent: unnamed };

    const result = await call({ turn: 1 }, 'propose', { spec: nameless });

    expect(result.ok).toBe(false);
    expect(result.text).toContain('agent.name');
  });

  it('reads the fields of a spec wherever the model put them', () => {
    const { tests, title, ...rest } = spec;

    expect(scenarioSpecInput({ spec })).toEqual(spec);
    expect(scenarioSpecInput({ ...spec, revise_of: 'id-1' })).toEqual(spec);
    expect(scenarioSpecInput({ spec: rest, tests, title, revise_of: 'id-1' })).toEqual(spec);
    expect(
      scenarioSpecInput({ spec: { ...spec, title: 'inside' }, title: 'beside' }),
    ).toMatchObject({
      title: 'inside',
    });
    expect(scenarioSpecInput({ revise_of: 'id-1' })).toBeUndefined();
  });

  it('stores no proposal for a spec the user could not run', async () => {
    const { call } = setup([]);
    const wrongModel = { ...spec, agent: { ...spec.agent, model: 'gpt-9' } };
    const result = await call({ turn: 1 }, 'propose', { spec: wrongModel });
    expect(result.ok).toBe(false);
    expect(result.card).toBeUndefined();
    expect(result.text).toContain('gpt-9');
  });

  it('reports a knowledge base off the chat list as a permission gap, with the proposal', async () => {
    const { call } = setup([]);
    const offList = { ...spec, agent: { ...spec.agent, knowledge_bases: { rag_agent: ['kb-x'] } } };
    const { card } = await call({ turn: 1 }, 'propose', { spec: offList });
    expect(card?.kind === 'proposal' && card.verdict).toBe('missing_prerequisite');
    expect(card?.kind === 'proposal' && card.spec.gaps.map((gap) => gap.kind)).toEqual([
      'permission',
    ]);
  });

  it('another user cannot build or verify a proposal that is not theirs', async () => {
    const { call, created, stored } = setup([]);
    const proposal_id = proposalIdOf((await call({ turn: 1 }, 'propose', { spec })).card);
    Object.assign(stored(proposal_id), { userId: 'someone-else' });
    expect((await call({ turn: 2 }, 'apply', { proposal_id })).ok).toBe(false);
    expect(created).toEqual([]);
  });

  it('verifies every case against the built agent and counts what passed', async () => {
    const wrongSource: DesignerRun = { ...passing, text: '7 個工作日', sources: [] };
    const { call, asked } = setup([passing, wrongSource]);
    const proposal_id = proposalIdOf((await call({ turn: 1 }, 'propose', { spec })).card);
    const secondTurn = { turn: 2 };
    await call(secondTurn, 'apply', { proposal_id });
    const { card, text } = await call(secondTurn, 'verify', { proposal_id });

    expect(asked).toEqual(['L3-B 中位數？', '報銷期限？']);
    expect(card?.kind === 'verification' && card.report).toMatchObject({
      agentId: 'agent_1',
      passed: 2,
      total: 2,
      verdict: 'ready',
    });
    expect(text).not.toContain('缺口報告');
  });

  it('calls a design with no known gap unverified until its test cases have run', async () => {
    const { call } = setup([]);
    const { card, text } = await call({ turn: 1 }, 'propose', { spec });
    expect(card?.kind === 'proposal' && card.verdict).toBe('unverified');
    expect(text).toContain('尚未驗證');
  });

  it('never calls a design ready while a test case fails, even with no gap declared', async () => {
    const wrongAnswer: DesignerRun = { ...passing, text: '中位數是 50,000 元' };
    const { call } = setup([wrongAnswer, { ...passing, text: '7 個工作日' }]);
    const proposal_id = proposalIdOf((await call({ turn: 1 }, 'propose', { spec })).card);
    const secondTurn = { turn: 2 };
    await call(secondTurn, 'apply', { proposal_id });
    const { card, text } = await call(secondTurn, 'verify', { proposal_id });

    expect(card?.kind === 'verification' && card.report).toMatchObject({
      passed: 1,
      total: 2,
      verdict: 'failed',
      gaps: [],
    });
    expect(text).toContain('驗證未通過');
    expect(text).toContain('缺口報告');
    expect(text).toContain('L3-B 中位數？');
  });

  it('refuses a test case that would pass whatever the agent answers', async () => {
    const { call } = setup([]);
    const unchecked = { ...spec, tests: [{ question: '目前有幾筆逾期訂單？' }] };
    const result = await call({ turn: 1 }, 'propose', { spec: unchecked });
    expect(result.ok).toBe(false);
    expect(result.card).toBeUndefined();
    expect(result.text).toContain('沒有任何判定條件');
  });

  it('lists the existing tools, what Workflow can do and the capability notes', async () => {
    const { call } = setup([]);
    const { text, card } = await call({ turn: 1 }, 'catalog', {});
    expect(text).toContain('get_order_mcp_tars_erp');
    expect(text).toContain('Schedule Trigger');
    expect(text).toContain('[schedule-identity]');
    expect(text).toContain('流程要有人手動建立');
    expect(card).toMatchObject({ kind: 'catalog', tools: 1 });
  });

  it('still answers with the catalog when the existing tools cannot be read', async () => {
    const { call } = setup([], {
      listTools: async () => {
        throw new Error('mcp down');
      },
      listWorkflowComponents: async () => undefined,
    });
    const { text, ok } = await call({ turn: 1 }, 'catalog', {});
    expect(ok).toBe(true);
    expect(text).toContain('人資知識庫');
    expect(text).toContain('這次讀不到');
    expect(text).toContain('讀不到 Workflow 的元件清單');
  });

  it('holds a missing feature the model only believes in to be a question for an engineer', async () => {
    const { call } = setup([]);
    const believed = {
      ...spec,
      gaps: [{ kind: 'feature', summary: '無法每天自動寄信', evidence: '目錄沒有寄信工具' }],
    };
    const { card, text } = await call({ turn: 1 }, 'propose', { spec: believed });
    expect(card?.kind === 'proposal' && card.verdict).toBe('needs_review');
    expect(card?.kind === 'proposal' && card.spec.gaps).toMatchObject([{ kind: 'unknown' }]);
    expect(text).toContain('需工程師確認');
  });

  it('accepts a missing feature that a capability note establishes', async () => {
    const { call } = setup([]);
    const established = {
      ...spec,
      gaps: [
        {
          kind: 'feature',
          summary: '排程流程查不了資料庫',
          evidence: '能力說明 schedule-identity',
          note: 'schedule-identity',
        },
      ],
    };
    const { card } = await call({ turn: 1 }, 'propose', { spec: established });
    expect(card?.kind === 'proposal' && card.verdict).toBe('missing_feature');
    expect(card?.kind === 'proposal' && card.spec.gaps).toMatchObject([
      { kind: 'feature', note: 'schedule-identity' },
    ]);
  });

  it('does not take a note that says the platform can do something as proof that it cannot', async () => {
    const { call } = setup([]);
    const misused = {
      ...spec,
      gaps: [{ kind: 'feature', summary: '不能排程', evidence: '猜的', note: 'workflow-schedule' }],
    };
    const { card } = await call({ turn: 1 }, 'propose', { spec: misused });
    expect(card?.kind === 'proposal' && card.verdict).toBe('needs_review');
  });

  it('binds an existing tool from the catalog and refuses one that is not there', async () => {
    const { call, created } = setup([]);
    const invented = { ...spec, agent: { ...spec.agent, tools: ['send_mail_mcp_outlook'] } };
    const refused = await call({ turn: 1 }, 'propose', { spec: invented });
    expect(refused.ok).toBe(false);
    expect(refused.text).toContain('send_mail_mcp_outlook');

    const bound = { ...spec, agent: { ...spec.agent, tools: ['get_order_mcp_tars_erp'] } };
    const proposal_id = proposalIdOf((await call({ turn: 2 }, 'propose', { spec: bound })).card);
    await call({ turn: 3 }, 'apply', { proposal_id });
    expect(created[0].tools).toEqual(['tars_knowledge_search', 'get_order_mcp_tars_erp']);
  });

  it('says in the gap report who each gap goes to and where its note was established', async () => {
    const { call } = setup([passing, { ...passing, text: '7 個工作日' }]);
    const gapped = {
      ...spec,
      gaps: [
        { kind: 'feature', summary: '排程查庫', evidence: '能力說明', note: 'schedule-identity' },
        { kind: 'unknown', summary: '能否主動推播', evidence: '目錄與能力說明都沒提到' },
        { kind: 'manual_setup', summary: '建立寄信流程', evidence: 'microsoft 元件' },
      ],
    };
    const proposal_id = proposalIdOf((await call({ turn: 1 }, 'propose', { spec: gapped })).card);
    const secondTurn = { turn: 2 };
    await call(secondTurn, 'apply', { proposal_id });
    const { text, card } = await call(secondTurn, 'verify', { proposal_id });

    expect(card?.kind === 'verification' && card.report.verdict).toBe('missing_feature');
    expect(text).toContain('交給：工程團隊（新增功能）');
    expect(text).toContain('交給：工程師（確認平台做不做得到）');
    expect(text).toContain('交給：客戶端管理員');
    expect(text).toContain('dispatcher.py');
  });

  it('stops at a run a retry cannot fix and hands back a gap report', async () => {
    const refused: DesignerRun = {
      ...passing,
      ok: false,
      text: '',
      status: 402,
      error: 'credits depleted',
    };
    const { call, asked } = setup([refused, passing]);
    const proposal_id = proposalIdOf((await call({ turn: 1 }, 'propose', { spec })).card);
    await call({ turn: 2 }, 'apply', { proposal_id });
    const { card, text } = await call({ turn: 2 }, 'verify', { proposal_id });

    expect(asked).toEqual(['L3-B 中位數？']);
    expect(card?.kind === 'verification' && card.report).toMatchObject({
      passed: 0,
      total: 2,
      verdict: 'missing_prerequisite',
    });
    expect(text).toContain('缺口報告');
    expect(text).toContain('credits depleted');
  });

  it('a revision updates the agent the first proposal built, after its own confirmation', async () => {
    const { call, created, updated } = setup([]);
    const first = proposalIdOf((await call({ turn: 1 }, 'propose', { spec })).card);
    const secondTurn = { turn: 2 };
    await call(secondTurn, 'apply', { proposal_id: first });
    const revised = { ...spec, agent: { ...spec.agent, instructions: '未指明廠區時兩邊都檢索' } };
    const second = proposalIdOf(
      (await call(secondTurn, 'propose', { spec: revised, revise_of: first })).card,
    );
    expect((await call(secondTurn, 'apply', { proposal_id: second })).ok).toBe(false);
    await call({ turn: 3 }, 'apply', { proposal_id: second });

    expect(created).toHaveLength(1);
    expect(updated).toEqual([
      {
        agentId: 'agent_1',
        input: expect.objectContaining({ instructions: '未指明廠區時兩邊都檢索' }),
      },
    ]);
  });

  it('an account not linked to pwc_tars gets a refusal from every tool', async () => {
    const { call } = setup([]);
    const unlinked = createTarsDesignerTool({
      toolName: TARS_DESIGNER_TOOLS.catalog,
      req: { turn: 1 },
      user: { id: 'user-1', tarsId: null },
      config: tarsScenarioDesignerConfigSchema.parse({ enabled: true }),
      deps: {} as DesignerDeps<Req>,
      mintId: () => 'x',
    });
    const message = await unlinked.invoke({
      id: 'c',
      name: unlinked.name,
      args: {},
      type: 'tool_call',
    });
    expect(message.artifact?.[Tools.tars_trace]?.step?.ok).toBe(false);
    expect(call).toBeDefined();
  });

  describe('Workflow flows', () => {
    const building = { flows: { enabled: true } };
    const FLOW = {
      spec: 'name: 查訂單\n\nnodes:\n  A: ChatInput\n  B: ChatOutput\n\nedges:\n  A.message -> B.input_value\n',
      tool_name: 'lookup_order',
      purpose: '查訂單狀態',
    };
    const withFlow = { ...spec, flows: [FLOW] };
    const KEY = 'lookup_order_mcp_workflow_aaaaaaaa';

    it('reports a scenario with a flow as something to fix where flows are built by hand', async () => {
      const { call, builds } = setup([]);
      const result = await call({ turn: 1 }, 'propose', { spec: withFlow });
      expect(result.ok).toBe(false);
      expect(result.text).toContain('沒有開啟流程建立');
      expect(builds).toEqual([]);
    });

    it('tells the model flows can be built, and how a component is wired', async () => {
      const { call } = setup([], {}, building);
      const catalog = await call({ turn: 1 }, 'catalog', {});
      expect(catalog.text).toContain('spec.flows');
      expect(catalog.text).toContain('[schedule-owner-identity]');
      expect(catalog.text).not.toContain('[schedule-identity]');

      const probes = [
        { kind: 'workflow_component', component: 'tars tool' },
        { kind: 'workflow_component', component: 'No Such Component' },
      ];
      const { text, card } = await call({ turn: 1 }, 'probe', { probes });
      expect(text).toContain('ext:tars:TarsToolComponent@extra');
      expect(text).toContain('content（Message）');
      expect(card?.kind === 'probe' && card.probes.map((probe) => probe.ok)).toEqual([true, false]);
    });

    it('does not describe components where the designer cannot build with them', async () => {
      const { call } = setup([]);
      const probes = [{ kind: 'workflow_component', component: 'TARS Tool' }];
      const { card } = await call({ turn: 1 }, 'probe', { probes });
      expect(card?.kind === 'probe' && card.probes[0].ok).toBe(false);
    });

    it('builds the flow first, then the agent that calls it', async () => {
      const { call, builds, created, stored } = setup([], {}, building);
      const proposal_id = proposalIdOf(
        (await call({ turn: 1 }, 'propose', { spec: withFlow })).card,
      );
      expect(builds).toEqual([]);

      const { card, text } = await call({ turn: 2 }, 'apply', { proposal_id });

      expect(builds).toEqual([
        {
          spec: FLOW.spec,
          toolName: 'lookup_order',
          toolDescription: '查訂單狀態',
          flowId: undefined,
        },
      ]);
      expect(created[0].tools).toEqual(['tars_knowledge_search', KEY]);
      expect(card).toMatchObject({
        kind: 'applied',
        flows: [{ flowId: 'flow-1', toolKey: KEY, pendingTriggers: [] }],
      });
      expect(text).toContain(KEY);
      expect(stored(proposal_id).flowIds).toEqual({ lookup_order: 'flow-1' });
    });

    it("waits for a newly published flow to show up among the user's tools", async () => {
      let listings = 0;
      const { call, created, slept } = setup(
        [],
        { listTools: async () => (++listings < 3 ? [ERP] : [ERP, projectServer([KEY])]) },
        building,
      );
      const proposal_id = proposalIdOf(
        (await call({ turn: 1 }, 'propose', { spec: withFlow })).card,
      );
      listings = 0;

      const result = await call({ turn: 2 }, 'apply', { proposal_id });

      expect(result.ok).toBe(true);
      expect(slept).toHaveLength(2);
      expect(created[0].tools).toContain(KEY);
    });

    it('builds no agent on a flow it could not bind, and replaces that flow on the next try', async () => {
      let registered = false;
      const { call, created, builds, stored } = setup(
        [],
        { listTools: async () => (registered ? [ERP, projectServer([KEY])] : [ERP]) },
        { flows: { enabled: true, registerTimeoutMs: 0 } },
      );
      const proposal_id = proposalIdOf(
        (await call({ turn: 1 }, 'propose', { spec: withFlow })).card,
      );

      const first = await call({ turn: 2 }, 'apply', { proposal_id });
      expect(first.ok).toBe(false);
      expect(first.text).toContain('還沒有出現在這位使用者的工具清單');
      expect(created).toEqual([]);
      expect(stored(proposal_id).flowIds).toEqual({ lookup_order: 'flow-1' });

      registered = true;
      const second = await call({ turn: 2 }, 'apply', { proposal_id });
      expect(second.ok).toBe(true);
      expect(builds.map((flow) => flow.flowId)).toEqual([undefined, 'flow-1']);
      expect(created).toHaveLength(1);
    });

    it('hands back what Langflow said of a flow it would not build', async () => {
      const { call, created } = setup(
        [],
        {
          buildFlow: async () => {
            throw new WorkflowBuildError('Unknown component: OutlookSendMail', 400, 'build_failed');
          },
        },
        building,
      );
      const proposal_id = proposalIdOf(
        (await call({ turn: 1 }, 'propose', { spec: withFlow })).card,
      );

      const result = await call({ turn: 2 }, 'apply', { proposal_id });

      expect(result.ok).toBe(false);
      expect(result.text).toContain('Unknown component: OutlookSendMail');
      expect(result.text).toContain(`revise_of: ${proposal_id}`);
      expect(created).toEqual([]);
    });

    it('replaces the flow an earlier proposal built when the scenario is revised', async () => {
      const { call, builds, updated } = setup([], {}, building);
      const first = proposalIdOf((await call({ turn: 1 }, 'propose', { spec: withFlow })).card);
      await call({ turn: 2 }, 'apply', { proposal_id: first });
      const revised = { ...withFlow, flows: [{ ...FLOW, purpose: '查訂單與出貨' }] };
      const second = proposalIdOf(
        (await call({ turn: 3 }, 'propose', { spec: revised, revise_of: first })).card,
      );

      await call({ turn: 4 }, 'apply', { proposal_id: second });

      expect(builds.map((flow) => flow.flowId)).toEqual([undefined, 'flow-1']);
      expect(updated).toMatchObject([
        { agentId: 'agent_1', input: { tools: expect.arrayContaining([KEY]) } },
      ]);
    });

    it('leaves a trigger for the user to turn on, and says the design is not finished until they do', async () => {
      const scheduled = {
        ...spec,
        flows: [{ spec: 'name: 每日彙整\n\nnodes:\n  A: ScheduleTrigger\n' }],
      };
      const { call } = setup(
        [passing, { ...passing, text: '7 個工作日' }],
        {
          buildFlow: async () => ({
            flowId: 'flow-9',
            name: '每日彙整',
            projectId: PROJECT,
            toolName: null,
            triggers: [{ name: 'Schedule every day', kind: 'schedule', state: 'pending' }],
          }),
        },
        building,
      );
      const proposal_id = proposalIdOf(
        (await call({ turn: 1 }, 'propose', { spec: scheduled })).card,
      );
      const secondTurn = { turn: 2 };

      const applied = await call(secondTurn, 'apply', { proposal_id });
      const verified = await call(secondTurn, 'verify', { proposal_id });

      expect(applied.card).toMatchObject({
        kind: 'applied',
        flows: [{ flowId: 'flow-9', pendingTriggers: ['Schedule every day'] }],
      });
      expect(verified.card?.kind === 'verification' && verified.card.report).toMatchObject({
        passed: 2,
        verdict: 'missing_prerequisite',
        gaps: [{ kind: 'manual_setup', note: 'workflow-schedule' }],
      });
      expect(verified.text).toContain('交給：客戶端管理員');
    });

    it('refuses a tool flow whose Chat Input feeds nothing, since a call to it would run nothing', async () => {
      const { call } = setup([], {}, building);
      const unfed = {
        ...FLOW,
        spec: 'name: 列檔案\n\nnodes:\n  A: ChatInput\n  T: Tool\n  B: ChatOutput\n\nedges:\n  T.content -> B.input_value\n\nconfig:\n  T.tool_name: read_knowledge_file\n',
      };
      const unanswered = {
        ...FLOW,
        spec: 'name: x\n\nnodes:\n  A: ChatInput\n  T: Tool\n\nedges:\n  A.message -> T.text\n',
      };

      const first = await call({ turn: 1 }, 'propose', { spec: { ...spec, flows: [unfed] } });
      const second = await call({ turn: 1 }, 'propose', { spec: { ...spec, flows: [unanswered] } });
      const scheduled = await call({ turn: 1 }, 'propose', {
        spec: { ...spec, flows: [{ spec: 'name: 每日\n\nnodes:\n  A: ScheduleTrigger\n' }] },
      });

      expect(first.ok).toBe(false);
      expect(first.text).toContain('必須有 ChatInput');
      expect(second.ok).toBe(false);
      expect(second.text).toContain('必須有 ChatOutput');
      expect(scheduled.ok).toBe(true);
    });

    it('refuses more flows than the deployment allows, and two with one tool name', async () => {
      const { call } = setup([], {}, { flows: { enabled: true, max: 1 } });
      const crowded = { ...spec, flows: [FLOW, FLOW] };
      const result = await call({ turn: 1 }, 'propose', { spec: crowded });
      expect(result.ok).toBe(false);
      expect(result.text).toContain('flows 最多 1 個');
      expect(result.text).toContain('「lookup_order」重複');
    });
  });
});
