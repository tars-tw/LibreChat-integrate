import { EModelEndpoint } from 'librechat-data-provider';
import type { AnthropicClientOptions } from '@librechat/agents';
import type { BaseInitializeParams, ServerRequest } from '~/types';
import { invalidateTarsSysConfigCache } from '~/tars/sysconfig';
import { FINE_GRAINED_TOOL_STREAMING_BETA } from './helpers';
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

/** pwc_tars's sys_config listing, holding `rows` as its active parameters. */
function stubSysConfig(rows: Record<string, string>): void {
  process.env.TARS_AUTH_URL = 'http://tars.test';
  invalidateTarsSysConfigCache();
  const body = Object.entries(rows).map(([key, value]) => ({ key, value, status: 'active' }));
  jest
    .spyOn(global, 'fetch')
    .mockResolvedValue({ status: 200, ok: true, json: async () => body } as Response);
}

function clearSysConfig(): void {
  delete process.env.TARS_AUTH_URL;
  invalidateTarsSysConfigCache();
  jest.restoreAllMocks();
}

describe('initializeAnthropic – sentinel key chain', () => {
  const getApiKey = (result: { llmConfig: unknown }): string | undefined =>
    (result.llmConfig as { apiKey?: string }).apiKey;

  const run = async (
    endpoints: Record<string, unknown> = {},
    body: Record<string, unknown> = {},
  ): Promise<{ apiKey: () => Promise<string | undefined>; getUserKey: jest.Mock }> => {
    const { params, restore } = createParams(endpoints, { ANTHROPIC_API_KEY: 'user_provided' });
    const getUserKey = params.db.getUserKey as jest.Mock;
    getUserKey.mockResolvedValue('sk-ant-user');
    Object.assign((params.req as ServerRequest).body, body);
    const settled = initializeAnthropic(params).finally(restore);
    await settled.catch(() => undefined);
    return { apiKey: async () => getApiKey(await settled), getUserKey };
  };

  describe('with TARS', () => {
    afterEach(clearSysConfig);

    it('uses the sys_config key and never reads the stored personal key, expired or not', async () => {
      stubSysConfig({ KEY_ANTHROPIC_API: 'sk-ant-tars' });
      const { apiKey, getUserKey } = await run({}, { key: '2020-01-01' });

      await expect(apiKey()).resolves.toBe('sk-ant-tars');
      expect(getUserKey).not.toHaveBeenCalled();
    });

    it.each([
      ['no sys_config key', {}],
      ['the sentinel saved as the sys_config key', { KEY_ANTHROPIC_API: 'user_provided' }],
    ])('throws NO_USER_KEY with %s, even with a personal key stored', async (_label, rows) => {
      stubSysConfig(rows);
      const { apiKey, getUserKey } = await run();

      await expect(apiKey()).rejects.toThrow('no_user_key');
      expect(getUserKey).not.toHaveBeenCalled();
    });

    it('never consults sys_config on the Vertex path', async () => {
      stubSysConfig({ KEY_ANTHROPIC_API: 'sk-ant-tars' });
      const { getUserKey } = await run({
        [EModelEndpoint.anthropic]: {
          vertexConfig: { enabled: true, region: 'us-east5', projectId: 'p1' },
        },
      });

      expect(global.fetch).not.toHaveBeenCalled();
      expect(getUserKey).not.toHaveBeenCalled();
    });
  });

  describe('without TARS', () => {
    it('uses the stored personal key', async () => {
      const { apiKey } = await run({}, { key: '2099-01-01' });
      await expect(apiKey()).resolves.toBe('sk-ant-user');
    });

    it('refuses an expired personal key', async () => {
      const { apiKey } = await run({}, { key: '2020-01-01' });
      await expect(apiKey()).rejects.toThrow('expired_user_key');
    });
  });
});
