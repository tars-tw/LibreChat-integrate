import { EModelEndpoint } from 'librechat-data-provider';
import type { AnthropicClientOptions } from '@librechat/agents';
import type { BaseInitializeParams, ServerRequest } from '~/types';
import { invalidateTarsSysConfigCache } from '~/tars/sysconfig';
import { FINE_GRAINED_TOOL_STREAMING_BETA } from './helpers';

const mockRequireTarsLiteLLMRoute = jest.fn().mockResolvedValue(null);
jest.mock('~/tars/litellm', () => ({
  ...jest.requireActual('~/tars/litellm'),
  requireTarsLiteLLMRoute: (...args: unknown[]) => mockRequireTarsLiteLLMRoute(...args),
}));

import { initializeAnthropic } from './initialize';

const getDefaultHeaders = (llmConfig: unknown): Record<string, string> =>
  ((llmConfig as AnthropicClientOptions).clientOptions?.defaultHeaders ?? {}) as Record<
    string,
    string
  >;

function createParams(
  endpointsConfig: Record<string, unknown>,
  env: Record<string, string | undefined> = {},
): { params: BaseInitializeParams; restore: () => void } {
  const savedEnv: Record<string, string | undefined> = {};
  for (const key of Object.keys(env)) {
    savedEnv[key] = process.env[key];
  }
  Object.assign(process.env, env);

  const params: BaseInitializeParams = {
    req: {
      user: { id: 'user-42' },
      body: { conversationId: 'convo-xyz' },
      config: { endpoints: endpointsConfig },
    } as unknown as ServerRequest,
    endpoint: EModelEndpoint.anthropic,
    model_parameters: { model: 'claude-sonnet-4-5' },
    db: {
      getUserKey: jest.fn(),
      getUserKeyValues: jest.fn(),
    },
  };

  const restore = () => {
    for (const key of Object.keys(env)) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  };

  return { params, restore };
}

describe('initializeAnthropic – custom headers', () => {
  it('threads configured headers into clientOptions.defaultHeaders without resolving placeholders', async () => {
    const { params, restore } = createParams(
      {
        [EModelEndpoint.anthropic]: {
          headers: { 'X-Conversation-Id': '{{LIBRECHAT_BODY_CONVERSATIONID}}' },
        },
      },
      { ANTHROPIC_API_KEY: 'sk-ant-test', ANTHROPIC_REVERSE_PROXY: 'https://gateway.example.com' },
    );

    try {
      const result = await initializeAnthropic(params);
      const defaultHeaders = getDefaultHeaders(result.llmConfig);
      /** Placeholder kept intact — resolved at request time, not init time */
      expect(defaultHeaders['X-Conversation-Id']).toBe('{{LIBRECHAT_BODY_CONVERSATIONID}}');
      /** Provider-managed beta header preserved alongside the custom header */
      expect(defaultHeaders['anthropic-beta']).toBe(FINE_GRAINED_TOOL_STREAMING_BETA);
      /** Reverse proxy still wired through native Anthropic config */
      expect(result.llmConfig).toHaveProperty('anthropicApiUrl', 'https://gateway.example.com');
    } finally {
      restore();
    }
  });

  it('merges endpoints.all headers beneath endpoint-specific headers', async () => {
    const { params, restore } = createParams(
      {
        all: { headers: { 'X-Common': 'all', 'X-Override': 'all' } },
        [EModelEndpoint.anthropic]: { headers: { 'X-Override': 'anthropic' } },
      },
      { ANTHROPIC_API_KEY: 'sk-ant-test' },
    );

    try {
      const result = await initializeAnthropic(params);
      const defaultHeaders = getDefaultHeaders(result.llmConfig);
      expect(defaultHeaders['X-Common']).toBe('all');
      expect(defaultHeaders['X-Override']).toBe('anthropic');
    } finally {
      restore();
    }
  });

  it('leaves defaultHeaders provider-managed when no custom headers are configured', async () => {
    const { params, restore } = createParams(
      { [EModelEndpoint.anthropic]: {} },
      { ANTHROPIC_API_KEY: 'sk-ant-test' },
    );

    try {
      const result = await initializeAnthropic(params);
      expect(getDefaultHeaders(result.llmConfig)).toEqual({
        'anthropic-beta': FINE_GRAINED_TOOL_STREAMING_BETA,
      });
    } finally {
      restore();
    }
  });
});

