import { ContentTypes, TARS_TRACE_EVENT } from 'librechat-data-provider';
import { createToolSearch, Providers, ToolSearchToolDefinition } from '@librechat/agents';
import type { TTarsToolMemorySettingsPayload } from 'librechat-data-provider';
import type { LCTool, LCToolRegistry } from '@librechat/agents';
import {
  addTarsToolMemoryContext,
  computeToolCatalogSummary,
  enforceTarsToolMemoryPolicy,
  getTarsToolMemoryAudit,
  getTarsToolMemoryMatchedSopIds,
  primeTarsToolRecommendation,
  resetTarsToolMemorySessionCache,
  resolveTarsToolMemoryDeferral,
  scheduleTarsToolMemoryLearn,
  synthesizeRecommendedDeferralOptions,
} from './toolMemory';
import {
  resolveTarsToolMemoryRuntimeConfig,
  saveTarsToolMemorySettings,
} from './toolMemorySettings';
import { createLocalToolSearch, prepareTurnContext } from '~/agents/turnContext/prepare';
import { createToolSearchDefinition } from '~/tools/classification';
import { applyDeferredToolLoading } from '~/agents/deferral';
import * as langflowClient from './langflow/client';
import { extractTarsTraceToolCalls } from './chat';
import { buildTarsMirrorTrace } from './trace';
import * as sysconfig from './sysconfig';
import * as client from './client';

function makeTools(count: number): LCTool[] {
  const list: LCTool[] = [];
  for (let i = 0; i < count; i += 1) {
    list.push({
      name: `tool_${String(i).padStart(2, '0')}`,
      description: `Sample tool ${i}`,
      parameters: { type: 'object', properties: { id: { type: 'string' } } },
    });
  }
  return list;
}

/** A request whose turn Tool Memory filtered (or only observed, in shadow mode). */
async function makeFilteredRequest(agentId: string, shadowMode = false): Promise<object> {
  jest
    .spyOn(sysconfig, 'getTarsSysConfigValue')
    .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));
  jest.spyOn(client, 'tarsFetch').mockResolvedValue({
    data: {
      enabled: true,
      needs_sync: false,
      is_substantive: true,
      mode: 'filtered',
      shadow_mode: shadowMode,
      recommended_tools: ['tool_00'],
      matched_sops: [],
      sop_context: '',
      unloaded_capability_map: '- #1: tool_01, tool_02',
    },
  });
  const req = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '整理報表' }, config: {} };
  await primeTarsToolRecommendation(req as never, {
    agentId,
    conversationId: `conv_${agentId}`,
    toolDefinitions: makeTools(25),
  });
  return req;
}

const MCP_REGISTRY_TOOLS: LCTool[] = [
  {
    name: 'jira_create_issue_mcp_jira',
    description: 'Create a Jira ticket',
    serverName: 'jira',
    defer_loading: true,
  } as LCTool,
  {
    name: 'slack_post_message_mcp_slack',
    description: 'Send a Slack message',
    serverName: 'slack',
    defer_loading: true,
  } as LCTool,
  { name: 'calendar_list', description: 'List calendar events' },
];

