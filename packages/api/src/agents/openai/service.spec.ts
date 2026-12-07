import { GraphEvents } from '@librechat/agents';
import { SystemMessage } from '@langchain/core/messages';
import { FakeChatModel } from '@langchain/core/utils/testing';
import { isBaseMessage } from '@librechat/agents/langchain/messages';
import { ErrorTypes, Permissions, PermissionTypes } from 'librechat-data-provider';
import type { AIMessage, BaseMessage, ToolMessage } from '@librechat/agents/langchain/messages';
import type { CallbackHandlerMethods } from '@langchain/core/callbacks/base';
import type { FiltersConfig } from 'librechat-data-provider';
import type { ChatCompletionDependencies } from './service';
import type { ChatCompletionResponse } from './types';
import type { EventHandler } from './handlers';
import {
  convertMessages,
  createAgentChatCompletion,
  mergeLeadingSystemMessages,
  validateRequest,
} from './service';

it('bounds native stored writes without restricting stateless history', () => {
  const messages = Array.from({ length: 4096 }, () => ({ role: 'user', content: 'x' }));
  const payload = { model: 'agent', store: true, messages };
  expect(validateRequest({ ...payload, messages: messages.slice(0, 256) }).valid).toBe(true);
  expect(validateRequest({ ...payload, messages: messages.slice(0, 257) })).toEqual({
    valid: false,
    error: 'store:true supports at most 256 input messages',
  });
  expect(validateRequest(payload).valid).toBe(false);
  expect(validateRequest({ ...payload, store: false }).valid).toBe(true);
  expect(validateRequest({ model: 'agent', messages }).valid).toBe(true);
});

it.each([null, true, 'server_tool_results', ['unknown'], [3]])(
  'rejects a malformed include (%j)',
  (include) => {
    const messages = [{ role: 'user', content: 'hi' }];
    expect(validateRequest({ model: 'agent_test', messages, include }).valid).toBe(false);
  },
}));

type CreateRunArgs = {
  user?: Record<string, unknown>;
  tenantId?: string;
  appConfig?: Record<string, unknown>;
  requestBody?: Record<string, unknown>;
};
type ProcessStreamConfig = { configurable?: Record<string, unknown>; recursionLimit?: number };

function createMockReq(
  user?: Record<string, unknown>,
  body: Record<string, unknown> = {
    model: 'agent_test',
    messages: [{ role: 'user', content: 'hi' }],
    stream: false,
  },
) {
  return {
    body,
    user,
    on: jest.fn(),
  } as unknown as Parameters<typeof createAgentChatCompletion>[0];
}

function createMockRes() {
  const res: Record<string, unknown> = {
    setHeader: jest.fn(),
    flushHeaders: jest.fn(),
    write: jest.fn(),
    end: jest.fn(),
    headersSent: false,
  };
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res as unknown as Parameters<typeof createAgentChatCompletion>[1];
}

function getResponseMock(
  res: Parameters<typeof createAgentChatCompletion>[1],
  method: 'flushHeaders' | 'json' | 'setHeader' | 'status',
): jest.Mock {
  return res[method] as unknown as jest.Mock;
}

function expectRawFreeFilterError(
  res: Parameters<typeof createAgentChatCompletion>[1],
  rawValue: string,
  code: string | null = 'content_filter_block',
): void {
  expect(getResponseMock(res, 'status')).toHaveBeenCalledWith(400);
  const body = getResponseMock(res, 'json').mock.calls[0][0] as {
    error: { code: string | null; message: string; param: string | null; type: string };
  };
  expect(body.error).toMatchObject({
    code,
    param: null,
    type: 'invalid_request_error',
  });
  expect(body.error.message).not.toContain(rawValue);
  expect(JSON.stringify(body)).not.toContain(rawValue);
}

