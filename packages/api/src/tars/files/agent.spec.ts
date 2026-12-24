jest.mock('~/endpoints', () => ({
  ...jest.requireActual('~/endpoints'),
  getProviderConfig: () => ({
    overrideProvider: 'openAI',
    getOptions: async () => ({ llmConfig: { model: 'gpt-5.4-mini', maxTokens: 4096 } }),
  }),
}));

jest.mock('~/agents/resources', () => ({
  primeResources: jest.fn().mockResolvedValue({ attachments: [], tool_resources: undefined }),
}));

import {
  Tools,
  Constants,
  Permissions,
  EModelEndpoint,
  PermissionTypes,
  getCustomFileType,
} from 'librechat-data-provider';
import type { Agent, TFile } from 'librechat-data-provider';
import type { InitializeAgentDbMethods } from '~/agents/initialize';
import type { ServerRequest } from '~/types';
import { initializeAgent } from '~/agents/initialize';
import { READ_ATTACHMENT_TEXT_TOOL_NAME } from '~/files/paged';
import { describeTarsFileFields } from '~/tars/mcp/fields';
import { primeResources } from '~/agents/resources';
import { TarsTokenQuotaError } from '~/tars/quota';
import * as paged from '~/files/paged';
import * as litellm from '~/tars/litellm';

const REPORT = '/api/tars/static/generate_output/kb/report.xlsx?sig=a';
const NO_PARENT = String(Constants.NO_PARENT);

/** The stored thread: a reply whose `tars_trace` attachment carries a generated file. */
const thread = [
  { messageId: 'u1', parentMessageId: NO_PARENT },
  {
    messageId: 'a1',
    parentMessageId: 'u1',
    attachments: [
      {
        type: Tools.tars_trace,
        [Tools.tars_trace]: { step: { links: [{ type: 'file', url: REPORT }] } },
      },
    ],
  },
];

/** One `initializeAgent` call answering `u2` (child of `a1`), `loadTools` resolving to `loaded`. */
async function initialize(
  loaded: Record<string, unknown>,
  overrides: {
    user?: object;
    body?: object;
    config?: object;
    thread?: object[];
    db?: Partial<InitializeAgentDbMethods>;
    loadTools?: jest.Mock;
    tools?: string[];
  } = {},
) {
  const agent = {
    id: 'agent-1',
    provider: 'openAI',
    model: 'gpt-5.4-mini',
    tools: overrides.tools ?? [],
    model_parameters: { model: 'gpt-5.4-mini' },
  } as unknown as Agent;
  const req = {
    user: { id: 'user-1', ...overrides.user },
    config: overrides.config ?? {},
    body: { conversationId: 'convo-1', parentMessageId: 'a1', ...overrides.body },
  } as unknown as ServerRequest;
  const db: InitializeAgentDbMethods = {
    getFiles: jest.fn().mockResolvedValue([]),
    getConvoFiles: jest.fn().mockResolvedValue([]),
    getToolFilesByIds: jest.fn().mockResolvedValue([]),
    getUserKey: jest.fn().mockResolvedValue('user-1'),
    getUserKeyValues: jest.fn().mockResolvedValue([]),
    updateFilesUsage: jest.fn().mockResolvedValue([]),
    getMessages: jest.fn().mockResolvedValue(overrides.thread ?? thread),
    getRoleByName: jest.fn().mockResolvedValue({
      permissions: { [PermissionTypes.MEMORIES]: { [Permissions.USE]: true } },
    }),
    ...overrides.db,
  } as unknown as InitializeAgentDbMethods;

  return initializeAgent(
    {
      req,
      res: {} as import('express').Response,
      agent,
      loadTools: overrides.loadTools ?? jest.fn().mockResolvedValue(loaded),
      conversationId: 'convo-1',
      parentMessageId: 'a1',
      endpointOption: { endpoint: EModelEndpoint.agents },
      allowedProviders: new Set(['openAI']),
      isInitialAgent: true,
      codeEnvAvailable: true,
    },
    db,
  );
}