describe('tars toolMemory integration', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    resetTarsToolMemorySessionCache();
    jest.spyOn(client, 'isTarsConfigured').mockReturnValue(true);
  });

  it('produces a deterministic catalog hash independent of input order and excludes non-deferrable tools', () => {
    const tools = [...makeTools(3), { name: ToolSearchToolDefinition.name, description: 'search' }];
    const reversed = [...tools].reverse();
    const a = computeToolCatalogSummary(tools);
    const b = computeToolCatalogSummary(reversed);

    expect(a.catalogHash).toBe(b.catalogHash);
    expect(a.toolCount).toBe(3);
    expect(a.availableToolNames).toEqual(['tool_00', 'tool_01', 'tool_02']);
  });

  it('prefers pwc_tars sys_config values over librechat.yaml defaults and clamps maxInitialTools < threshold', async () => {
    jest.spyOn(sysconfig, 'getTarsSysConfigValue').mockImplementation(async (key) => {
      const map: Record<string, string> = {
        TOOL_MEMORY_ENABLED: 'true',
        TOOL_MEMORY_SHADOW_MODE: 'true',
        TOOL_MEMORY_TOOL_COUNT_THRESHOLD: '10',
        TOOL_MEMORY_MAX_INITIAL_TOOLS: '12',
      };
      return map[key];
    });

    const resolved = await resolveTarsToolMemoryRuntimeConfig({
      enabled: false,
      toolCountThreshold: 20,
      maxInitialTools: 12,
    });

    expect(resolved.enabled).toBe(true);
    expect(resolved.shadowMode).toBe(true);
    expect(resolved.toolCountThreshold).toBe(10);
    expect(resolved.maxInitialTools).toBe(9);
  });

  it('skips Turn 2..N when stableContext contextAnchor is already present (0ms cache protection)', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));
    const fetchSpy = jest.spyOn(client, 'tarsFetch');

    const req = {
      user: { id: 'u1', tarsId: 'tars-1' },
      body: { text: '繼續處理剛剛的資料' },
      config: { endpoints: { agents: { promptCache: { stableContext: true } } } },
      resolvedConversation: { contextAnchor: [{ kind: 'tools', key: 'mcp:jira' }] },
    };

    const rec = await primeTarsToolRecommendation(req as never, {
      agentId: 'agent_saved_1',
      conversationId: 'conv_1',
      toolDefinitions: makeTools(25),
    });

    expect(rec).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(getTarsToolMemoryAudit(req)?.skipped_reason).toBe('anchored_turn');
  });

  it('skips temporary chats and ephemeral agents', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));
    const fetchSpy = jest.spyOn(client, 'tarsFetch');

    const tempReq = {
      user: { id: 'u1', tarsId: 'tars-1' },
      body: { text: '幫我開單', isTemporary: true },
    };
    expect(
      await primeTarsToolRecommendation(tempReq as never, {
        agentId: 'agent_saved_1',
        toolDefinitions: makeTools(25),
      }),
    ).toBeNull();

    const ephemeralReq = {
      user: { id: 'u1', tarsId: 'tars-1' },
      body: { text: '幫我開單' },
    };
    expect(
      await primeTarsToolRecommendation(ephemeralReq as never, {
        agentId: 'ephemeral',
        toolDefinitions: makeTools(25),
      }),
    ).toBeNull();

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('triggers background sync on needs_sync=true and fails soft without breaking the turn', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));
    const fetchSpy = jest.spyOn(client, 'tarsFetch').mockImplementation(async (path) => {
      if (path === '/api/tool-memory/recommend') {
        return {
          data: {
            enabled: true,
            needs_sync: true,
            is_substantive: true,
            mode: 'filtered',
            shadow_mode: false,
            recommended_tools: [],
            matched_sops: [],
            sop_context: '',
            unloaded_capability_map: '',
          },
        };
      }
      return { data: { synced: true } };
    });

    const req = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '建立 Jira 單' } };
    const rec = await primeTarsToolRecommendation(req as never, {
      agentId: 'agent_sync_1',
      conversationId: 'conv_sync',
      toolDefinitions: makeTools(25),
    });

    expect(rec).toBeNull();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/tool-memory/tools/sync',
      expect.objectContaining({ method: 'POST', asUser: 'tars-1' }),
    );
  });

  it('synthesizes defer_loading options respecting NON_DEFERRABLE tools, admin overrides, and shadow_mode', () => {
    const tools: LCTool[] = [
      { name: ToolSearchToolDefinition.name },
      { name: 'tool_00' },
      { name: 'tool_01' },
      { name: 'tool_02' },
    ];
    const recommendation = {
      enabled: true,
      needs_sync: false,
      is_substantive: true,
      mode: 'filtered' as const,
      shadow_mode: false,
      recommended_tools: ['tool_00'],
      matched_sops: [],
      sop_context: 'SOP text',
      unloaded_capability_map: '- #1: tool_01, tool_02',
    };

    const options = synthesizeRecommendedDeferralOptions({
      toolDefinitions: tools,
      existingToolOptions: { tool_02: { defer_loading: false } },
      recommendation,
    });

    expect(options?.[ToolSearchToolDefinition.name]).toBeUndefined();
    expect(options?.tool_00?.defer_loading).toBe(false);
    expect(options?.tool_01?.defer_loading).toBe(true);
    expect(options?.tool_02?.defer_loading).toBe(false);

    // Shadow mode keeps existing options untouched.
    const shadowOpts = synthesizeRecommendedDeferralOptions({
      toolDefinitions: tools,
      existingToolOptions: { tool_02: { defer_loading: false } },
      recommendation: { ...recommendation, shadow_mode: true },
    });
    expect(shadowOpts).toEqual({ tool_02: { defer_loading: false } });
  });

  it('injects SOP + capability map and drops SOP cleanly if memory content policy refuses it', () => {
    const agent: { dynamicToolContextMap?: Record<string, unknown> } = {};
    addTarsToolMemoryContext(agent, {
      enabled: true,
      needs_sync: false,
      is_substantive: true,
      mode: 'filtered',
      shadow_mode: false,
      recommended_tools: ['tool_00'],
      matched_sops: [],
      sop_context: '優先匯出 PDF',
      unloaded_capability_map: '- #1: tool_01',
    });

    expect(agent.dynamicToolContextMap?.tars_tool_sop).toContain('優先匯出 PDF');
    expect(agent.dynamicToolContextMap?.tars_deferred_tool_map).toContain('tool_01');

    enforceTarsToolMemoryPolicy(agent, () => {
      throw new Error('PolicyRefused');
    });
    expect(agent.dynamicToolContextMap?.tars_tool_sop).toBeUndefined();
    expect(agent.dynamicToolContextMap?.tars_deferred_tool_map).toContain('tool_01');
  });

  it('invalidates sys_config cache immediately after saving admin settings', async () => {
    const payload = {
      settings: { enabled: true, tool_count_threshold: 20 },
      changed_keys: ['TOOL_MEMORY_ENABLED'],
      embedding_profile_changed: false,
    } as unknown as TTarsToolMemorySettingsPayload;
    jest.spyOn(client, 'tarsFetch').mockResolvedValue({ data: payload });
    const invalidateSpy = jest.spyOn(sysconfig, 'invalidateTarsSysConfigCache');

    const result = await saveTarsToolMemorySettings('tars-admin', { enabled: true });
    expect(result.settings.enabled).toBe(true);
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
  });

  it('expands all deferred tools via load_all or after consecutive empty searches in createLocalToolSearch', async () => {
    const calls: Array<Record<string, unknown>> = [];
    type FakeSearchTool = {
      func: (input: Record<string, unknown>) => Promise<unknown>;
    };
    const fakeCreateToolSearch = (): FakeSearchTool => ({
      func: async (input: Record<string, unknown>) => {
        calls.push(input);
        if (input.query === '') {
          return [
            'all tools',
            { tool_references: [{ tool_name: 'tool_01' }, { tool_name: 'tool_02' }] },
          ];
        }
        if (input.query === 'hit') {
          return ['one tool', { tool_references: [{ tool_name: 'tool_01' }] }];
        }
        return ['none', { tool_references: [] }];
      },
    });
    const registry: LCToolRegistry = new Map([
      ['tool_01', { name: 'tool_01', defer_loading: true }],
      ['tool_02', { name: 'tool_02', defer_loading: true }],
    ]);

    const searchTool = createLocalToolSearch<FakeSearchTool>(fakeCreateToolSearch, {
      toolRegistry: registry,
      req: await makeFilteredRequest('agent_1'),
      agentId: 'agent_1',
      conversationId: 'conv_1',
    });

    // 1st search hits -> resets consecutive empty counter.
    await searchTool.func({ query: 'hit' });
    expect(calls).toHaveLength(1);

    // 2nd search is the 1st empty search -> must NOT expand yet (threshold is 2 consecutive empty).
    await searchTool.func({ query: 'nonexistent', mcp_server: 'bad_server' });
    expect(calls).toHaveLength(2);

    // 3rd search is the 2nd consecutive empty search -> auto-expands all and strips mcp_server.
    await searchTool.func({ query: 'still_missing', mcp_server: 'bad_server' });
    expect(calls).toHaveLength(4);
    expect(calls[3].query).toBe('');
    expect(calls[3].mcp_server).toBeUndefined();
    expect(calls[3].load_all).toBeUndefined();
    expect(calls[3].max_results).toBe(60);
  });

  it('works with the real @librechat/agents createToolSearch when load_all=true even if mcp_server is invalid', async () => {
    const registry: LCToolRegistry = new Map([
      [
        'jira_create_issue_mcp_jira',
        {
          name: 'jira_create_issue_mcp_jira',
          description: 'Create a Jira ticket',
          serverName: 'jira',
          defer_loading: true,
        },
      ],
      [
        'slack_post_message_mcp_slack',
        {
          name: 'slack_post_message_mcp_slack',
          description: 'Send a Slack message',
          serverName: 'slack',
          defer_loading: true,
        },
      ],
    ]);

    const realSearchTool = createLocalToolSearch(createToolSearch, {
      toolRegistry: registry,
      agentId: 'agent_real_sdk',
      conversationId: 'conv_real_sdk',
    });

    const expanded = (await realSearchTool.invoke({
      query: 'unknown_tool',
      mcp_server: 'nonexistent_server',
      load_all: true,
    } as never)) as string;

    expect(expanded).toContain('jira_create_issue_mcp_jira');
    expect(expanded).toContain('slack_post_message_mcp_slack');
  });

  it('does not count a server listing or an already loaded tool as an empty search', async () => {
    type SearchFunc = (input: Record<string, unknown>) => Promise<[string, unknown]>;
    const agentId = 'agent_not_a_miss';
    const req = await makeFilteredRequest(agentId);
    const searchTool = createLocalToolSearch(createToolSearch, {
      toolRegistry: new Map(MCP_REGISTRY_TOOLS.map((tool) => [tool.name, tool])),
      req,
      agentId,
    });
    const search = (searchTool as unknown as { func: SearchFunc }).func;

    const [listing] = await search({ query: '', mcp_server: 'jira' });
    const [secondListing] = await search({ query: '', mcp_server: 'slack' });
    const [loaded] = await search({ query: 'calendar_list' });

    expect(listing).not.toContain('slack_post_message');
    expect(secondListing).not.toContain('jira_create_issue');
    expect(loaded).toContain('already_loaded');
    expect(getTarsToolMemoryAudit(req, agentId)?.load_all_triggered).toBe(false);

    await search({ query: 'zzqx' });
    expect(getTarsToolMemoryAudit(req, agentId)?.load_all_triggered).toBe(false);
    const [expanded] = await search({ query: 'qqzv' });
    expect(expanded).toContain('jira_create_issue_mcp_jira');
    expect(expanded).toContain('slack_post_message_mcp_slack');
    expect(getTarsToolMemoryAudit(req, agentId)?.load_all_triggered).toBe(true);
  });

  it.each([
    ['Tool Memory took no part in the turn', async () => undefined],
    ['Tool Memory runs in shadow mode', () => makeFilteredRequest('agent_native', true)],
  ])('never auto-expands native deferred tools when %s', async (_label, makeReq) => {
    const func = jest.fn(async () => ['none', { tool_references: [] }]);
    const searchTool = createLocalToolSearch(() => ({ func }) as { func: jest.Mock }, {
      toolRegistry: new Map(),
      req: await makeReq(),
      agentId: 'agent_native',
    });

    for (const query of ['a', 'b', 'c']) {
      await searchTool.func({ query });
    }
    expect(func).toHaveBeenCalledTimes(3);

    await searchTool.func({ query: 'd', load_all: true });
    expect(func).toHaveBeenLastCalledWith(expect.objectContaining({ query: '' }), undefined);
  });

  it('keeps the empty search result when the automatic expansion fails', async () => {
    const agentId = 'agent_expand_fails';
    const req = await makeFilteredRequest(agentId);
    const func = jest.fn(async (input: Record<string, unknown>) => {
      if (input.query === '') {
        throw new Error('registry unavailable');
      }
      return ['none', { tool_references: [] }];
    });
    const searchTool = createLocalToolSearch(() => ({ func }) as { func: jest.Mock }, {
      toolRegistry: new Map(),
      req,
      agentId,
    });

    await searchTool.func({ query: 'a' });
    await expect(searchTool.func({ query: 'b' })).resolves.toEqual([
      'none',
      { tool_references: [] },
    ]);
    expect(func).toHaveBeenCalledTimes(3);
    expect(getTarsToolMemoryAudit(req, agentId)?.load_all_triggered).toBe(false);
  });

  it('restores Turn 1 anchored deferral and runtime contexts on Turn 2 with zero network calls and zero context_update diffs', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));
    const fetchSpy = jest.spyOn(client, 'tarsFetch').mockResolvedValueOnce({
      data: {
        enabled: true,
        needs_sync: false,
        is_substantive: true,
        mode: 'filtered',
        shadow_mode: false,
        recommended_tools: ['tool_00_mcp_srv', 'tool_01_mcp_srv'],
        matched_sops: [{ id: 'sop_1', name: '週報 SOP' }],
        sop_context: '[週報 SOP]\n- 先查詢再匯出',
        unloaded_capability_map: '- #1 其他: tool_02_mcp_srv, tool_03_mcp_srv',
        audit: {
          retrieval_ms: 35,
          embedding_profile: 'embedding-0001',
          baseline_schema_tokens: 4000,
          bound_schema_tokens: 800,
          injected_context_tokens_est: 100,
          saved_schema_tokens_est: 3100,
        },
      },
    });

    const mcpTools: LCTool[] = [
      { name: 'tool_00_mcp_srv', description: 'Tool 0', serverName: 'srv' },
      { name: 'tool_01_mcp_srv', description: 'Tool 1', serverName: 'srv' },
      { name: 'tool_02_mcp_srv', description: 'Tool 2', serverName: 'srv' },
      { name: 'tool_03_mcp_srv', description: 'Tool 3', serverName: 'srv' },
    ];
    const stableCfg = { endpoints: { agents: { promptCache: { stableContext: true } } } };

    // Turn 1: calls recommend, defers tool_02/tool_03, injects SOP + capability map, anchors Turn 1.
    const req1 = {
      user: { id: 'u1', tarsId: 'tars-1' },
      body: { text: '幫我做週報' },
      config: stableCfg,
      resolvedConversation: { contextAnchor: null },
    };
    const rec1 = await primeTarsToolRecommendation(req1 as never, {
      agentId: 'agent_mt',
      conversationId: 'conv_mt',
      toolDefinitions: mcpTools,
    });
    expect(rec1?.mode).toBe('filtered');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const def1 = resolveTarsToolMemoryDeferral({
      req: req1,
      agentId: 'agent_mt',
      conversationId: 'conv_mt',
      toolDefinitions: mcpTools,
      deferralEnabled: false,
      recommendation: rec1,
    });
    const applied1 = applyDeferredToolLoading({
      toolDefinitions: mcpTools,
      toolRegistry: new Map(mcpTools.map((t) => [t.name, t])),
      toolOptions: def1.effectiveToolOptions,
    });
    const agent1 = {
      id: 'agent_mt',
      toolDefinitions: applied1.toolDefinitions,
      toolRegistry: applied1.toolRegistry,
      dynamicToolContextMap: {} as Record<string, unknown>,
    };
    addTarsToolMemoryContext(agent1, rec1);

    const ctx1 = await prepareTurnContext({
      req: req1 as never,
      agent: agent1 as never,
      messages: [{ messageId: 'm1', isCreatedByUser: true, content: '幫我做週報' }],
      memories: Promise.resolve({}),
      conversationId: 'conv_mt',
      db: { getConvoContextAnchor: jest.fn().mockResolvedValue(null) },
    });
    expect(ctx1).toBeDefined();
    const anchor = ctx1!.plan.anchor;
    expect(anchor.some((e) => e.key === 'runtime:tars_tool_sop')).toBe(true);
    expect(anchor.some((e) => e.key === 'runtime:tars_deferred_tool_map')).toBe(true);

    // Turn 2: anchored continuation restores deferral + SOP + map at 0ms with ZERO network calls
    // and ZERO <context_update> schema dump or SOP removal diff!
    const req2 = {
      user: { id: 'u1', tarsId: 'tars-1' },
      body: { text: '再幫我加一張圖表' },
      config: stableCfg,
      resolvedConversation: { contextAnchor: anchor },
    };
    const rec2 = await primeTarsToolRecommendation(req2 as never, {
      agentId: 'agent_mt',
      conversationId: 'conv_mt',
      toolDefinitions: mcpTools,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(rec2?.mode).toBe('filtered');
    expect(rec2?.recommended_tools).toEqual(['tool_00_mcp_srv', 'tool_01_mcp_srv']);
    expect(rec2?.matched_sops).toEqual([{ id: 'sop_1', name: '週報 SOP' }]);
    expect(getTarsToolMemoryAudit(req2)?.skipped_reason).toBe('anchored_restored');
    expect(getTarsToolMemoryAudit(req2)?.matched_sop_ids).toEqual(['sop_1']);
    expect(getTarsToolMemoryAudit(req2)?.matched_sops).toEqual([{ id: 'sop_1', name: '週報 SOP' }]);

    // Turn 2 completion passes recovered matched_sop_ids into /learn for fallback absorption.
    fetchSpy.mockResolvedValueOnce({ data: { scheduled: true } });
    await scheduleTarsToolMemoryLearn(req2 as never, {
      agentId: 'agent_mt',
      conversationId: 'conv_mt',
      query: '再幫我加一張圖表',
      response: '已加上圖表',
      history: [],
      toolCalls: [{ name: 'tool_02_mcp_srv', ok: true }],
      discoveredTools: ['tool_02_mcp_srv'],
    });
    expect(fetchSpy).toHaveBeenLastCalledWith(
      '/api/tool-memory/learn',
      expect.objectContaining({
        body: expect.objectContaining({
          matched_sop_ids: ['sop_1'],
          discovered_tools: ['tool_02_mcp_srv'],
        }),
      }),
    );

    // After process cache eviction, anchored Turn 3 still restores deferral cleanly with empty SOP IDs.
    resetTarsToolMemorySessionCache();
    const req3 = {
      user: { id: 'u1', tarsId: 'tars-1' },
      body: { text: '幫我匯出成 PDF' },
      config: stableCfg,
      resolvedConversation: { contextAnchor: anchor },
    };
    const rec3 = await primeTarsToolRecommendation(req3 as never, {
      agentId: 'agent_mt',
      conversationId: 'conv_mt',
      toolDefinitions: mcpTools,
    });
    expect(rec3?.mode).toBe('filtered');
    expect(rec3?.matched_sops).toEqual([]);
    expect(getTarsToolMemoryAudit(req3)?.matched_sop_ids).toEqual([]);

    const def2 = resolveTarsToolMemoryDeferral({
      req: req2,
      agentId: 'agent_mt',
      conversationId: 'conv_mt',
      toolDefinitions: mcpTools,
      deferralEnabled: false,
      recommendation: rec2,
    });
    expect(def2.effectiveDeferralEnabled).toBe(true);
    const applied2 = applyDeferredToolLoading({
      toolDefinitions: mcpTools,
      toolRegistry: new Map(mcpTools.map((t) => [t.name, t])),
      toolOptions: def2.effectiveToolOptions,
    });
    expect(
      applied2.toolDefinitions.find((t) => t.name === ToolSearchToolDefinition.name),
    ).toBeDefined();
    expect(applied2.toolDefinitions.find((t) => t.name === 'tool_02_mcp_srv')?.defer_loading).toBe(
      true,
    );

    const agent2 = {
      id: 'agent_mt',
      toolDefinitions: applied2.toolDefinitions,
      toolRegistry: applied2.toolRegistry,
      dynamicToolContextMap: {} as Record<string, unknown>,
    };
    addTarsToolMemoryContext(agent2, rec2);

    const ctx2 = await prepareTurnContext({
      req: req2 as never,
      agent: agent2 as never,
      messages: [
        { messageId: 'm1', isCreatedByUser: true, content: '幫我做週報' },
        { messageId: 'm2', isCreatedByUser: false, content: '已完成' },
        { messageId: 'm3', isCreatedByUser: true, content: '再幫我加一張圖表' },
      ],
      memories: Promise.resolve({}),
      conversationId: 'conv_mt',
      db: { getConvoContextAnchor: jest.fn().mockResolvedValue(anchor) },
    });
    expect(ctx2).toBeDefined();
    expect(ctx2!.plan.currentEntries ?? []).toEqual([]);
  });

  it('skips deferral and SOP injection when pwc_tars classifies Turn 1 as non-substantive (greeting)', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));
    jest.spyOn(client, 'tarsFetch').mockResolvedValueOnce({
      data: {
        enabled: true,
        needs_sync: false,
        is_substantive: false,
        mode: 'filtered',
        shadow_mode: false,
        recommended_tools: ['tool_00'],
        matched_sops: [],
        sop_context: '',
        unloaded_capability_map: '- #1: tool_01',
      },
    });

    const req = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '早安' } };
    const rec = await primeTarsToolRecommendation(req as never, {
      agentId: 'agent_greet',
      conversationId: 'conv_greet',
      toolDefinitions: makeTools(25),
    });

    expect(rec).toBeNull();
    expect(getTarsToolMemoryAudit(req)?.skipped_reason).toBe('non_substantive');
  });

  it('reuses Turn 1 session plan and keeps discovered tools bound on Turn 2 when stableContext is off', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));
    const fetchSpy = jest.spyOn(client, 'tarsFetch').mockImplementation(async (path) => {
      if (path === '/api/tool-memory/recommend') {
        return {
          data: {
            enabled: true,
            needs_sync: false,
            is_substantive: true,
            mode: 'filtered',
            shadow_mode: false,
            recommended_tools: ['tool_00'],
            matched_sops: [{ id: 'sop_s', name: 'SOP' }],
            sop_context: '[SOP]\n- step 1',
            unloaded_capability_map: '- #1: tool_01, tool_02',
          },
        };
      }
      return { data: { scheduled: true } };
    });

    const tools = makeTools(5);
    const req1 = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '開始任務' } };
    await primeTarsToolRecommendation(req1 as never, {
      agentId: 'agent_sess',
      conversationId: 'new',
      toolDefinitions: tools,
    });
    await scheduleTarsToolMemoryLearn(req1 as never, {
      agentId: 'agent_sess',
      conversationId: 'conv_real_42',
      query: '開始任務',
      response: '完成',
      history: [],
      toolCalls: [{ name: 'tool_00', ok: true }],
      discoveredTools: ['tool_02'],
    });

    const req2 = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '接著做下一步' } };
    const rec2 = await primeTarsToolRecommendation(req2 as never, {
      agentId: 'agent_sess',
      conversationId: 'conv_real_42',
      toolDefinitions: tools,
    });
    expect(
      fetchSpy.mock.calls.filter(([path]) => path === '/api/tool-memory/recommend'),
    ).toHaveLength(1);
    expect(rec2?.recommended_tools).toEqual(['tool_00', 'tool_02']);
    expect(getTarsToolMemoryAudit(req2)?.skipped_reason).toBe('session_cached');
  });

  it('fails soft on timeout, model lookup errors, and swallows learn scheduling errors', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));

    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    jest.spyOn(client, 'tarsFetch').mockRejectedValueOnce(abortErr);

    const reqTimeout = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '開單' } };
    expect(
      await primeTarsToolRecommendation(reqTimeout as never, {
        agentId: 'agent_err',
        toolDefinitions: makeTools(5),
      }),
    ).toBeNull();
    expect(getTarsToolMemoryAudit(reqTimeout)?.skipped_reason).toBe('timeout');

    // Model lookup failure before tarsFetch must also fail soft instead of throwing.
    jest
      .spyOn(langflowClient, 'resolveLangflowModelName')
      .mockRejectedValueOnce(new Error('model profile lookup failed'));
    const reqModelErr = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '開單' } };
    expect(
      await primeTarsToolRecommendation(reqModelErr as never, {
        agentId: 'agent_err',
        model: 'gpt-4o-mini',
        toolDefinitions: makeTools(5),
      }),
    ).toBeNull();
    expect(getTarsToolMemoryAudit(reqModelErr)?.skipped_reason).toBe('request_failed');

    // scheduleTarsToolMemoryLearn skips temporary chats, empty responses, and swallows network errors.
    const fetchSpy = jest.spyOn(client, 'tarsFetch').mockRejectedValue(new Error('network down'));
    fetchSpy.mockClear();
    await expect(
      scheduleTarsToolMemoryLearn(
        { user: { tarsId: 'tars-1' }, body: { isTemporary: true } } as never,
        {
          agentId: 'agent_err',
          conversationId: 'c1',
          query: 'hi',
          response: 'ok',
          history: [],
          toolCalls: [],
        },
      ),
    ).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();

    await expect(
      scheduleTarsToolMemoryLearn({ user: { tarsId: 'tars-1' } } as never, {
        agentId: 'agent_err',
        conversationId: 'c1',
        query: 'hi',
        response: 'ok',
        history: [],
        toolCalls: [{ name: 'tool_00', ok: true }],
      }),
    ).resolves.toBeUndefined();
  });

  it('runs the full offline pipeline: recommend -> applyDeferredToolLoading -> tool_search load_all -> audit trace -> learn', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));

    const fetchCalls: Array<{ path: string; body?: unknown }> = [];
    jest.spyOn(client, 'tarsFetch').mockImplementation(async (path, init) => {
      fetchCalls.push({ path, body: init?.body });
      if (path === '/api/tool-memory/recommend') {
        return {
          data: {
            enabled: true,
            needs_sync: false,
            is_substantive: true,
            mode: 'filtered',
            shadow_mode: false,
            recommended_tools: ['tool_00', 'tool_01', 'tool_02'],
            matched_sops: [
              {
                id: 'sop_1',
                name: '週報 SOP',
                description: '查詢本週資料並匯出報表',
                triggers: ['做週報'],
                tools: ['tool_00', 'tool_01'],
                workflow_steps: ['1. 先查詢資料', '2. 匯出週報並發送通知'],
              },
            ],
            sop_context: '[週報 SOP]\n- 先查詢再匯出',
            unloaded_capability_map: '- #1 其他: tool_20, tool_21',
            audit: {
              retrieval_ms: 42,
              embedding_profile: 'embedding-0001',
              baseline_schema_tokens: 4000,
              bound_schema_tokens: 600,
              injected_context_tokens_est: 200,
              saved_schema_tokens_est: 3200,
            },
          },
        };
      }
      return { data: { scheduled: true } };
    });

    const req = {
      user: { id: 'u1', tarsId: 'tars-1' },
      body: { text: '幫我做週報並發通知' },
    };
    const tools = makeTools(25);

    const rec = await primeTarsToolRecommendation(req as never, {
      agentId: 'agent_e2e',
      conversationId: 'conv_e2e',
      toolDefinitions: tools,
    });
    expect(rec?.mode).toBe('filtered');

    const toolOptions = synthesizeRecommendedDeferralOptions({
      req,
      agentId: 'agent_e2e',
      conversationId: 'conv_e2e',
      toolDefinitions: tools,
      recommendation: rec,
    });
    const deferred = applyDeferredToolLoading({
      toolDefinitions: tools,
      toolRegistry: new Map(tools.map((t) => [t.name, t])),
      toolOptions,
    });
    expect(deferred.hasDeferredTools).toBe(true);
    expect(
      deferred.toolDefinitions.find((t) => t.name === ToolSearchToolDefinition.name),
    ).toBeDefined();
    expect(deferred.toolDefinitions.find((t) => t.name === 'tool_00')?.defer_loading).not.toBe(
      true,
    );
    expect(deferred.toolDefinitions.find((t) => t.name === 'tool_20')?.defer_loading).toBe(true);

    const agent: { dynamicToolContextMap?: Record<string, unknown> } = {};
    addTarsToolMemoryContext(agent, rec);
    expect(agent.dynamicToolContextMap?.tars_tool_sop).toContain('週報 SOP');
    expect(agent.dynamicToolContextMap?.tars_deferred_tool_map).toContain('tool_20');

    type FakeSearch = { func: (input: Record<string, unknown>) => Promise<unknown> };
    const searchTool = createLocalToolSearch<FakeSearch>(
      () => ({
        func: async () => [
          'expanded',
          { tool_references: [{ tool_name: 'tool_20' }, { tool_name: 'tool_21' }] },
        ],
      }),
      {
        toolRegistry: deferred.toolRegistry!,
        toolDispatch: { canDispatch: () => true },
        req,
        agentId: 'agent_e2e',
        conversationId: 'conv_e2e',
      },
    );
    await searchTool.func({ query: 'notify', load_all: true });

    const audit = getTarsToolMemoryAudit(req);
    expect(audit).toMatchObject({
      mode: 'filtered',
      bound_tools: 3,
      deferred_tools: 22,
      baseline_schema_tokens: 4000,
      bound_schema_tokens: 600,
      injected_context_tokens_est: 200,
      saved_schema_tokens_est: 3200,
      tool_search_calls: 1,
      load_all_triggered: true,
      discovered_tools: ['tool_20', 'tool_21'],
      matched_sop_ids: ['sop_1'],
      matched_sops: [
        {
          id: 'sop_1',
          name: '週報 SOP',
          description: '查詢本週資料並匯出報表',
          triggers: ['做週報'],
          tools: ['tool_00', 'tool_01'],
          workflow_steps: ['1. 先查詢資料', '2. 匯出週報並發送通知'],
        },
      ],
    });
    const traceRecords = buildTarsMirrorTrace({
      query: '幫我做週報並發通知',
      content: [{ type: ContentTypes.TEXT, text: '已完成' }],
      finishedAt: Date.now(),
      toolMemory: audit,
    });
    const toolMemTrace = traceRecords?.find((r) => r.type === TARS_TRACE_EVENT.toolMemory);
    expect(toolMemTrace).toBeDefined();
    expect(toolMemTrace?.load_all_triggered).toBe(true);
    expect(toolMemTrace?.baseline_schema_tokens).toBe(4000);
    expect(toolMemTrace?.bound_schema_tokens).toBe(600);
    expect(toolMemTrace?.injected_context_tokens_est).toBe(200);
    expect(toolMemTrace?.saved_schema_tokens_est).toBe(3200);
    expect(toolMemTrace?.matched_sops).toEqual([
      {
        id: 'sop_1',
        name: '週報 SOP',
        description: '查詢本週資料並匯出報表',
        triggers: ['做週報'],
        tools: ['tool_00', 'tool_01'],
        workflow_steps: ['1. 先查詢資料', '2. 匯出週報並發送通知'],
      },
    ]);

    await scheduleTarsToolMemoryLearn(req as never, {
      agentId: 'agent_e2e',
      conversationId: 'conv_e2e',
      query: '幫我做週報並發通知',
      response: '已完成',
      history: [],
      toolCalls: [
        { name: 'tool_00', ok: true },
        { name: 'tool_20', ok: true },
      ],
    });
    const learnCall = fetchCalls.find((c) => c.path === '/api/tool-memory/learn');
    expect(learnCall).toBeDefined();
    expect(learnCall?.body).toMatchObject({
      agent_id: 'agent_e2e',
      discovered_tools: ['tool_20', 'tool_21'],
      matched_sop_ids: ['sop_1'],
    });
  });

  it('extracts tool calls and failed tool names accurately from real buildTarsMirrorTrace records', () => {
    const trace = buildTarsMirrorTrace({
      query: '幫我計算異常值並發通知',
      content: [
        {
          type: ContentTypes.TOOL_CALL,
          tool_call: {
            id: 'call_ok_1',
            name: 'execute_code',
            args: '{"code":"print(1)"}',
            output: '1',
          },
        },
        {
          type: ContentTypes.TOOL_CALL,
          tool_call: {
            id: 'call_err_2',
            name: 'notify_slack',
            args: '{"channel":"#ops"}',
            output: 'failed',
          },
        },
        { type: ContentTypes.TEXT, text: '完成' },
      ],
      finishedAt: Date.now(),
      failedToolCalls: new Set(['call_err_2']),
    });

    const extracted = extractTarsTraceToolCalls(trace, new Set(['call_err_2']));
    expect(extracted.toolCalls).toEqual([
      { name: 'execute_code', ok: true },
      { name: 'notify_slack', ok: false },
    ]);
    expect(extracted.failedToolCalls).toEqual([{ name: 'notify_slack' }]);
  });

  it('reports honest negative net schema tokens in light mode and local shadow_mode override', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));

    jest.spyOn(client, 'tarsFetch').mockResolvedValueOnce({
      data: {
        enabled: true,
        needs_sync: false,
        is_substantive: true,
        mode: 'light',
        shadow_mode: false,
        recommended_tools: [],
        matched_sops: [{ id: 'sop_light', name: '異常分析 SOP' }],
        sop_context: '[異常分析 SOP]\n- 先跑計算再輸出【異常摘要】',
        unloaded_capability_map: '',
        audit: {
          retrieval_ms: 15,
          embedding_profile: 'embedding-0001',
          baseline_schema_tokens: 1500,
          bound_schema_tokens: 1500,
          injected_context_tokens_est: 45,
          saved_schema_tokens_est: -45,
        },
      },
    });

    const lightReq = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '分析這組數據' } };
    await primeTarsToolRecommendation(lightReq as never, {
      agentId: 'agent_light',
      conversationId: 'conv_light',
      toolDefinitions: makeTools(5),
    });
    expect(getTarsToolMemoryAudit(lightReq)).toMatchObject({
      mode: 'light',
      baseline_schema_tokens: 1500,
      bound_schema_tokens: 1500,
      injected_context_tokens_est: 45,
      saved_schema_tokens_est: -45,
    });

    // Local shadowMode override: remote returned filtered non-shadow, local overrides to shadow.
    jest.spyOn(client, 'tarsFetch').mockResolvedValueOnce({
      data: {
        enabled: true,
        needs_sync: false,
        is_substantive: true,
        mode: 'filtered',
        shadow_mode: false,
        recommended_tools: ['tool_00'],
        matched_sops: [{ id: 'sop_1', name: '週報 SOP' }],
        sop_context: '[週報 SOP]\n- 匯出 PDF',
        unloaded_capability_map: '- #1 其他: tool_01, tool_02, tool_03',
        audit: {
          retrieval_ms: 20,
          embedding_profile: 'embedding-0001',
          baseline_schema_tokens: 3000,
          bound_schema_tokens: 300,
          injected_context_tokens_est: 120,
          saved_schema_tokens_est: 2580,
        },
      },
    });
    const shadowReq = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '產出週報' } };
    const shadowRec = await primeTarsToolRecommendation(shadowReq as never, {
      agentId: 'agent_shadow',
      conversationId: 'conv_shadow',
      toolDefinitions: makeTools(25),
      yamlConfig: { shadowMode: true },
    });
    synthesizeRecommendedDeferralOptions({
      req: shadowReq,
      agentId: 'agent_shadow',
      conversationId: 'conv_shadow',
      toolDefinitions: makeTools(25),
      recommendation: shadowRec,
    });
    const shadowAudit = getTarsToolMemoryAudit(shadowReq);
    expect(shadowAudit?.shadow_mode).toBe(true);
    expect(shadowAudit?.bound_schema_tokens).toBe(3000);
    expect(shadowAudit?.injected_context_tokens_est).toBeGreaterThan(0);
    expect(shadowAudit?.injected_context_tokens_est).toBeLessThan(120);
    expect(shadowAudit?.saved_schema_tokens_est).toBe(
      -(shadowAudit?.injected_context_tokens_est ?? 0),
    );
  });

  it('preserves ungrouped tars_* built-in tools across anchored Turn 2+ without collapsing filtered mode', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));
    const fetchSpy = jest.spyOn(client, 'tarsFetch').mockResolvedValueOnce({
      data: {
        enabled: true,
        needs_sync: false,
        is_substantive: true,
        mode: 'filtered',
        shadow_mode: false,
        recommended_tools: ['tars_knowledge_search'],
        matched_sops: [],
        sop_context: '',
        unloaded_capability_map:
          '其他可依需求載入的工具能力目錄：\n- #1 分析與產檔: tars_create_chart, tars_data_query, tars_generate_file\n提示：請使用 tool_search。',
        audit: {
          retrieval_ms: 18,
          embedding_profile: 'embedding-0001',
          baseline_schema_tokens: 2000,
          bound_schema_tokens: 450,
          injected_context_tokens_est: 60,
          saved_schema_tokens_est: 1490,
        },
      },
    });

    const tarsTools: LCTool[] = [
      { name: 'tars_knowledge_search', description: 'Search KB' },
      { name: 'tars_create_chart', description: 'Create chart' },
      { name: 'tars_data_query', description: 'Query spreadsheet' },
      { name: 'tars_generate_file', description: 'Generate file' },
    ];
    const stableCfg = { endpoints: { agents: { promptCache: { stableContext: true } } } };

    // Turn 1 binds only tars_knowledge_search (ungrouped -> 0 `tool:*` anchor entries).
    const req1 = {
      user: { id: 'u1', tarsId: 'tars-1' },
      body: { text: '查知識庫文件' },
      config: stableCfg,
      resolvedConversation: { contextAnchor: null },
    };
    const rec1 = await primeTarsToolRecommendation(req1 as never, {
      agentId: 'agent_tars_builtins',
      conversationId: 'conv_tars_builtins',
      toolDefinitions: tarsTools,
      isPrimary: true,
    });
    const def1 = resolveTarsToolMemoryDeferral({
      req: req1,
      agentId: 'agent_tars_builtins',
      conversationId: 'conv_tars_builtins',
      toolDefinitions: tarsTools,
      deferralEnabled: false,
      recommendation: rec1,
    });
    const applied1 = applyDeferredToolLoading({
      toolDefinitions: tarsTools,
      toolRegistry: new Map(tarsTools.map((t) => [t.name, t])),
      toolOptions: def1.effectiveToolOptions,
    });
    const agent1 = {
      id: 'agent_tars_builtins',
      toolDefinitions: applied1.toolDefinitions,
      toolRegistry: applied1.toolRegistry,
      dynamicToolContextMap: {} as Record<string, unknown>,
    };
    addTarsToolMemoryContext(agent1, rec1);

    const ctx1 = await prepareTurnContext({
      req: req1 as never,
      agent: agent1 as never,
      messages: [{ messageId: 'm1', isCreatedByUser: true, content: '查知識庫文件' }],
      memories: Promise.resolve({}),
      conversationId: 'conv_tars_builtins',
      db: { getConvoContextAnchor: jest.fn().mockResolvedValue(null) },
    });
    const anchor = ctx1!.plan.anchor;
    expect(
      anchor.some((e) => e.key.startsWith('tool:') && e.value?.includes('tars_knowledge_search')),
    ).toBe(false);
    expect(anchor.some((e) => e.key === 'runtime:tars_deferred_tool_map')).toBe(true);

    // Turn 2 must restore tars_knowledge_search via complement of unloaded_capability_map.
    const req2 = {
      user: { id: 'u1', tarsId: 'tars-1' },
      body: { text: '繼續補充細節' },
      config: stableCfg,
      resolvedConversation: { contextAnchor: anchor },
    };
    const rec2 = await primeTarsToolRecommendation(req2 as never, {
      agentId: 'agent_tars_builtins',
      conversationId: 'conv_tars_builtins',
      toolDefinitions: tarsTools,
      isPrimary: true,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(rec2?.mode).toBe('filtered');
    expect(rec2?.recommended_tools).toEqual(['tars_knowledge_search']);
    expect(getTarsToolMemoryAudit(req2, 'agent_tars_builtins')?.bound_tools).toBe(1);
    expect(getTarsToolMemoryAudit(req2, 'agent_tars_builtins')?.deferred_tools).toBe(3);
  });

  it('isolates primary and handoff/subagent state on the same req and prevents child agents from reading primary contextAnchor', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));

    const fetchSpy = jest.spyOn(client, 'tarsFetch').mockImplementation(async (_path, init) => {
      const body = init?.body as { agent_id?: string };
      if (body?.agent_id === 'agent_primary') {
        return {
          data: {
            enabled: true,
            needs_sync: false,
            is_substantive: true,
            mode: 'filtered',
            shadow_mode: false,
            recommended_tools: ['tool_00'],
            matched_sops: [{ id: 'sop_primary', name: 'Primary SOP' }],
            sop_context: '[Primary SOP]',
            unloaded_capability_map: '- #1: tool_01',
          },
        };
      }
      return {
        data: {
          enabled: true,
          needs_sync: false,
          is_substantive: true,
          mode: 'light',
          shadow_mode: false,
          recommended_tools: [],
          matched_sops: [{ id: 'sop_child', name: 'Child SOP' }],
          sop_context: '[Child SOP]',
          unloaded_capability_map: '',
        },
      };
    });

    const sharedReq = {
      user: { id: 'u1', tarsId: 'tars-1' },
      body: { text: '幫我跑主流程並委派子代理' },
      config: { endpoints: { agents: { promptCache: { stableContext: true } } } },
      resolvedConversation: {
        contextAnchor: [
          { key: 'runtime:tars_tool_sop', value: '# Tool SOP Runtime Context\n[Anchored]' },
        ],
      },
    };

    // 1. Primary agent sees existing contextAnchor (0ms restore, no remote fetch).
    const primaryRec = await primeTarsToolRecommendation(sharedReq as never, {
      agentId: 'agent_primary',
      conversationId: 'conv_iso',
      toolDefinitions: makeTools(5),
      isPrimary: true,
    });
    expect(primaryRec?.sop_context).toBe('[Anchored]');
    expect(fetchSpy).toHaveBeenCalledTimes(0);

    // 2. Child / handoff agent on the same req must NOT read primary's anchor or clobber primary's audit.
    const childRec = await primeTarsToolRecommendation(sharedReq as never, {
      agentId: 'agent_child',
      conversationId: 'conv_iso',
      toolDefinitions: makeTools(5),
      isPrimary: false,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(childRec?.sop_context).toBe('[Child SOP]');
    expect(getTarsToolMemoryMatchedSopIds(sharedReq, 'agent_child')).toEqual(['sop_child']);
    // Default lookup (no agentId) and explicit primary lookup still see primary's untouched audit.
    expect(getTarsToolMemoryAudit(sharedReq)?.skipped_reason).toBe('anchored_restored');
    expect(getTarsToolMemoryAudit(sharedReq, 'agent_primary')?.skipped_reason).toBe(
      'anchored_restored',
    );
    expect(getTarsToolMemoryAudit(sharedReq, 'agent_child')?.skipped_reason).toBeNull();
  });

  it('removes discovered tools from cached unloaded_capability_map and survives circular tool schemas', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));

    const circularParams: Record<string, unknown> = { type: 'object' };
    circularParams.self = circularParams;
    const summary = computeToolCatalogSummary([
      { name: 'tool_circ', description: 'circular', parameters: circularParams as never },
    ]);
    expect(summary.toolCount).toBe(1);
    expect(summary.totalSchemaTokens).toBeGreaterThan(0);

    jest.spyOn(client, 'tarsFetch').mockImplementation(async (path) => {
      if (path === '/api/tool-memory/recommend') {
        return {
          data: {
            enabled: true,
            needs_sync: false,
            is_substantive: true,
            mode: 'filtered',
            shadow_mode: false,
            recommended_tools: ['tool_00'],
            matched_sops: [],
            sop_context: '',
            unloaded_capability_map:
              '目錄：\n- #1 A: tool_01, tool_02\n- #2 B: tool_03\n提示：呼叫 tool_search。',
          },
        };
      }
      return { data: { scheduled: true } };
    });

    const tools = makeTools(4);
    const req1 = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '開始' } };
    await primeTarsToolRecommendation(req1 as never, {
      agentId: 'agent_map_strip',
      conversationId: 'new',
      toolDefinitions: tools,
    });
    await scheduleTarsToolMemoryLearn(req1 as never, {
      agentId: 'agent_map_strip',
      conversationId: 'conv_map_strip',
      query: '開始',
      response: '完成',
      history: [],
      toolCalls: [{ name: 'tool_02', ok: true }],
      discoveredTools: ['tool_02', 'tool_03'],
    });

    const req2 = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '下一步' } };
    const rec2 = await primeTarsToolRecommendation(req2 as never, {
      agentId: 'agent_map_strip',
      conversationId: 'conv_map_strip',
      toolDefinitions: tools,
    });
    expect(rec2?.recommended_tools).toEqual(['tool_00', 'tool_02', 'tool_03']);
    expect(rec2?.unloaded_capability_map).toContain('tool_01');
    expect(rec2?.unloaded_capability_map).not.toContain('tool_02');
    expect(rec2?.unloaded_capability_map).not.toContain('tool_03');
  });

  it('exposes load_all in createToolSearchDefinition for both standard and Google/Vertex providers', () => {
    const standard = createToolSearchDefinition();
    const stdProps = (standard.parameters as { properties?: Record<string, { type?: string }> })
      ?.properties;
    expect(stdProps?.load_all?.type).toBe('boolean');

    for (const provider of [Providers.GOOGLE, Providers.VERTEXAI]) {
      const sanitized = createToolSearchDefinition(provider);
      const props = (sanitized.parameters as { properties?: Record<string, { type?: string }> })
        ?.properties;
      expect(props?.load_all?.type).toBe('boolean');
    }
  });

  it('normalizes malformed /recommend payloads and fails soft on corrupted inputs', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));

    // Malformed field types inside a valid filtered payload must be sanitized without throwing.
    jest.spyOn(client, 'tarsFetch').mockResolvedValueOnce({
      data: {
        enabled: true,
        needs_sync: false,
        is_substantive: true,
        mode: 'filtered',
        shadow_mode: false,
        recommended_tools: 123,
        matched_sops: 'bad',
        sop_context: { nested: true },
        unloaded_capability_map: null,
        audit: { retrieval_ms: Number.NaN, baseline_schema_tokens: 'bad' },
      },
    } as never);

    const req1 = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '查資料' } };
    const rec1 = await primeTarsToolRecommendation(req1 as never, {
      agentId: 'agent_malformed',
      conversationId: 'conv_malformed',
      toolDefinitions: makeTools(5),
    });
    expect(rec1).not.toBeNull();
    expect(rec1?.recommended_tools).toEqual([]);
    expect(rec1?.matched_sops).toEqual([]);
    expect(rec1?.sop_context).toBe('');
    expect(rec1?.unloaded_capability_map).toBe('');

    // Unrecognized mode or non-object payload records invalid_payload skip and returns null.
    jest.spyOn(client, 'tarsFetch').mockResolvedValueOnce({
      data: { enabled: true, mode: 'unexpected_mode' },
    } as never);
    const req2 = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '查資料' } };
    const rec2 = await primeTarsToolRecommendation(req2 as never, {
      agentId: 'agent_bad_mode',
      conversationId: 'conv_bad_mode',
      toolDefinitions: makeTools(5),
    });
    expect(rec2).toBeNull();
    expect(getTarsToolMemoryAudit(req2, 'agent_bad_mode')?.skipped_reason).toBe('invalid_payload');

    // Direct calls to resolveTarsToolMemoryDeferral and addTarsToolMemoryContext fail soft.
    const existing = { tool_00: { defer_loading: false } };
    const badRec = {
      enabled: true,
      needs_sync: false,
      is_substantive: true,
      mode: 'filtered',
      shadow_mode: false,
      recommended_tools: 'not_an_array',
      matched_sops: [],
      sop_context: { bad: true },
      unloaded_capability_map: 42,
    } as never;
    const def = resolveTarsToolMemoryDeferral({
      toolDefinitions: makeTools(3),
      existingToolOptions: existing,
      deferralEnabled: false,
      recommendation: badRec,
    });
    expect(def).toEqual({ effectiveDeferralEnabled: false, effectiveToolOptions: existing });

    const agent: { dynamicToolContextMap?: Record<string, unknown> } = {};
    expect(() => addTarsToolMemoryContext(agent, badRec)).not.toThrow();
    expect(agent.dynamicToolContextMap).toBeUndefined();
  });

  it('refuses to defer 100% of tools and resets audit/capability map when recommended_tools has zero overlap or is empty', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));

    const tools = makeTools(4);
    const existing = { tool_00: { defer_loading: false } };

    for (const badRecommended of [['nonexistent_tool_a', 'nonexistent_tool_b'], []] as const) {
      jest.spyOn(client, 'tarsFetch').mockResolvedValueOnce({
        data: {
          enabled: true,
          needs_sync: false,
          is_substantive: true,
          mode: 'filtered',
          shadow_mode: false,
          recommended_tools: [...badRecommended],
          matched_sops: [{ id: 'sop_stale', name: 'SOP' }],
          sop_context: '1. 先確認欄位再執行',
          unloaded_capability_map: '- #1: tool_00, tool_01',
          audit: {
            retrieval_ms: 15,
            embedding_profile: 'embedding-0001',
            baseline_schema_tokens: 1200,
            bound_schema_tokens: 300,
            injected_context_tokens_est: 80,
            saved_schema_tokens_est: 820,
          },
        },
      });

      const req = {
        user: { tarsId: 'u_stale' },
        body: { text: '跑異常檢核' },
      };
      const rec = await primeTarsToolRecommendation(req, {
        agentId: 'agent_stale',
        conversationId: 'new',
        toolDefinitions: tools,
      });
      expect(rec).not.toBeNull();

      const resolved = resolveTarsToolMemoryDeferral({
        req,
        agentId: 'agent_stale',
        conversationId: 'new',
        toolDefinitions: tools,
        existingToolOptions: existing,
        deferralEnabled: false,
        recommendation: rec,
      });
      expect(resolved.effectiveDeferralEnabled).toBe(false);
      expect(resolved.effectiveToolOptions).toBe(existing);

      const agent: { dynamicToolContextMap?: Record<string, unknown> } = {};
      addTarsToolMemoryContext(agent, rec);
      expect(agent.dynamicToolContextMap?.tars_tool_sop).toContain('先確認欄位再執行');
      expect(agent.dynamicToolContextMap?.tars_deferred_tool_map).toBeUndefined();

      const audit = getTarsToolMemoryAudit(req, 'agent_stale');
      expect(audit?.bound_tools).toBe(4);
      expect(audit?.deferred_tools).toBe(0);
      expect(audit?.baseline_schema_tokens).toBe(1200);
      expect(audit?.bound_schema_tokens).toBe(1200);
      expect(audit?.injected_context_tokens_est).toBeGreaterThan(0);
      expect(audit?.saved_schema_tokens_est).toBe(-(audit?.injected_context_tokens_est ?? 0));
    }
  });

  it('strips discovered tools when capability map group labels contain colons and ignores null trace items', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));

    jest.spyOn(client, 'tarsFetch').mockImplementation(async (path) => {
      if (path === '/api/tool-memory/recommend') {
        return {
          data: {
            enabled: true,
            needs_sync: false,
            is_substantive: true,
            mode: 'filtered',
            shadow_mode: false,
            recommended_tools: ['tool_00'],
            matched_sops: [],
            sop_context: '',
            unloaded_capability_map: '- #1 Core: Analytics: tool_01, tool_02',
          },
        };
      }
      return { data: { scheduled: true } };
    });

    const tools = makeTools(3);
    const req1 = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '分析' } };
    await primeTarsToolRecommendation(req1 as never, {
      agentId: 'agent_colon_map',
      conversationId: 'new',
      toolDefinitions: tools,
    });
    await scheduleTarsToolMemoryLearn(req1 as never, {
      agentId: 'agent_colon_map',
      conversationId: 'conv_colon_map',
      query: '分析',
      response: '完成',
      history: [],
      toolCalls: [{ name: 'tool_01', ok: true }],
      discoveredTools: ['tool_01'],
    });

    const req2 = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '繼續' } };
    const rec2 = await primeTarsToolRecommendation(req2 as never, {
      agentId: 'agent_colon_map',
      conversationId: 'conv_colon_map',
      toolDefinitions: tools,
    });
    expect(rec2?.unloaded_capability_map).toBe('- #1 Core: Analytics: tool_02');

    // Anchored Turn 2+ restoration must also split on the last colon so group labels containing
    // colons (even matching a tool name token) never drop a bound tool from the restored set.
    const anchoredReq = {
      user: { id: 'u1', tarsId: 'tars-1' },
      body: { text: '繼續分析' },
      config: { endpoints: { agents: { promptCache: { stableContext: true } } } },
      resolvedConversation: {
        contextAnchor: [
          {
            key: 'runtime:tars_deferred_tool_map',
            value: '# Deferred Tools Capability Map\n- #1 Core: tool_00: tool_01, tool_02',
          },
        ],
      },
    };
    const anchoredRec = await primeTarsToolRecommendation(anchoredReq as never, {
      agentId: 'agent_colon_map',
      conversationId: 'conv_colon_anchor',
      toolDefinitions: tools,
    });
    expect(anchoredRec?.mode).toBe('filtered');
    expect(anchoredRec?.recommended_tools).toEqual(['tool_00']);
    expect(getTarsToolMemoryAudit(anchoredReq, 'agent_colon_map')?.recommended_tools).toEqual([
      'tool_00',
    ]);

    // Array rawInput passed to local tool_search must be coerced to an empty object safely.
    const rawSearchFn = jest.fn().mockResolvedValue(['{"found":0}', { tool_references: [] }]);
    const wrappedSearch = createLocalToolSearch(() => ({ func: rawSearchFn }), {
      toolRegistry: new Map(),
      req: anchoredReq,
      agentId: 'agent_colon_map',
      conversationId: 'conv_colon_anchor',
    }) as { func: (input: unknown) => Promise<unknown> };
    await wrappedSearch.func(['unexpected_array_input']);
    expect(rawSearchFn).toHaveBeenCalledWith({}, undefined);

    // Null / primitive trace entries must never throw in extractTarsTraceToolCalls.
    const extracted = extractTarsTraceToolCalls([
      null as never,
      undefined as never,
      'str' as never,
      { type: TARS_TRACE_EVENT.toolCall, id: 'c1', name: 'tool_01' },
      { type: TARS_TRACE_EVENT.toolResult, id: 'c1', ok: true },
    ]);
    expect(extracted.toolCalls).toEqual([{ name: 'tool_01', ok: true }]);
    expect(extracted.failedToolCalls).toEqual([]);
  });

  it('recomputes bound_schema_tokens on Turn 2 session_cached after Turn 1 discovered extra tools', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));
    jest.spyOn(client, 'tarsFetch').mockImplementation(async (path) => {
      if (path === '/api/tool-memory/recommend') {
        return {
          data: {
            enabled: true,
            needs_sync: false,
            is_substantive: true,
            mode: 'filtered',
            shadow_mode: false,
            recommended_tools: ['tool_00'],
            matched_sops: [{ id: 'sop_1', name: 'SOP' }],
            sop_context: '[SOP]\n- step 1',
            unloaded_capability_map: '- #1: tool_01, tool_02, tool_03, tool_04',
            audit: {
              retrieval_ms: 18,
              embedding_profile: 'embedding-0001',
              baseline_schema_tokens: 500,
              bound_schema_tokens: 10,
              injected_context_tokens_est: 20,
              saved_schema_tokens_est: 470,
            },
          },
        };
      }
      return { data: { scheduled: true } };
    });

    const tools = makeTools(5);
    const summary = computeToolCatalogSummary(tools);
    const twoToolsTokens = summary.tools
      .filter((t) => t.name === 'tool_00' || t.name === 'tool_02')
      .reduce((acc, t) => acc + t.schema_tokens, 0);

    const req1 = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '開始作業' } };
    await primeTarsToolRecommendation(req1 as never, {
      agentId: 'agent_sess_tokens',
      conversationId: 'new',
      toolDefinitions: tools,
    });
    await scheduleTarsToolMemoryLearn(req1 as never, {
      agentId: 'agent_sess_tokens',
      conversationId: 'conv_sess_tokens',
      query: '開始作業',
      response: '已完成',
      history: [],
      toolCalls: [{ name: 'tool_00', ok: true }],
      discoveredTools: ['tool_02'],
    });

    const req2 = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '繼續下一步' } };
    const rec2 = await primeTarsToolRecommendation(req2 as never, {
      agentId: 'agent_sess_tokens',
      conversationId: 'conv_sess_tokens',
      toolDefinitions: tools,
    });
    resolveTarsToolMemoryDeferral({
      req: req2,
      agentId: 'agent_sess_tokens',
      conversationId: 'conv_sess_tokens',
      toolDefinitions: tools,
      deferralEnabled: false,
      recommendation: rec2,
    });

    const audit2 = getTarsToolMemoryAudit(req2, 'agent_sess_tokens');
    expect(audit2?.skipped_reason).toBe('session_cached');
    expect(audit2?.bound_tools).toBe(2);
    expect(audit2?.deferred_tools).toBe(3);
    // Must reflect both bound tools rather than Turn 1's stale `bound_schema_tokens: 10`.
    expect(audit2?.bound_schema_tokens).toBe(twoToolsTokens);
    expect(audit2?.saved_schema_tokens_est).toBe(
      summary.totalSchemaTokens - twoToolsTokens - (audit2?.injected_context_tokens_est ?? 0),
    );
  });

  it('does not cache zero-overlap filtered recommendations on existing conversations and caps recommend query length', async () => {
    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));

    const fetchSpy = jest
      .spyOn(client, 'tarsFetch')
      .mockResolvedValueOnce({
        data: {
          enabled: true,
          needs_sync: false,
          is_substantive: true,
          mode: 'filtered',
          shadow_mode: false,
          recommended_tools: ['stale_unknown_tool'],
          matched_sops: [],
          sop_context: '',
          unloaded_capability_map: '- #1: tool_00, tool_01',
        },
      })
      .mockResolvedValueOnce({
        data: {
          enabled: true,
          needs_sync: false,
          is_substantive: true,
          mode: 'filtered',
          shadow_mode: false,
          recommended_tools: ['tool_00'],
          matched_sops: [],
          sop_context: '',
          unloaded_capability_map: '- #1: tool_01, tool_02, tool_03',
        },
      });

    const tools = makeTools(4);
    const oversizedPrompt = `幫我分析這份報表 ${'x'.repeat(5000)}`;
    const req1 = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: oversizedPrompt } };
    const rec1 = await primeTarsToolRecommendation(req1 as never, {
      agentId: 'agent_no_poison',
      conversationId: 'conv_existing_1',
      toolDefinitions: tools,
    });
    const firstBody = (fetchSpy.mock.calls[0]?.[1] as { body?: { query?: string } })?.body;
    expect(firstBody?.query?.length).toBe(2000);

    resolveTarsToolMemoryDeferral({
      req: req1,
      agentId: 'agent_no_poison',
      conversationId: 'conv_existing_1',
      toolDefinitions: tools,
      deferralEnabled: false,
      recommendation: rec1,
    });

    // Next turn on the same conversationId must re-query pwc_tars instead of reusing the skipped plan.
    const req2 = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '再次分析' } };
    const rec2 = await primeTarsToolRecommendation(req2 as never, {
      agentId: 'agent_no_poison',
      conversationId: 'conv_existing_1',
      toolDefinitions: tools,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(rec2?.recommended_tools).toEqual(['tool_00']);
  });

  it('adds continuation guidance to tool_search description and Tool Memory search results without altering native deferral turns', async () => {
    const def = createToolSearchDefinition();
    expect(def.description).toContain('Only loads tool definitions');
    expect(def.description).toContain('immediately invoke the loaded tool(s)');

    jest
      .spyOn(sysconfig, 'getTarsSysConfigValue')
      .mockImplementation(async (key) => (key === 'TOOL_MEMORY_ENABLED' ? 'true' : undefined));
    jest.spyOn(client, 'tarsFetch').mockResolvedValue({
      data: {
        enabled: true,
        needs_sync: false,
        is_substantive: true,
        mode: 'filtered',
        shadow_mode: false,
        recommended_tools: ['tool_00'],
        matched_sops: [],
        sop_context: '',
        unloaded_capability_map: '- #1: tool_01',
      },
    });

    const req = { user: { id: 'u1', tarsId: 'tars-1' }, body: { text: '查工單' } };
    await primeTarsToolRecommendation(req as never, {
      agentId: 'agent_continue',
      conversationId: 'conv_continue',
      toolDefinitions: makeTools(4),
    });

    const rawFound = JSON.stringify({
      found: 1,
      next: 'call these directly; they stay loaded for the rest of the conversation',
      tools: [{ name: 'tool_01', status: 'loaded' }],
    });
    const rawMiss = JSON.stringify({ found: 0, tools: [] });
    const rawListing = JSON.stringify({ listing_mode: true, hint: 'List mode.' });

    // Direct-binding mode: found result receives strong continuation directive & preserves artifact.
    const directSearch = createLocalToolSearch(
      () => ({
        func: async (input: Record<string, unknown>) => {
          if (input.query === 'miss') {
            return [rawMiss, { tool_references: [] }];
          }
          if (input.mcp_server) {
            return [rawListing, { tool_references: [], metadata: { listing_mode: true } }];
          }
          return [rawFound, { tool_references: [{ tool_name: 'tool_01' }] }];
        },
      }),
      {
        toolRegistry: new Map(),
        req,
        agentId: 'agent_continue',
        conversationId: 'conv_continue',
      },
    ) as { func: (input: Record<string, unknown>) => Promise<[string, unknown]> };

    const [foundJson, foundArtifact] = await directSearch.func({ query: 'tool_01' });
    const foundParsed = JSON.parse(foundJson) as Record<string, unknown>;
    expect(foundParsed.task_status).toBe('incomplete_tool_schemas_loaded_only');
    expect(foundParsed.next).toContain('切勿現在停止');
    expect(foundParsed.tools).toEqual([{ name: 'tool_01', status: 'loaded' }]);
    expect(foundArtifact).toEqual({ tool_references: [{ tool_name: 'tool_01' }] });

    const [missJson] = await directSearch.func({ query: 'miss' });
    const missParsed = JSON.parse(missJson) as Record<string, unknown>;
    expect(missParsed.task_status).toBe('incomplete_no_matching_tools');
    expect(missParsed.next).toContain('load_all=true');

    const [listingJson] = await directSearch.func({ query: '', mcp_server: 'srv' });
    const listingParsed = JSON.parse(listingJson) as Record<string, unknown>;
    expect(listingParsed.task_status).toBe('incomplete_listing_only');
    expect(listingParsed.hint).toContain('切勿在此停止回覆');

    // Dispatcher mode (`call_tool`): next directive instructs calling via `call_tool`.
    const dispatchSearch = createLocalToolSearch(
      () => ({
        func: async () => [rawFound, { tool_references: [{ tool_name: 'tool_01' }] }],
      }),
      {
        toolRegistry: new Map(),
        toolDispatch: { canDispatch: () => true },
        req,
        agentId: 'agent_continue',
        conversationId: 'conv_continue',
      },
    ) as { func: (input: Record<string, unknown>) => Promise<[string, unknown]> };
    const [dispatchJson] = await dispatchSearch.func({ query: 'tool_01' });
    expect(JSON.parse(dispatchJson).next).toContain('call_tool');

    // Native deferral turn without Tool Memory active keeps upstream output untouched.
    const nativeSearch = createLocalToolSearch(
      () => ({
        func: async () => [rawFound, { tool_references: [{ tool_name: 'tool_01' }] }],
      }),
      {
        toolRegistry: new Map(),
        req: {},
        agentId: 'agent_native',
      },
    ) as { func: (input: Record<string, unknown>) => Promise<[string, unknown]> };
    const [nativeJson] = await nativeSearch.func({ query: 'tool_01' });
    expect(nativeJson).toBe(rawFound);
  });
});