describe('createAgentChatCompletion - MCP permission user propagation', () => {
  let createRun: jest.Mock;
  let processStream: jest.Mock;
  let deps: ChatCompletionDependencies;

  beforeEach(() => {
    processStream = jest.fn().mockResolvedValue(undefined);
    createRun = jest.fn().mockResolvedValue({ processStream });

    deps = {
      getAgent: jest.fn().mockResolvedValue({
        id: 'agent_test',
        provider: 'openai',
        model: 'gpt-4o-mini',
        tools: [],
      }),
      initializeAgent: jest.fn().mockResolvedValue({
        id: 'agent_test',
        provider: 'openai',
        model: 'gpt-4o-mini',
        tools: [],
        attachments: [],
        toolContextMap: {},
        maxContextTokens: 1000,
        model_parameters: {},
      }),
      createRun: createRun as unknown as ChatCompletionDependencies['createRun'],
    };
  });

  it.each([false, true])(
    'enforces the exact model boundary for embedded callers: blocked=%s',
    async (blocked) => {
      deps.appConfig = {
        filters: {
          agentInstructions: {
            pii: {
              fields: ['instructions'],
              starterPatterns: [],
              customPatterns: [
                { id: 'private', label: 'private value', regex: 'PRIVATE-INSTRUCTION' },
              ],
            },
          },
        },
      };
      let provider: jest.SpyInstance | undefined;
      createRun.mockImplementationOnce(
        async ({
          modelCallbacks,
        }: Parameters<NonNullable<ChatCompletionDependencies['createRun']>>[0]) => {
          const model = new FakeChatModel({
            callbacks: modelCallbacks as CallbackHandlerMethods[] | undefined,
          });
          provider = jest.spyOn(model, '_generate');
          return {
            processStream: () =>
              model.invoke([
                new SystemMessage(blocked ? 'PRIVATE-INSTRUCTION' : 'safe instruction'),
              ]),
          };
        },
      );
      const req = createMockReq({ id: 'user-123' });
      const res = createMockRes();
      await createAgentChatCompletion(req, res, deps);
      expect(provider).toHaveBeenCalledTimes(blocked ? 0 : 1);
      if (blocked) expectRawFreeFilterError(res, 'PRIVATE-INSTRUCTION');
      else expect(getResponseMock(res, 'status')).not.toHaveBeenCalled();
    },
  );

  it.each([null, true, 'server_tool_results', ['unknown'], [3]])(
    'rejects malformed include before execution (%j)',
    async (include) => {
      const req = createMockReq(
        { id: 'user' },
        { model: 'agent_test', messages: [{ role: 'user', content: 'hi' }], include },
      );
      const res = createMockRes();
      expect(validateRequest(req.body).valid).toBe(false);
      await createAgentChatCompletion(req, res, deps);
      expect(getResponseMock(res, 'status')).toHaveBeenCalledWith(400);
      expect(createRun).not.toHaveBeenCalled();
    },
  );

  it('forwards the role-bearing safe user to createRun and configurable.user', async () => {
    const req = createMockReq({
      id: 'user-123',
      role: 'ADMIN',
      email: 'admin@example.com',
      password: 'secret',
    });

    await createAgentChatCompletion(req, createMockRes(), deps);

    expect(createRun).toHaveBeenCalledTimes(1);
    const runArgs = createRun.mock.calls[0][0] as CreateRunArgs;
    expect(runArgs.user).toMatchObject({ id: 'user-123', role: 'ADMIN' });
    // createSafeUser must strip sensitive fields.
    expect(runArgs.user).not.toHaveProperty('password');

    expect(processStream).toHaveBeenCalledTimes(1);
    const streamConfig = processStream.mock.calls[0][1] as ProcessStreamConfig;
    expect(streamConfig.configurable?.user).toMatchObject({ id: 'user-123', role: 'ADMIN' });
    expect(streamConfig.configurable?.user_id).toBe('user-123');
  });

  it('invokes the graph with the same resolved recursion limit the step-budget hook uses', async () => {
    deps.appConfig = { endpoints: { agents: { recursionLimit: 123 } } };

    await createAgentChatCompletion(
      createMockReq({ id: 'user-123', role: 'USER' }),
      createMockRes(),
      deps,
    );

    const streamConfig = processStream.mock.calls[0][1] as ProcessStreamConfig;
    expect(streamConfig.recursionLimit).toBe(123);
  });

  it('falls back to a bare id when no authenticated user is attached', async () => {
    const req = createMockReq(undefined);

    await createAgentChatCompletion(req, createMockRes(), deps);

    expect(createRun).toHaveBeenCalledTimes(1);
    const runArgs = createRun.mock.calls[0][0] as CreateRunArgs;
    expect(runArgs.user).toEqual({ id: 'api-user' });

    const streamConfig = processStream.mock.calls[0][1] as ProcessStreamConfig;
    // No role present → the runtime MCP check fails closed.
    expect(streamConfig.configurable?.user).toEqual({ id: 'api-user' });
    expect(streamConfig.configurable?.user).not.toHaveProperty('role');
  });

  it.each([
    { code_environment_mode: 'without_attached' },
    { code_workspaces: [{ environmentId: 'personal-vm', workspaceId: 'project-a' }] },
  ])('rejects code environment decision extensions it cannot persist: %o', async (extension) => {
    const res = createMockRes();
    const req = createMockReq(
      { id: 'user-123' },
      {
        model: 'agent_test',
        messages: [{ role: 'user', content: 'hi' }],
        conversation_id: 'conversation-123',
        ...extension,
      },
    );

    await createAgentChatCompletion(req, res, deps);

    expect(getResponseMock(res, 'status')).toHaveBeenCalledWith(400);
    expect(getResponseMock(res, 'json')).toHaveBeenCalledWith({
      error: expect.objectContaining({
        message: expect.stringContaining('cannot enforce a persisted conversation decision'),
      }),
    });
    expect(deps.initializeAgent).not.toHaveBeenCalled();
  });

  it('adapts runtime tool loading to the request-backed public dependency', async () => {
    const req = createMockReq({ id: 'user-123', role: 'USER' });
    const res = createMockRes();
    const loadAgentTools = jest.fn().mockResolvedValue({
      tools: [],
      toolContextMap: {},
    });
    deps.loadAgentTools = loadAgentTools;
    (deps.initializeAgent as jest.Mock).mockImplementation(
      async ({
        loadTools,
      }: {
        loadTools?: (params: Record<string, unknown>) => Promise<unknown>;
      }) => {
        await loadTools?.({
          provider: 'openai',
          agentId: 'agent_test',
          tools: ['tool-a'],
          model: 'gpt-4o-mini',
          tool_options: undefined,
          tool_resources: undefined,
          requestBody: { conversationId: 'conversation-123' },
          codeExecutionContext: { endpoint: 'openai' },
        });
        return {
          id: 'agent_test',
          provider: 'openai',
          model: 'gpt-4o-mini',
          tools: [],
          attachments: [],
          toolContextMap: {},
          maxContextTokens: 1000,
          model_parameters: {},
        };
      },
    );

    await createAgentChatCompletion(req, res, deps);

    expect(loadAgentTools).toHaveBeenCalledWith(
      expect.objectContaining({
        req,
        res,
        provider: 'openai',
        agentId: 'agent_test',
        tools: ['tool-a'],
        codeExecutionContext: { endpoint: 'openai' },
      }),
    );
  });

  it('threads the parent message id into the run and execution context', async () => {
    const req = createMockReq({ id: 'user-123', role: 'USER' }) as unknown as {
      body: Record<string, unknown>;
    };
    req.body.parent_message_id = 'parent-123';

    await createAgentChatCompletion(req as never, createMockRes(), deps);

    expect(deps.initializeAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        requestBody: expect.objectContaining({ parentMessageId: 'parent-123' }),
      }),
    );
    const runArgs = createRun.mock.calls[0][0] as CreateRunArgs;
    expect(runArgs.requestBody).toEqual(expect.objectContaining({ parentMessageId: 'parent-123' }));
    const streamConfig = processStream.mock.calls[0][1] as ProcessStreamConfig;
    expect(streamConfig.configurable?.requestBody).toEqual(runArgs.requestBody);
  });

  it('forwards the normalized MCP body to deferred execution loaders', async () => {
    const req = createMockReq({ id: 'user-123', role: 'USER' }) as unknown as {
      body: Record<string, unknown>;
    };
    req.body.stream = true;
    req.body.parent_message_id = 'parent-123';
    const loadTools = jest.fn().mockResolvedValue({ loadedTools: [] });
    deps.toolExecuteOptions = { loadTools };

    await createAgentChatCompletion(req as never, createMockRes(), deps);

    const runArgs = createRun.mock.calls[0][0] as CreateRunArgs & {
      customHandlers: Record<string, { handle: (event: string, data: unknown) => Promise<void> }>;
    };
    const streamConfig = processStream.mock.calls[0][1] as ProcessStreamConfig;
    const resolve = jest.fn();
    const reject = jest.fn();
    await runArgs.customHandlers[GraphEvents.ON_TOOL_EXECUTE].handle(GraphEvents.ON_TOOL_EXECUTE, {
      toolCalls: [{ id: 'tool-call-1', name: 'deferred_mcp_tool', args: {} }],
      agentId: 'agent_test',
      configurable: streamConfig.configurable,
      metadata: {},
      resolve,
      reject,
    });

    expect(loadTools).toHaveBeenCalledWith(
      ['deferred_mcp_tool'],
      'agent_test',
      expect.objectContaining({ requestBody: runArgs.requestBody }),
      undefined,
      processStream.mock.calls[0][1].signal,
      undefined,
    );
    expect(loadTools.mock.calls[0][4]).toBeInstanceOf(AbortSignal);
    await runArgs.customHandlers[GraphEvents.ON_TOOL_EXECUTE].handle(GraphEvents.ON_TOOL_EXECUTE, {
      toolCalls: [{ id: 'child-call', name: 'deferred_mcp_tool', args: {} }],
      agentId: 'agent_test',
      configurable: streamConfig.configurable,
      metadata: { run_id: 'detached-child' },
      resolve,
      reject,
    });
    expect(loadTools.mock.calls[1][4]).toBeUndefined();
  });

  it('uses the root parent sentinel when chat completions omit a parent id', async () => {
    const req = createMockReq({ id: 'user-123', role: 'USER' });

    await createAgentChatCompletion(req, createMockRes(), deps);

    expect(deps.initializeAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        requestBody: expect.objectContaining({
          parentMessageId: '00000000-0000-0000-0000-000000000000',
        }),
      }),
    );
  });

  it('omits an unavailable parent for an existing chat-completions conversation', async () => {
    const req = createMockReq({ id: 'user-123', role: 'USER' }) as unknown as {
      body: Record<string, unknown>;
    };
    req.body.conversation_id = 'conversation-123';

    await createAgentChatCompletion(req as never, createMockRes(), deps);

    const requestBody = (deps.initializeAgent as jest.Mock).mock.calls[0][0].requestBody;
    expect(requestBody).toEqual({
      messageId: expect.any(String),
      conversationId: 'conversation-123',
    });
    expect(requestBody).not.toHaveProperty('parentMessageId');
  });

  it('forwards appConfig and tenantId to createRun', async () => {
    const appConfig = {
      endpoints: {
        agents: { capabilities: ['execute_code'] },
      },
      langfuse: {
        publicKey: 'pk-tenant-1',
        secretKey: 'sk-tenant-1',
      },
      interfaceConfig: {
        modelSelect: true,
      },
      filters: {
        messages: {
          pii: {
            starterPatterns: [],
          },
        },
      },
      messageFilter: {
        pii: {
          starterPatterns: [],
        },
      },
    };
    deps.appConfig = appConfig as never;
    const req = createMockReq({
      id: 'user-123',
      tenantId: 'tenant-1',
      role: 'USER',
    });

    await createAgentChatCompletion(req, createMockRes(), deps);

    expect(createRun).toHaveBeenCalledTimes(1);
    const runArgs = createRun.mock.calls[0][0] as CreateRunArgs;
    expect(runArgs.tenantId).toBe('tenant-1');
    expect(runArgs.appConfig).toEqual({
      endpoints: appConfig.endpoints,
      filters: appConfig.filters,
      langfuse: appConfig.langfuse,
      messageFilter: appConfig.messageFilter,
    });
    expect(runArgs.appConfig).not.toHaveProperty('interfaceConfig');
  });

  it('forwards only the retention mode so forced-temporary runs stay untraced', async () => {
    deps.appConfig = {
      interfaceConfig: { modelSelect: true, retentionMode: 'ephemeral' },
    } as never;

    await createAgentChatCompletion(createMockReq({ id: 'user-123' }), createMockRes(), deps);

    const runArgs = createRun.mock.calls[0][0] as CreateRunArgs;
    expect(runArgs.appConfig).toEqual({ interfaceConfig: { retentionMode: 'ephemeral' } });
  });

  it('forwards the stateful environment allowlist from appConfig to agent initialization', async () => {
    deps.appConfig = {
      endpoints: {
        agents: {
          capabilities: ['execute_code', 'stateful_code_sessions'],
          statefulCodeSessions: { allowedEnvironments: ['user', 'agent-user'] },
        },
      },
    } as never;

    await createAgentChatCompletion(createMockReq({ id: 'user-123' }), createMockRes(), deps);

    expect(deps.initializeAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        codeEnvAvailable: true,
        statefulSessionsAvailable: true,
        allowedStatefulCodeEnvironments: ['user', 'agent-user'],
      }),
    );
  });

  it('mirrors the capabilities alone when the embedder wires no role lookup', async () => {
    deps.appConfig = {
      endpoints: { agents: { capabilities: ['file_search'] } },
    } as never;

    await createAgentChatCompletion(createMockReq({ id: 'user-123' }), createMockRes(), deps);

    expect(deps.initializeAgent).toHaveBeenCalledWith(
      expect.objectContaining({ fileSearchAvailable: true, codeEnvAvailable: false }),
    );
  });

  /** One role read answers both grants, so an embedder that wires
   *  `getRoleByName` pays for the pairing once and gets each flag separately. */
  it('pairs each capability with its own grant from a single role read', async () => {
    deps.appConfig = {
      endpoints: { agents: { capabilities: ['file_search', 'execute_code'] } },
    } as never;
    const getRoleByName = jest.fn().mockResolvedValue({
      name: 'USER',
      permissions: {
        [PermissionTypes.FILE_SEARCH]: { [Permissions.USE]: false },
        [PermissionTypes.RUN_CODE]: { [Permissions.USE]: true },
      },
    });
    deps.getRoleByName = getRoleByName as never;

    await createAgentChatCompletion(
      createMockReq({ id: 'user-123', role: 'USER' }),
      createMockRes(),
      deps,
    );

    expect(getRoleByName).toHaveBeenCalledTimes(1);
    expect(deps.initializeAgent).toHaveBeenCalledWith(
      expect.objectContaining({ fileSearchAvailable: false, codeEnvAvailable: true }),
    );
  });

  /** Provider-native search is a model parameter with no capability of its own,
   *  so an embedder that omits `appConfig` still gets the role gate. */
  it('wires the web search grant from the role lookup without appConfig', async () => {
    const getRoleByName = jest.fn().mockResolvedValue({
      name: 'USER',
      permissions: { [PermissionTypes.WEB_SEARCH]: { [Permissions.USE]: false } },
    });
    deps.getRoleByName = getRoleByName as never;

    await createAgentChatCompletion(
      createMockReq({ id: 'user-123', role: 'USER' }),
      createMockRes(),
      deps,
    );

    expect(getRoleByName).not.toHaveBeenCalled();
    const [[{ resolveWebSearchGrant }]] = (deps.initializeAgent as jest.Mock).mock.calls;
    await expect(resolveWebSearchGrant()).resolves.toBe(false);
    expect(getRoleByName).toHaveBeenCalledTimes(1);
  });

  it('wires no web search grant when the embedder supplies no role lookup', async () => {
    await createAgentChatCompletion(createMockReq({ id: 'user-123' }), createMockRes(), deps);

    expect(deps.initializeAgent).toHaveBeenCalledWith(
      expect.objectContaining({ resolveWebSearchGrant: undefined }),
    );
  });

  /** Unlike `resolveWebSearchGrant`, there is no default DB-backed resolution path
   *  for a linked agent — the embedder's resolver (and usage-recording flag) must
   *  reach `initializeAgent` verbatim or a linked agent silently loses its instructions. */
  it('forwards resolveLinkedInstructions and recordLinkedPromptUsage verbatim to initializeAgent', async () => {
    const resolveLinkedInstructions = jest.fn();
    deps.resolveLinkedInstructions = resolveLinkedInstructions as never;
    deps.recordLinkedPromptUsage = false;

    await createAgentChatCompletion(createMockReq({ id: 'user-123' }), createMockRes(), deps);

    expect(deps.initializeAgent).toHaveBeenCalledWith(
      expect.objectContaining({ resolveLinkedInstructions, recordLinkedPromptUsage: false }),
    );
  });

  it('preserves stateful scope policy status and code in an initialization error response', async () => {
    const policyError = Object.assign(
      new Error('Stateful code environment is not allowed by this deployment: conversation'),
      {
        code: ErrorTypes.STATEFUL_CODE_ENVIRONMENT_NOT_ALLOWED,
        status: 403,
        statusCode: 403,
      },
    );
    (deps.initializeAgent as jest.Mock).mockRejectedValueOnce(policyError);
    const res = createMockRes();

    await createAgentChatCompletion(createMockReq({ id: 'user-123' }), res, deps);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        message: policyError.message,
        type: 'invalid_request_error',
        param: null,
        code: ErrorTypes.STATEFUL_CODE_ENVIRONMENT_NOT_ALLOWED,
      },
    });
  });
});