describe('generated links reaching the agent', () => {
  beforeAll(() => {
    process.env.TARS_AUTH_URL = 'http://tars.invalid';
  });
  afterAll(() => {
    delete process.env.TARS_AUTH_URL;
  });

  it('lists them in the per-turn instructions next to the tools context', async () => {
    const result = await initialize({
      toolDefinitions: [],
      toolContextMap: {},
      dynamicToolContextMap: { web_search: 'Current date: today' },
    });

    expect(result.dynamicToolContextMap?.web_search).toBe('Current date: today');
    expect(result.dynamicToolContextMap?.tars_generated_files).toContain(
      `- file: [report.xlsx](${REPORT})`,
    );
  });

  /**
   * An agent without tools gets definitions only from `loadTools`, no context
   * maps, and a later turn with every tool switched off can still be asked for
   * an earlier file.
   */
  it('lists them when the turn loads no tools', async () => {
    const result = await initialize({ toolDefinitions: [] });

    expect(result.dynamicToolContextMap?.tars_generated_files).toContain(
      `- file: [report.xlsx](${REPORT})`,
    );
  });
});

describe('failed uploads reaching the agent', () => {
  const body = { tarsFailedUploads: [{ name: 'spec.pdf', bytes: 1024, reason: 'too large' }] };

  it('names them in the per-turn instructions, tools or not', async () => {
    const result = await initialize({ toolDefinitions: [] }, { body });

    expect(result.dynamicToolContextMap?.tars_failed_uploads).toContain('"spec.pdf"');
  });

  it('follows librechat.yaml', async () => {
    const config = { config: { tars: { failedUploads: { enabled: false } } } };
    const result = await initialize({ toolDefinitions: [] }, { body, config });

    expect(result.dynamicToolContextMap?.tars_failed_uploads).toBeUndefined();
  });
});

describe('file format instructions reaching the agent', () => {
  const config = {
    fileConfig: { extensions: { s2p: { parse: false, instructions: 'Use scikit-rf' } } },
  };
  const file = { file_id: 'f1', filename: 'amp.s2p', type: getCustomFileType('s2p') } as TFile;

  it.each([
    [[Tools.execute_code], expect.stringContaining('.s2p:\nUse scikit-rf')],
    [[], undefined],
  ])('gives them to an agent whose tools are %j', async (tools, expected) => {
    jest.mocked(primeResources).mockResolvedValueOnce({
      attachments: [],
      tool_resources: { execute_code: { files: [file] } },
    } as unknown as Awaited<ReturnType<typeof primeResources>>);
    const result = await initialize(
      { toolDefinitions: tools.map((name) => ({ name })) },
      { config, tools },
    );
    expect(result.dynamicToolContextMap?.code_file_formats).toEqual(expected);
  });
});

describe('the context window LiteLLM lists reaching the agent', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('budgets the turn on it rather than on the model name', async () => {
    const lookup = jest.spyOn(litellm, 'getTarsLiteLLMContextWindow').mockResolvedValue(64000);
    const listed = await initialize({});
    expect(lookup).toHaveBeenCalledWith('gpt-5.4-mini');
    lookup.mockResolvedValue(undefined);
    const byName = await initialize({});
    expect(listed.baseContextTokens).toBeLessThan(64000);
    expect(byName.baseContextTokens).toBeGreaterThan(64000);
  });
});

describe('the image support LiteLLM lists reaching the agent', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('declares the model text-only when LiteLLM lists it so, and nothing otherwise', async () => {
    const lookup = jest.spyOn(litellm, 'isTarsLiteLLMTextOnly').mockResolvedValue(true);
    expect((await initialize({})).vision).toBe(false);
    expect(lookup).toHaveBeenCalledWith('gpt-5.4-mini');
    lookup.mockResolvedValue(false);
    expect(await initialize({})).not.toHaveProperty('vision');
  });
});