describe('initializeAnthropic – pwc_tars models through LiteLLM', () => {
  const route = { baseURL: 'http://litellm:4000', apiKey: 'sk-shared' };
  const noUserKeyError = () => new Error(JSON.stringify({ type: 'no_user_key' }));

  afterEach(() => {
    jest.clearAllMocks();
    mockRequireTarsLiteLLMRoute.mockResolvedValue(null);
  });

  const transportOf = (result: { llmConfig: unknown }) =>
    result.llmConfig as {
      apiKey?: string;
      anthropicApiUrl?: string;
      clientOptions?: { baseURL?: string; defaultHeaders?: Record<string, string> };
    };

  it('replaces the personal key with the gateway key and points the client at it', async () => {
    mockRequireTarsLiteLLMRoute.mockResolvedValue(route);
    const { params, restore } = createParams({}, { ANTHROPIC_API_KEY: 'user_provided' });
    (params.req as unknown as { user: Record<string, unknown> }).user.tarsId = 'tars-7';
    try {
      const result = transportOf(await initializeAnthropic(params));
      expect(result.apiKey).toBe('sk-shared');
      expect(result.anthropicApiUrl).toBe('http://litellm:4000');
      expect(result.clientOptions?.baseURL).toBe('http://litellm:4000');
      expect(result.clientOptions?.defaultHeaders).toMatchObject({
        'x-litellm-tags': 'app=librechat',
        'x-litellm-customer-id': 'tars-7',
      });
    } finally {
      restore();
    }
    expect(mockRequireTarsLiteLLMRoute).toHaveBeenCalledWith('claude-sonnet-4-5');
    expect(params.db.getUserKey).not.toHaveBeenCalled();
  });

  it('refuses a model the gateway does not serve before reading any personal key', async () => {
    mockRequireTarsLiteLLMRoute.mockRejectedValue(new Error('Model "x" is not available'));
    const { params, restore } = createParams({}, { ANTHROPIC_API_KEY: 'user_provided' });
    try {
      await expect(initializeAnthropic(params)).rejects.toThrow('Model "x" is not available');
    } finally {
      restore();
    }
    expect(params.db.getUserKey).not.toHaveBeenCalled();
  });

  it('takes the gateway over Vertex AI for a model it serves', async () => {
    mockRequireTarsLiteLLMRoute.mockResolvedValue(route);
    const { params, restore } = createParams(
      {
        [EModelEndpoint.anthropic]: {
          vertexConfig: { enabled: true, region: 'us-east5', projectId: 'p1' },
        },
      },
      { ANTHROPIC_API_KEY: 'user_provided' },
    );
    try {
      const result = await initializeAnthropic(params);
      expect(transportOf(result).apiKey).toBe('sk-shared');
      expect(result.llmConfig).not.toHaveProperty('createClient');
    } finally {
      restore();
    }
    expect(params.db.getUserKey).not.toHaveBeenCalled();
  });

  it('keeps a model the gateway does not serve on the env key, as upstream', async () => {
    const { params, restore } = createParams({}, { ANTHROPIC_API_KEY: 'sk-ant-env' });
    try {
      const result = transportOf(await initializeAnthropic(params));
      expect(result.apiKey).toBe('sk-ant-env');
      expect(result.clientOptions?.defaultHeaders).not.toHaveProperty('x-litellm-tags');
    } finally {
      restore();
    }
  });

  it('asks an unrouted model for the personal key, with no pwc_tars fallback', async () => {
    const { params, restore } = createParams({}, { ANTHROPIC_API_KEY: 'user_provided' });
    (params.db.getUserKey as jest.Mock).mockRejectedValue(noUserKeyError());
    try {
      await expect(initializeAnthropic(params)).rejects.toThrow('no_user_key');
    } finally {
      restore();
    }
  });
});