describe('createAgentChatCompletion - provider error disclosure', () => {
  const rawValue = 'PRIVATE-PROVIDER-ECHO';
  let deps: ChatCompletionDependencies;

  beforeEach(() => {
    const processStream = jest.fn().mockRejectedValue(new Error(`Provider echoed ${rawValue}`));
    deps = {
      getAgent: jest.fn().mockResolvedValue({
        id: 'agent_test',
        provider: 'openai',
        model: 'gpt-4o-mini',
        tools: [],
      }),
      initializeAgent: jest.fn().mockResolvedValue({
        id: 'agent_test',
        provider: 'openai',
        model: 'gpt-4o-mini',
        tools: [],
        attachments: [],
        toolContextMap: {},
        maxContextTokens: 1000,
        model_parameters: {},
      }),
      createRun: jest.fn().mockResolvedValue({
        processStream,
      }) as unknown as ChatCompletionDependencies['createRun'],
      appConfig: {
        filters: {
          messages: {
            pii: {},
          },
        },
      },
    };
  });

  it('returns a generic non-streaming error when a provider echoes submitted content', async () => {
    const res = createMockRes();

    await createAgentChatCompletion(createMockReq(), res, deps);

    expect(getResponseMock(res, 'status')).toHaveBeenCalledWith(500);
    expect(getResponseMock(res, 'json')).toHaveBeenCalledWith({
      error: {
        code: null,
        message: 'An error occurred while processing the request',
        param: null,
        type: 'server_error',
      },
    });
    expect(JSON.stringify(getResponseMock(res, 'json').mock.calls)).not.toContain(rawValue);
  });

  it('returns a generic streaming error when a provider echoes submitted content', async () => {
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
    });
    const res = createMockRes();
    getResponseMock(res, 'flushHeaders').mockImplementation(() => {
      (res as unknown as { headersSent: boolean }).headersSent = true;
    });

    await createAgentChatCompletion(req, res, deps);

    const writes = (res.write as unknown as jest.Mock).mock.calls;
    expect(JSON.stringify(writes)).toContain('An error occurred while processing the request');
    expect(JSON.stringify(writes)).not.toContain(rawValue);
  });

  it('preserves the legacy non-streaming provider error when protection is inactive', async () => {
    deps.appConfig = undefined;
    const res = createMockRes();

    await createAgentChatCompletion(createMockReq(), res, deps);

    expect(getResponseMock(res, 'json')).toHaveBeenCalledWith({
      error: {
        code: null,
        message: `Provider echoed ${rawValue}`,
        param: null,
        type: 'server_error',
      },
    });
  });

  it.each<{ filters: FiltersConfig; policy: string }>([
    {
      policy: 'a management-only prompt',
      filters: { prompts: { pii: {} } },
    },
    {
      policy: 'an inert message',
      filters: { messages: { pii: { starterPatterns: [] } } },
    },
  ])('preserves the legacy provider error for $policy policy', async ({ filters }) => {
    deps.appConfig = { filters };
    const res = createMockRes();

    await createAgentChatCompletion(createMockReq(), res, deps);

    expect(getResponseMock(res, 'json')).toHaveBeenCalledWith({
      error: {
        code: null,
        message: `Provider echoed ${rawValue}`,
        param: null,
        type: 'server_error',
      },
    });
  });

  it('preserves the legacy streaming provider error when protection is inactive', async () => {
    deps.appConfig = undefined;
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
    });
    const res = createMockRes();
    getResponseMock(res, 'flushHeaders').mockImplementation(() => {
      (res as unknown as { headersSent: boolean }).headersSent = true;
    });

    await createAgentChatCompletion(req, res, deps);

    expect(JSON.stringify((res.write as unknown as jest.Mock).mock.calls)).toContain(
      `Provider echoed ${rawValue}`,
    );
  });

  it('reports a streaming provider error as an OpenAI error object, not assistant text', async () => {
    deps.appConfig = undefined;
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
    });
    const res = createMockRes();
    getResponseMock(res, 'flushHeaders').mockImplementation(() => {
      (res as unknown as { headersSent: boolean }).headersSent = true;
    });

    await createAgentChatCompletion(req, res, deps);

    const writes = (res.write as unknown as jest.Mock).mock.calls.map((call) => String(call[0]));
    const errorWrite = writes.find((line) => line.includes(rawValue));
    expect(JSON.parse(String(errorWrite).replace(/^data: /, ''))).toEqual({
      error: {
        message: `Provider echoed ${rawValue}`,
        type: 'server_error',
        param: null,
        code: null,
      },
    });
    expect(writes.some((line) => line.includes('"content"'))).toBe(false);
    expect(writes[writes.length - 1]).toBe('data: [DONE]\n\n');
  });
});