describe('the prices and output limit LiteLLM lists reaching the agent', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('holds the built options to them before the turn is budgeted and billed', async () => {
    const rates = { 'gpt-5.4-mini': { prompt: 0.75, completion: 4.5 } };
    jest.spyOn(litellm, 'holdToTarsLiteLLMModel').mockImplementation(async (options) => {
      (options.llmConfig as { maxTokens?: number }).maxTokens = 1000;
      options.endpointTokenConfig = rates;
    });
    jest.spyOn(litellm, 'getTarsLiteLLMContextWindow').mockResolvedValue(64000);
    const result = await initialize({});
    expect(result.endpointTokenConfig).toEqual(rates);
    expect(result.baseContextTokens).toBe(63000);
  });
});

describe('personal memory reaching the agent', () => {
  beforeAll(() => {
    process.env.TARS_AUTH_URL = 'http://tars.invalid';
    process.env.TARS_JWT_SECRET = 'test-secret';
  });
  afterAll(() => {
    delete process.env.TARS_AUTH_URL;
    delete process.env.TARS_JWT_SECRET;
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('puts the recalled memory in the per-turn instructions', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { memory_context: '使用者偏好繁體中文' } }),
    } as Response);

    const result = await initialize(
      { toolDefinitions: [] },
      { user: { tarsId: '42', role: 'USER' }, body: { text: '你記得我喜歡什麼嗎？' } },
    );

    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContainEqual(
      expect.stringContaining('/api/memory/context'),
    );
    expect(result.dynamicToolContextMap?.tars_user_memory).toContain('使用者偏好繁體中文');
  });

  const recalled = (memoryContext: string) =>
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { memory_context: memoryContext } }),
    } as Response);
  const pii = {
    starterPatterns: [],
    customPatterns: [{ id: 'secret', label: 'secret', regex: 'PRIVATE-[A-Z]+' }],
  };
  const asked = { user: { tarsId: '42', role: 'USER' }, body: { text: '你記得我嗎？' } };

  it('drops a memory the memory policy refuses and still runs the turn', async () => {
    recalled('- 帳號 PRIVATE-VALUE');

    const result = await initialize(
      { toolDefinitions: [] },
      { ...asked, config: { filters: { memories: { pii } } } },
    );

    expect(result.dynamicToolContextMap?.tars_user_memory).toBeUndefined();
  });

  it('keeps a memory the memory policy allows', async () => {
    recalled('- 偏好繁體中文');

    const result = await initialize(
      { toolDefinitions: [] },
      { ...asked, config: { filters: { memories: { pii } } } },
    );

    expect(result.dynamicToolContextMap?.tars_user_memory).toContain('偏好繁體中文');
  });

  it('judges memory by the memory policy, not the file policy', async () => {
    recalled('- 帳號 PRIVATE-VALUE');

    const result = await initialize(
      { toolDefinitions: [] },
      { ...asked, config: { filters: { files: { pii } } } },
    );

    expect(result.dynamicToolContextMap?.tars_user_memory).toContain('PRIVATE-VALUE');
  });

  it('adds nothing for a user who turned memory off', async () => {
    const fetchMock = recalled('- 偏好繁體中文');

    const result = await initialize(
      { toolDefinitions: [] },
      {
        user: { tarsId: '42', personalization: { memories: false } },
        body: { text: '你記得我喜歡什麼嗎？' },
      },
    );

    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContainEqual(
      expect.stringContaining('/api/memory'),
    );
    expect(result.dynamicToolContextMap?.tars_user_memory).toBeUndefined();
  });
});

describe('the token quota of the model', () => {
  beforeAll(() => {
    process.env.TARS_AUTH_URL = 'http://tars.invalid';
  });
  afterAll(() => {
    delete process.env.TARS_AUTH_URL;
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const spent = (provider: string) =>
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: [{ provider, limit: 1000, used: 1500, quota_exceeded: true, unlimited: false }],
      }),
    } as Response);

  it('refuses the agent, before its tools load, once the quota is spent', async () => {
    spent('openai');
    const loadTools = jest.fn().mockResolvedValue({ toolDefinitions: [] });

    await expect(initialize({}, { user: { tarsId: '42' }, loadTools })).rejects.toBeInstanceOf(
      TarsTokenQuotaError,
    );
    expect(loadTools).not.toHaveBeenCalled();
  });

  it('runs a model whose own provider has quota left', async () => {
    spent('gemini');

    await expect(
      initialize({ toolDefinitions: [] }, { user: { tarsId: '42' } }),
    ).resolves.toBeDefined();
  });
});