describe('createAgentChatCompletion - source-aware content protection', () => {
  let createRun: jest.Mock;
  let initializeAgent: jest.Mock;
  let getAgent: jest.Mock;
  let deps: ChatCompletionDependencies;

  beforeEach(() => {
    createRun = jest.fn().mockResolvedValue({
      processStream: jest.fn().mockResolvedValue(undefined),
    });
    initializeAgent = jest.fn().mockResolvedValue({
      id: 'agent_test',
      provider: 'openai',
      model: 'gpt-4o-mini',
      tools: [],
      attachments: [],
      toolContextMap: {},
      maxContextTokens: 1000,
      model_parameters: {},
    });
    getAgent = jest.fn().mockResolvedValue({
      id: 'agent_test',
      provider: 'openai',
      model: 'gpt-4o-mini',
      tools: [],
    });
    deps = {
      getAgent,
      initializeAgent,
      createRun: createRun as unknown as ChatCompletionDependencies['createRun'],
    };
  });

  it.each([false, true])(
    'rejects unsupported assistant output protection before agent lookup (stream=%s)',
    async (stream) => {
      const text = 'Synthetic test message';
      deps.appConfig = {
        config: { outputProtection: { version: 1, assistantText: { timeoutMs: 5_000 } } },
      };
      const req = createMockReq(undefined, {
        model: 'agent_test',
        messages: [{ role: 'user', content: text }],
        stream,
      });
      const res = createMockRes();

      await createAgentChatCompletion(req, res, deps);

      expectRawFreeFilterError(res, text, ErrorTypes.ASSISTANT_OUTPUT_UNSUPPORTED);
      expect(getResponseMock(res, 'flushHeaders')).not.toHaveBeenCalled();
      expect(getAgent).not.toHaveBeenCalled();
      expect(initializeAgent).not.toHaveBeenCalled();
      expect(createRun).not.toHaveBeenCalled();
    },
  );

  it('blocks submitted message content before agent lookup without echoing the value', async () => {
    const rawValue = 'PRIVATE-MESSAGE';
    const filters: FiltersConfig = {
      messages: {
        pii: {
          fields: ['text'],
          starterPatterns: [],
          customPatterns: [{ id: 'private', label: 'private value', regex: rawValue }],
        },
      },
    };
    deps.appConfig = { filters };
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [{ role: 'user', content: rawValue }],
      stream: true,
    });
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expectRawFreeFilterError(res, rawValue);
    expect(getAgent).not.toHaveBeenCalled();
    expect(initializeAgent).not.toHaveBeenCalled();
    expect(createRun).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'setHeader')).not.toHaveBeenCalled();
  });

  it('blocks submitted tool arguments before agent lookup', async () => {
    const rawValue = 'PRIVATE-TOOL-ARG';
    const filters: FiltersConfig = {
      toolArguments: {
        pii: {
          fields: ['arguments'],
          starterPatterns: [],
          customPatterns: [{ id: 'private', label: 'private value', regex: rawValue }],
        },
      },
    };
    deps.appConfig = { filters };
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'call_1',
              type: 'function',
              function: {
                name: 'lookup',
                arguments: JSON.stringify({ token: rawValue }),
              },
            },
          ],
        },
      ],
      stream: true,
    });
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expectRawFreeFilterError(res, rawValue);
    expect(getAgent).not.toHaveBeenCalled();
    expect(createRun).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'setHeader')).not.toHaveBeenCalled();
  });

  it('rejects structured tool arguments before lookup without echoing their content', async () => {
    const rawValue = 'PRIVATE-STRUCTURED-TOOL-ARG';
    const filters: FiltersConfig = {
      toolArguments: {
        pii: {
          fields: ['arguments'],
          starterPatterns: [],
          customPatterns: [{ id: 'private', label: 'private value', regex: rawValue }],
        },
      },
    };
    deps.appConfig = { filters };
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'call_1',
              type: 'function',
              function: {
                name: 'lookup',
                arguments: { token: rawValue },
              },
            },
          ],
        },
      ],
      stream: true,
    });
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expectRawFreeFilterError(res, rawValue, null);
    expect(getAgent).not.toHaveBeenCalled();
    expect(initializeAgent).not.toHaveBeenCalled();
    expect(createRun).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'setHeader')).not.toHaveBeenCalled();
  });

  it('blocks registered submitted model parameters before agent lookup', async () => {
    const rawValue = 'PRIVATE-MODEL-PARAMETER';
    const filters: FiltersConfig = {
      modelParameters: {
        pii: {
          fields: ['metadata'],
          starterPatterns: [],
          customPatterns: [{ id: 'private', label: 'private value', regex: rawValue }],
        },
      },
    };
    deps.appConfig = { filters };
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [{ role: 'user', content: 'safe' }],
      metadata: { trace: rawValue },
      stream: true,
    });
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expectRawFreeFilterError(res, rawValue);
    expect(getAgent).not.toHaveBeenCalled();
    expect(createRun).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'setHeader')).not.toHaveBeenCalled();
  });

  it('re-inspects initialized agent instructions before headers or run creation', async () => {
    const rawValue = 'PRIVATE-INITIALIZED-INSTRUCTION';
    const filters: FiltersConfig = {
      agentInstructions: {
        pii: {
          fields: ['instructions'],
          starterPatterns: [],
          customPatterns: [{ id: 'private', label: 'private value', regex: rawValue }],
        },
      },
    };
    deps.appConfig = { filters };
    initializeAgent.mockResolvedValue({
      id: 'agent_test',
      provider: 'openai',
      model: 'gpt-4o-mini',
      tools: [],
      instructions: `Persisted ${rawValue}`,
      attachments: [],
      toolContextMap: {},
      maxContextTokens: 1000,
      model_parameters: {},
    });
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [{ role: 'user', content: 'safe' }],
      stream: true,
    });
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expect(getAgent).toHaveBeenCalledTimes(1);
    expect(initializeAgent).toHaveBeenCalledTimes(1);
    expectRawFreeFilterError(res, rawValue);
    expect(createRun).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'setHeader')).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'flushHeaders')).not.toHaveBeenCalled();
  });

  it('re-inspects late-loaded tool definitions on nested pure subagents', async () => {
    const rawValue = 'PRIVATE-NESTED-TOOL-DEFINITION';
    const filters: FiltersConfig = {
      agentInstructions: {
        pii: {
          fields: ['description'],
          starterPatterns: [],
          customPatterns: [{ id: 'private', label: 'private value', regex: rawValue }],
        },
      },
    };
    deps.appConfig = { filters };
    const initializedAgentBase = {
      provider: 'openai',
      model: 'gpt-4o-mini',
      tools: [],
      attachments: [],
      requestAttachments: [],
      agentContextAttachments: [],
      toolContextMap: {},
      maxContextTokens: 1000,
      model_parameters: {},
    };
    initializeAgent.mockResolvedValue({
      ...initializedAgentBase,
      id: 'agent_test',
      subagentAgentConfigs: [
        {
          ...initializedAgentBase,
          id: 'agent_pure',
          subagentAgentConfigs: [
            {
              ...initializedAgentBase,
              id: 'agent_nested_pure',
              toolDefinitions: [
                {
                  name: 'nested_lookup',
                  description: rawValue,
                  parameters: { type: 'object' },
                },
              ],
            },
          ],
        },
      ],
    });
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [{ role: 'user', content: 'safe' }],
      stream: true,
    });
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expectRawFreeFilterError(res, rawValue);
    expect(createRun).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'setHeader')).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'flushHeaders')).not.toHaveBeenCalled();
  });

  it('re-inspects initialized agent-context attachments before headers or run creation', async () => {
    const rawValue = 'PRIVATE-INITIALIZED-FILE';
    const filters: FiltersConfig = {
      files: {
        pii: {
          fields: ['extracted_text'],
          starterPatterns: [],
          customPatterns: [{ id: 'private', label: 'private value', regex: rawValue }],
        },
      },
    };
    deps.appConfig = { filters };
    initializeAgent.mockResolvedValue({
      id: 'agent_test',
      provider: 'openai',
      model: 'gpt-4o-mini',
      tools: [],
      attachments: [],
      requestAttachments: [],
      agentContextAttachments: [
        {
          filename: 'context.txt',
          filepath: '/context.txt',
          text: `Persisted ${rawValue}`,
        },
      ],
      toolContextMap: {},
      maxContextTokens: 1000,
      model_parameters: {},
    });
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [{ role: 'user', content: 'safe' }],
      stream: true,
    });
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expect(getAgent).toHaveBeenCalledTimes(1);
    expect(initializeAgent).toHaveBeenCalledTimes(1);
    expectRawFreeFilterError(res, rawValue);
    expect(createRun).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'setHeader')).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'flushHeaders')).not.toHaveBeenCalled();
  });

  it('re-inspects the exact initialized dynamic tool context before headers or run creation', async () => {
    const rawValue = 'PRIVATE-DYNAMIC-TOOL-CONTEXT';
    const filters: FiltersConfig = {
      files: {
        pii: {
          fields: ['content'],
          starterPatterns: [],
          customPatterns: [{ id: 'private', label: 'private value', regex: rawValue }],
        },
      },
    };
    deps.appConfig = { filters };
    initializeAgent.mockResolvedValue({
      id: 'agent_test',
      provider: 'openai',
      model: 'gpt-4o-mini',
      tools: [],
      attachments: [],
      requestAttachments: [],
      agentContextAttachments: [],
      dynamicToolContextMap: {
        ignored: 42,
        empty: '',
        files: `  Persisted ${rawValue}  `,
      },
      toolContextMap: {},
      maxContextTokens: 1000,
      model_parameters: {},
    });
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [{ role: 'user', content: 'safe' }],
      stream: true,
    });
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expectRawFreeFilterError(res, rawValue);
    expect(createRun).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'setHeader')).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'flushHeaders')).not.toHaveBeenCalled();
  });

  it('fails closed on opaque file input before agent lookup', async () => {
    const filters: FiltersConfig = {
      files: {
        pii: {
          fields: ['content'],
          starterPatterns: [],
          uninspectable: 'block',
        },
      },
    };
    deps.appConfig = { filters };
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [
        {
          role: 'user',
          content: [{ type: 'input_file', file_id: 'file-private-reference' }],
        },
      ],
      stream: true,
    });
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expectRawFreeFilterError(res, 'file-private-reference', 'content_filter_uninspectable');
    expect(getAgent).not.toHaveBeenCalled();
    expect(createRun).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'setHeader')).not.toHaveBeenCalled();
  });

  it('fails closed when protected nested message content exceeds traversal limits', async () => {
    let nested: Record<string, unknown> = { value: 'safe' };
    for (let depth = 0; depth < 30; depth++) {
      nested = { nested };
    }
    const filters: FiltersConfig = {
      messages: {
        pii: {
          fields: ['content_part'],
          starterPatterns: ['sk_prefix'],
        },
      },
    };
    deps.appConfig = { filters };
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'safe', payload: nested }],
        },
      ],
      stream: true,
    });
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expectRawFreeFilterError(res, 'safe', 'content_filter_uninspectable');
    expect(getAgent).not.toHaveBeenCalled();
    expect(createRun).not.toHaveBeenCalled();
    expect(getResponseMock(res, 'setHeader')).not.toHaveBeenCalled();
  });

  it('keeps filtering disabled when both policies are omitted', async () => {
    const rawValue = 'PRIVATE-UNFILTERED';
    deps.appConfig = {
      endpoints: {
        agents: { capabilities: [] },
      },
    };
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [{ role: 'user', content: rawValue }],
      metadata: { trace: rawValue },
      stream: true,
    });
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expect(getAgent).toHaveBeenCalledTimes(1);
    expect(initializeAgent).toHaveBeenCalledTimes(1);
    expect(createRun).toHaveBeenCalledTimes(1);
    expect(getResponseMock(res, 'setHeader')).toHaveBeenCalled();
    expect(getResponseMock(res, 'status')).not.toHaveBeenCalledWith(400);
  });

  it('applies the legacy message filter with an OpenAI-format raw-free error', async () => {
    const rawValue = 'sk-private-legacy-token';
    deps.appConfig = {
      messageFilter: {
        pii: {
          starterPatterns: ['sk_prefix'],
        },
      },
    };
    const req = createMockReq(undefined, {
      model: 'agent_test',
      messages: [{ role: 'user', content: rawValue }],
      stream: true,
    });
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expectRawFreeFilterError(res, rawValue, 'message_filter_pii_block');
    expect(getAgent).not.toHaveBeenCalled();
    expect(createRun).not.toHaveBeenCalled();
  });
});

describe('convertMessages', () => {
  it('clones tool_calls and strips caller-supplied mcpServerName', () => {
    const rawCall = {
      id: 'call_spoof',
      type: 'function' as const,
      function: { name: 'legacy_mcp_tool_mcp_bar', arguments: '{}' },
      mcpServerName: 'bar',
    };
    const converted = convertMessages([
      {
        role: 'assistant',
        content: '',
        tool_calls: [rawCall],
      },
    ]) as Array<{ tool_calls?: Array<Record<string, unknown>> }>;

    expect(converted[0].tool_calls?.[0]).toEqual({
      id: 'call_spoof',
      type: 'function',
      function: { name: 'legacy_mcp_tool_mcp_bar', arguments: '{}' },
    });
    expect(converted[0].tool_calls?.[0]).not.toHaveProperty('mcpServerName');
    expect(rawCall.mcpServerName).toBe('bar');
  });
});

describe('mergeLeadingSystemMessages', () => {
  it('moves the client system prompt behind the agent instructions', () => {
    const result = mergeLeadingSystemMessages(
      [
        { role: 'system', content: 'Answer in German.' },
        { role: 'user', content: 'Hello' },
      ],
      'You are a librarian.',
    );

    expect(result.instructions).toBe('You are a librarian.\n\nAnswer in German.');
    expect(result.messages).toEqual([{ role: 'user', content: 'Hello' }]);
  });

  it('uses the client system prompt alone when the agent has no instructions', () => {
    const result = mergeLeadingSystemMessages(
      [
        { role: 'system', content: 'Answer in German.' },
        { role: 'user', content: 'Hello' },
      ],
      undefined,
    );

    expect(result.instructions).toBe('Answer in German.');
    expect(result.messages).toEqual([{ role: 'user', content: 'Hello' }]);
  });

  it('merges consecutive leading system messages and text parts', () => {
    const result = mergeLeadingSystemMessages(
      [
        { role: 'system', content: 'First.' },
        {
          role: 'system',
          content: [
            { type: 'text', text: 'Second,' },
            { type: 'text', text: 'in parts.' },
          ],
        },
        { role: 'user', content: 'Hello' },
      ],
      'Agent.',
    );

    expect(result.instructions).toBe('Agent.\n\nFirst.\n\nSecond,\nin parts.');
    expect(result.messages).toEqual([{ role: 'user', content: 'Hello' }]);
  });

  it('leaves system messages after the first non-system message in place', () => {
    const messages = [
      { role: 'user', content: 'Hello' },
      { role: 'system', content: 'Late instruction.' },
    ];
    const result = mergeLeadingSystemMessages(messages, 'Agent.');

    expect(result.instructions).toBe('Agent.');
    expect(result.messages).toBe(messages);
  });

  it('keeps a leading system message with non-text content in place', () => {
    const messages = [
      {
        role: 'system',
        content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }],
      },
      { role: 'user', content: 'Hello' },
    ];
    const result = mergeLeadingSystemMessages(messages, 'Agent.');

    expect(result.instructions).toBe('Agent.');
    expect(result.messages).toBe(messages);
  });

  it('drops empty system messages without inventing instructions', () => {
    const result = mergeLeadingSystemMessages(
      [
        { role: 'system', content: '' },
        { role: 'user', content: 'Hello' },
      ],
      undefined,
    );

    expect(result.instructions).toBeUndefined();
    expect(result.messages).toEqual([{ role: 'user', content: 'Hello' }]);
  });
});