describe('paging a cut attachment', () => {
  beforeAll(() => {
    process.env.TARS_AUTH_URL = 'http://tars.invalid';
  });
  afterAll(() => {
    delete process.env.TARS_AUTH_URL;
  });

  const withNotes = [
    { messageId: 'u1', parentMessageId: NO_PARENT, files: [{ file_id: 'notes' }] },
    { messageId: 'a1', parentMessageId: 'u1' },
  ];
  const notes = {
    file_id: 'notes',
    filename: 'notes.txt',
    type: 'text/plain',
    llmDeliveryPath: 'text',
  };
  const pagedConfig = { fileConfig: { longFiles: { enabled: true, pagedRead: true } } };

  async function toolsLoaded(config: object, files: object[]) {
    const loadTools = jest.fn().mockResolvedValue({ toolDefinitions: [] });
    const req = await initialize(
      {},
      {
        config,
        thread: withNotes,
        loadTools,
        db: {
          getFiles: jest.fn(async (filter: { file_id?: { $in?: string[] } }) =>
            filter?.file_id?.$in ? files : [],
          ) as unknown as InitializeAgentDbMethods['getFiles'],
        },
      },
    );
    return { tools: loadTools.mock.calls[0]?.[0]?.tools as string[] | undefined, agent: req };
  }

  /** Guards the `withReadAttachmentTextTool` seam after the spreadsheet tools in `initializeAgent`. */
  it('equips read_attachment_text when the thread carries a readable attachment', async () => {
    const { tools } = await toolsLoaded(pagedConfig, [notes]);
    expect(tools).toContain(READ_ATTACHMENT_TEXT_TOOL_NAME);
  });

  /** Guards `notePagedReadWindow` after `addTarsMemoryContext`: pages are sized to these limits. */
  it("records the agent's window and tool result cap for its pages", async () => {
    const note = jest.spyOn(paged, 'notePagedReadWindow');
    try {
      const { agent } = await toolsLoaded(
        { ...pagedConfig, endpoints: { all: { maxToolResultChars: 12_345 } } },
        [notes],
      );
      expect(note).toHaveBeenCalledWith(
        expect.anything(),
        'agent-1',
        agent.maxContextTokens,
        12_345,
      );
    } finally {
      note.mockRestore();
    }
  });

  it('leaves it off with paging off or nothing readable in the thread', async () => {
    expect((await toolsLoaded({}, [notes])).tools ?? []).not.toContain(
      READ_ATTACHMENT_TEXT_TOOL_NAME,
    );
    expect((await toolsLoaded(pagedConfig, [])).tools ?? []).not.toContain(
      READ_ATTACHMENT_TEXT_TOOL_NAME,
    );
  });
});

describe('files for MCP tools', () => {
  beforeAll(() => {
    process.env.TARS_AUTH_URL = 'http://tars.invalid';
  });
  afterAll(() => {
    delete process.env.TARS_AUTH_URL;
  });

  /** Guards `addTarsMcpFilesContext` in `initializeAgent`: without it no prompt names a file_id. */
  it("lists the message's attachments when a loaded tool takes a file", async () => {
    const parameters = describeTarsFileFields({
      type: 'object',
      properties: { file: { type: 'string', 'x-tars-file': { encoding: 'binary' } } },
    });
    const agent = await initialize(
      { toolDefinitions: [{ name: 'upload_mcp_tars_docs', parameters }] },
      {
        thread: [{ messageId: 'a1', parentMessageId: NO_PARENT, files: [{ file_id: 'pdf-1' }] }],
        db: {
          getFiles: jest.fn(async (filter: { file_id?: { $in?: string[] } }) =>
            filter?.file_id?.$in ? [{ file_id: 'pdf-1', filename: 'report.pdf' }] : [],
          ) as unknown as InitializeAgentDbMethods['getFiles'],
        },
      },
    );

    expect(agent.dynamicToolContextMap?.tars_mcp_files).toContain('- pdf-1: report.pdf');
  });
});