describe('createAgentChatCompletion - leading system message folding', () => {
  it('folds leading system messages into agent instructions without mutating the initialized agent', async () => {
    const processStream = jest.fn().mockResolvedValue(undefined);
    const createRun = jest.fn().mockResolvedValue({ processStream });
    const initializedAgent = {
      id: 'agent_test',
      provider: 'openai',
      model: 'gpt-4o-mini',
      tools: [],
      attachments: [],
      toolContextMap: {},
      maxContextTokens: 4096,
      instructions: 'You are a librarian.',
    };
    const deps: ChatCompletionDependencies = {
      getAgent: jest.fn().mockResolvedValue({
        id: 'agent_test',
        provider: 'openai',
        model: 'gpt-4o-mini',
        tools: [],
      }),
      initializeAgent: jest.fn().mockResolvedValue(initializedAgent),
      createRun,
    };

    await createAgentChatCompletion(
      createMockReq(
        { id: 'user_1', role: 'USER' },
        {
          model: 'agent_test',
          messages: [
            { role: 'system', content: 'Answer in German.' },
            { role: 'user', content: 'Hello' },
          ],
          stream: false,
        },
      ),
      createMockRes(),
      deps,
    );

    expect(createRun).toHaveBeenCalledTimes(1);
    const runArg = createRun.mock.calls[0][0] as {
      agents: Array<{ instructions?: string }>;
      messages: unknown[];
    };
    expect(runArg.agents[0].instructions).toBe('You are a librarian.\n\nAnswer in German.');
    const runMessages = runArg.messages as BaseMessage[];
    expect(runMessages.map((message) => message.getType())).toEqual(['human']);
    expect(runMessages[0].content).toBe('Hello');
    expect(processStream.mock.calls[0][0]).toEqual({ messages: runMessages });
    expect(initializedAgent.instructions).toBe('You are a librarian.');
  });
});

describe('createAgentChatCompletion - LangChain run input', () => {
  let createRun: jest.Mock;
  let processStream: jest.Mock;
  let deps: ChatCompletionDependencies;

  beforeEach(() => {
    processStream = jest.fn().mockResolvedValue(undefined);
    createRun = jest.fn().mockResolvedValue({ processStream });

    deps = {
      getAgent: jest.fn().mockResolvedValue({
        id: 'agent_test',
        provider: 'openai',
        model: 'gpt-4o-mini',
        tools: [],
      }),
      initializeAgent: jest.fn().mockResolvedValue({
        id: 'agent_test',
        provider: 'openai',
        model: 'gpt-4o-mini',
        tools: [],
        attachments: [],
        toolContextMap: {},
        maxContextTokens: 1000,
        model_parameters: {},
      }),
      createRun: createRun as unknown as ChatCompletionDependencies['createRun'],
    };
  });

  async function runWithMessages(messages: unknown[]): Promise<BaseMessage[]> {
    const req = createMockReq(
      { id: 'user-123', role: 'USER' },
      { model: 'agent_test', messages, stream: false },
    );
    await createAgentChatCompletion(req, createMockRes(), deps);
    expect(createRun).toHaveBeenCalledTimes(1);
    return (createRun.mock.calls[0][0] as { messages: BaseMessage[] }).messages;
  }

  it('passes BaseMessage instances into the run, not role-tagged plain objects', async () => {
    const messages = await runWithMessages([
      { role: 'user', content: 'hi' },
      { role: 'system', content: 'be brief' },
    ]);

    for (const message of messages) {
      expect(isBaseMessage(message)).toBe(true);
      expect(typeof message.getType).toBe('function');
    }
    expect(messages.map((message) => message.getType())).toEqual(['human', 'system']);

    const streamInput = processStream.mock.calls[0][0] as { messages: BaseMessage[] };
    expect(streamInput.messages).toBe(messages);
  });

  it('rebuilds an assistant tool call and its result as AIMessage/ToolMessage', async () => {
    const messages = await runWithMessages([
      { role: 'user', content: '目前我們資料庫有什麼模型' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'sql_query', arguments: '{"question":"list models"}' },
          },
        ],
      },
      { role: 'tool', content: 'rows...', tool_call_id: 'call_1', name: 'sql_query' },
    ]);

    expect(messages.map((message) => message.getType())).toEqual(['human', 'ai', 'tool']);

    const assistant = messages[1] as AIMessage;
    expect(assistant.tool_calls).toEqual([
      { id: 'call_1', name: 'sql_query', args: { question: 'list models' }, type: 'tool_call' },
    ]);

    const toolMessage = messages[2] as ToolMessage;
    expect(toolMessage.tool_call_id).toBe('call_1');
    expect(toolMessage.content).toBe('rows...');
  });

  it('keeps a tool call whose arguments are not valid JSON', async () => {
    const messages = await runWithMessages([
      { role: 'user', content: 'hi' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          { id: 'call_1', type: 'function', function: { name: 'sql_query', arguments: '{"que' } },
        ],
      },
    ]);

    expect((messages[1] as AIMessage).tool_calls).toEqual([
      { id: 'call_1', name: 'sql_query', args: {}, type: 'tool_call' },
    ]);
  });

  it('preserves multimodal user content as content blocks', async () => {
    const messages = await runWithMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'what is this' },
          { type: 'image_url', image_url: { url: 'https://example.com/a.png' } },
        ],
      },
    ]);

    expect(messages[0].getType()).toBe('human');
    expect(messages[0].content).toEqual([
      { type: 'text', text: 'what is this' },
      { type: 'image_url', image_url: { url: 'https://example.com/a.png' } },
    ]);
  });

  it('rejects a tool message with no tool_call_id instead of building a broken ToolMessage', async () => {
    const req = createMockReq(
      { id: 'user-123', role: 'USER' },
      {
        model: 'agent_test',
        messages: [
          { role: 'user', content: 'hi' },
          { role: 'tool', content: 'rows...' },
        ],
        stream: false,
      },
    );
    const res = createMockRes();

    await createAgentChatCompletion(req, res, deps);

    expect(getResponseMock(res, 'status')).toHaveBeenCalledWith(400);
    expect(createRun).not.toHaveBeenCalled();
  });
});

describe('createAgentChatCompletion - client-side tools', () => {
  let createRun: jest.Mock;
  let processStream: jest.Mock;
  let deps: ChatCompletionDependencies;
  let agentTools: unknown[];

  const WEATHER_TOOL = {
    type: 'function',
    function: {
      name: 'get_weather',
      description: 'Get weather for a city',
      parameters: {
        type: 'object',
        properties: { city: { type: 'string' } },
        required: ['city'],
      },
    },
  };

  beforeEach(() => {
    agentTools = [];
    processStream = jest.fn().mockResolvedValue(undefined);
    createRun = jest.fn().mockResolvedValue({ processStream });

    deps = {
      getAgent: jest.fn().mockResolvedValue({
        id: 'agent_test',
        provider: 'openai',
        model: 'gpt-4o-mini',
        tools: [],
      }),
      initializeAgent: jest.fn().mockImplementation(async () => ({
        id: 'agent_test',
        provider: 'openai',
        model: 'gpt-4o-mini',
        tools: agentTools,
        attachments: [],
        toolContextMap: {},
        maxContextTokens: 1000,
        model_parameters: {},
      })),
      createRun: createRun as unknown as ChatCompletionDependencies['createRun'],
    };
  });

  function requestWith(body: Record<string, unknown>) {
    return createMockReq(
      { id: 'user-123', role: 'USER' },
      {
        model: 'agent_test',
        messages: [{ role: 'user', content: 'weather in Taipei?' }],
        stream: false,
        ...body,
      },
    );
  }

  /** Drives the graph's tool dispatch the way ToolNode does: hand the batch to
   *  the host handler, then unwind with whatever it rejected. */
  function dispatchToolCall(toolCalls: Array<{ id: string; name: string; args: object }>): void {
    processStream.mockImplementation(async () => {
      const handlers = (
        createRun.mock.calls[0][0] as { customHandlers: Record<string, EventHandler> }
      ).customHandlers;
      let rejection: unknown;
      handlers.on_tool_execute.handle('on_tool_execute', {
        toolCalls,
        reject: (error: unknown) => {
          rejection = error;
        },
      });
      throw rejection ?? new Error('handler did not reject');
    });
  }

  it('binds caller tools as schema-only definitions instead of executable tools', async () => {
    const res = createMockRes();
    await createAgentChatCompletion(requestWith({ tools: [WEATHER_TOOL] }), res, deps);

    const runAgent = (createRun.mock.calls[0][0] as { agents: Array<Record<string, unknown>> })
      .agents[0];
    expect(runAgent.toolDefinitions).toEqual([
      {
        name: 'get_weather',
        description: 'Get weather for a city',
        parameters: WEATHER_TOOL.function.parameters,
      },
    ]);
    expect(runAgent.tools).toEqual([]);
  });

  it('returns the tool call to the caller instead of executing it', async () => {
    dispatchToolCall([{ id: 'call_1', name: 'get_weather', args: { city: 'Taipei' } }]);
    const res = createMockRes();

    await createAgentChatCompletion(requestWith({ tools: [WEATHER_TOOL] }), res, deps);

    const body = getResponseMock(res, 'json').mock.calls[0][0] as ChatCompletionResponse;
    expect(body.choices[0].finish_reason).toBe('tool_calls');
    expect(body.choices[0].message.tool_calls).toEqual([
      {
        id: 'call_1',
        type: 'function',
        function: { name: 'get_weather', arguments: '{"city":"Taipei"}' },
      },
    ]);
    expect(getResponseMock(res, 'status')).not.toHaveBeenCalledWith(500);
  });

  it('streams the tool call and closes with a tool_calls finish reason', async () => {
    dispatchToolCall([{ id: 'call_1', name: 'get_weather', args: { city: 'Taipei' } }]);
    const res = createMockRes();

    await createAgentChatCompletion(
      requestWith({ tools: [WEATHER_TOOL], stream: true }),
      res,
      deps,
    );

    const written = (res.write as unknown as jest.Mock).mock.calls.map((call) => String(call[0]));
    const toolChunk = written.find((chunk) => chunk.includes('"tool_calls"'));
    expect(toolChunk).toContain('"name":"get_weather"');
    expect(toolChunk).toContain('{\\"city\\":\\"Taipei\\"}');
    expect(written.some((chunk) => chunk.includes('"finish_reason":"tool_calls"'))).toBe(true);
    expect(written.some((chunk) => chunk.includes('Error:'))).toBe(false);
  });

  it('leaves tools unbound when tool_choice is none', async () => {
    const res = createMockRes();
    await createAgentChatCompletion(
      requestWith({ tools: [WEATHER_TOOL], tool_choice: 'none' }),
      res,
      deps,
    );

    const runAgent = (createRun.mock.calls[0][0] as { agents: Array<Record<string, unknown>> })
      .agents[0];
    expect(runAgent.toolDefinitions).toBeUndefined();
  });

  it('rejects a tool_choice the graph cannot honor rather than downgrading it', async () => {
    const res = createMockRes();
    await createAgentChatCompletion(
      requestWith({ tools: [WEATHER_TOOL], tool_choice: 'required' }),
      res,
      deps,
    );

    expect(getResponseMock(res, 'status')).toHaveBeenCalledWith(400);
    expect(createRun).not.toHaveBeenCalled();
  });

  it('rejects a malformed tool entry', async () => {
    const res = createMockRes();
    await createAgentChatCompletion(
      requestWith({ tools: [{ type: 'function', function: {} }] }),
      res,
      deps,
    );

    expect(getResponseMock(res, 'status')).toHaveBeenCalledWith(400);
    expect(createRun).not.toHaveBeenCalled();
  });

  it('refuses caller tools when the target agent has tools of its own', async () => {
    agentTools = [{ name: 'web_search' }];
    const res = createMockRes();

    await createAgentChatCompletion(requestWith({ tools: [WEATHER_TOOL] }), res, deps);

    expect(getResponseMock(res, 'status')).toHaveBeenCalledWith(400);
    expect(createRun).not.toHaveBeenCalled();
  });

  it('replays tool calls with a thought signature on Gemini 3 on Vertex AI only', async () => {
    const replay = {
      messages: [
        { role: 'user', content: 'Generate it' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            { id: 'c1', type: 'function', function: { name: 'a', arguments: '{}' } },
            { id: 'c2', type: 'function', function: { name: 'b', arguments: '{}' } },
          ],
        },
        { role: 'tool', tool_call_id: 'c1', name: 'a', content: 'r1' },
        { role: 'tool', tool_call_id: 'c2', name: 'b', content: 'r2' },
      ],
    };
    const replayedSignatures = async (provider: string, model: string) => {
      createRun.mockClear();
      (deps.initializeAgent as jest.Mock).mockImplementation(async () => ({
        id: 'agent_test',
        provider,
        model,
        tools: [],
        attachments: [],
        toolContextMap: {},
        maxContextTokens: 1000,
        model_parameters: {},
      }));
      await createAgentChatCompletion(requestWith(replay), createMockRes(), deps);
      const { messages } = createRun.mock.calls[0][0] as { messages: BaseMessage[] };
      return messages[1].additional_kwargs.signatures;
    };

    await expect(replayedSignatures('vertexai', 'gemini-3.5-flash')).resolves.toEqual([
      'skip_thought_signature_validator',
      'skip_thought_signature_validator',
    ]);
    await expect(replayedSignatures('vertexai', 'gemini-2.5-pro')).resolves.toBeUndefined();
    await expect(replayedSignatures('google', 'gemini-3.5-flash')).resolves.toBeUndefined();
    await expect(replayedSignatures('openAI', 'gpt-5.4-mini')).resolves.toBeUndefined();
  });

  it('leaves caller schemas as sent on the Gemini API', async () => {
    (deps.initializeAgent as jest.Mock).mockImplementation(async () => ({
      id: 'agent_test',
      provider: 'google',
      model: 'gemini-3.5-flash',
      tools: [],
      attachments: [],
      toolContextMap: {},
      maxContextTokens: 1000,
      model_parameters: {},
    }));
    const parameters = {
      type: 'object',
      properties: { value: { anyOf: [{}, { type: 'null' }] } },
    };

    await createAgentChatCompletion(
      requestWith({ tools: [{ type: 'function', function: { name: 'tool', parameters } }] }),
      createMockRes(),
      deps,
    );

    const runAgent = (createRun.mock.calls[0][0] as { agents: Array<Record<string, unknown>> })
      .agents[0];
    expect(runAgent.toolDefinitions).toEqual([{ name: 'tool', parameters }]);
  });

  it("reduces caller schemas to Gemini's subset on Vertex AI, which rejects untyped values", async () => {
    (deps.initializeAgent as jest.Mock).mockImplementation(async () => ({
      id: 'agent_test',
      provider: 'vertexai',
      model: 'gemini-3.5-flash',
      tools: [],
      attachments: [],
      toolContextMap: {},
      maxContextTokens: 1000,
      model_parameters: {},
    }));
    const generateFile = {
      type: 'function',
      function: {
        name: 'generate_file',
        parameters: {
          type: 'object',
          properties: {
            value: { anyOf: [{}, { type: 'null' }], default: null },
            format: {
              anyOf: [{ type: 'string' }, { type: 'integer' }],
              additionalProperties: false,
            },
          },
        },
      },
    };
    const res = createMockRes();

    await createAgentChatCompletion(requestWith({ tools: [generateFile] }), res, deps);

    const runAgent = (createRun.mock.calls[0][0] as { agents: Array<Record<string, unknown>> })
      .agents[0];
    expect(runAgent.toolDefinitions).toEqual([
      {
        name: 'generate_file',
        parameters: {
          type: 'object',
          properties: {
            value: {
              default: null,
              nullable: true,
              anyOf: [
                { anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }] },
                { type: 'null' },
              ],
            },
            format: { type: 'string' },
          },
        },
      },
    ]);
  });
});

it.each(['id\nrest', 'id\r', 'id\u0000'])('refuses a parent_message_id of %j', (id) => {
  const messages = [{ role: 'user', content: 'hi' }];
  expect(validateRequest({ model: 'agent_test', messages, parent_message_id: id })).toEqual({
    valid: false,
    error: expect.stringContaining('parent_message_id'),
  });
});
