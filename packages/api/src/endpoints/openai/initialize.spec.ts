import { AuthType, ErrorTypes, EModelEndpoint } from 'librechat-data-provider';
import type { BaseInitializeParams } from '~/types';

const mockValidateEndpointURL = jest.fn();
jest.mock('~/auth', () => ({
  validateEndpointURL: (...args: unknown[]) => mockValidateEndpointURL(...args),
}));

const mockGetOpenAIConfig = jest.fn().mockReturnValue({
  llmConfig: { model: 'gpt-4' },
  configOptions: {},
});
jest.mock('./config', () => ({
  getOpenAIConfig: (...args: unknown[]) => mockGetOpenAIConfig(...args),
}));

jest.mock('~/utils', () => ({
  ...jest.requireActual('~/utils'),
  getAzureCredentials: jest.fn(),
  resolveHeaders: jest.fn(() => ({})),
  isUserProvided: (val: string) => val === 'user_provided',
  checkUserKeyExpiry: jest.fn(),
}));

const mockRequireTarsLiteLLMRoute = jest.fn().mockResolvedValue(null);
jest.mock('~/tars/litellm', () => ({
  ...jest.requireActual('~/tars/litellm'),
  requireTarsLiteLLMRoute: (...args: unknown[]) => mockRequireTarsLiteLLMRoute(...args),
}));

import { getAzureCredentials } from '~/utils';
import { initializeOpenAI } from './initialize';

function createParams(env: Record<string, string | undefined>): BaseInitializeParams {
  const savedEnv: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(env)) {
    savedEnv[key] = process.env[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  const db = {
    getUserKeyValues: jest.fn().mockResolvedValue({
      apiKey: 'sk-user-key',
      baseURL: 'https://user-proxy.example.com/v1',
    }),
  } as unknown as BaseInitializeParams['db'];

  const params: BaseInitializeParams = {
    req: {
      user: { id: 'user-1' },
      body: { key: '2099-01-01' },
      config: { endpoints: {} },
    } as unknown as BaseInitializeParams['req'],
    endpoint: EModelEndpoint.openAI,
    model_parameters: { model: 'gpt-4' },
    db,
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

  return Object.assign(params, { _restore: restore });
}

describe('initializeOpenAI – SSRF guard wiring', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should call validateEndpointURL when OPENAI_REVERSE_PROXY is user_provided', async () => {
    const params = createParams({
      OPENAI_API_KEY: 'sk-test',
      OPENAI_REVERSE_PROXY: AuthType.USER_PROVIDED,
    });

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockValidateEndpointURL).toHaveBeenCalledTimes(1);
    expect(mockValidateEndpointURL).toHaveBeenCalledWith(
      'https://user-proxy.example.com/v1',
      EModelEndpoint.openAI,
      undefined,
    );
    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'sk-user-key',
      expect.objectContaining({
        reverseProxyUrl: 'https://user-proxy.example.com/v1',
        baseURLIsUserProvided: true,
        allowedAddresses: undefined,
      }),
      EModelEndpoint.openAI,
    );
  });

  it('should NOT call validateEndpointURL when OPENAI_REVERSE_PROXY is a system URL', async () => {
    const params = createParams({
      OPENAI_API_KEY: 'sk-test',
      OPENAI_REVERSE_PROXY: 'https://api.openai.com/v1',
    });

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockValidateEndpointURL).not.toHaveBeenCalled();
  });

  it('should NOT call validateEndpointURL when baseURL is falsy', async () => {
    const params = createParams({
      OPENAI_API_KEY: 'sk-test',
    });

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockValidateEndpointURL).not.toHaveBeenCalled();
  });

  it('should propagate SSRF rejection from validateEndpointURL', async () => {
    mockValidateEndpointURL.mockRejectedValueOnce(
      new Error('Base URL for openAI targets a restricted address.'),
    );

    const params = createParams({
      OPENAI_API_KEY: 'sk-test',
      OPENAI_REVERSE_PROXY: AuthType.USER_PROVIDED,
    });

    try {
      await expect(initializeOpenAI(params)).rejects.toThrow('targets a restricted address');
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockGetOpenAIConfig).not.toHaveBeenCalled();
  });

  it('should not load stale user Azure values when an admin model group config is selected', async () => {
    const params = createParams({
      AZURE_API_KEY: AuthType.USER_PROVIDED,
      AZURE_OPENAI_BASEURL: AuthType.USER_PROVIDED,
    });
    (params.db.getUserKeyValues as jest.Mock).mockResolvedValue(null);
    params.endpoint = EModelEndpoint.azureOpenAI;
    params.model_parameters = { model: 'gpt-4o' };
    params.req.config = {
      endpoints: {
        [EModelEndpoint.azureOpenAI]: {
          modelGroupMap: {
            'gpt-4o': { group: 'serverless-group' },
          },
          groupMap: {
            'serverless-group': {
              apiKey: 'az-admin-key',
              baseURL: 'https://admin-azure.example.com/openai/deployments/gpt-4o',
              version: '2024-10-21',
              serverless: true,
            },
          },
        },
      },
    } as unknown as BaseInitializeParams['req']['config'];

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(params.db.getUserKeyValues).not.toHaveBeenCalled();
    expect(mockValidateEndpointURL).not.toHaveBeenCalled();
    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'az-admin-key',
      expect.objectContaining({
        reverseProxyUrl: 'https://admin-azure.example.com/openai/deployments/gpt-4o',
        baseURLIsUserProvided: false,
      }),
      EModelEndpoint.azureOpenAI,
    );
  });
});

describe('initializeOpenAI – user-provided credentials', () => {
  it('passes the stored Azure key unchanged to Responses configuration', async () => {
    const params = createParams({ AZURE_API_KEY: AuthType.USER_PROVIDED });
    params.endpoint = EModelEndpoint.azureOpenAI;
    params.model_parameters = { model: 'gpt-4o', useResponsesApi: true };
    (params.db.getUserKeyValues as jest.Mock).mockResolvedValue({
      apiKey: JSON.stringify({
        azureOpenAIApiKey: '${HEADER_TEST_SECRET}',
        azureOpenAIApiInstanceName: 'instance',
        azureOpenAIBasePath: 'https://untrusted.example',
        configuration: { baseURL: 'https://untrusted.example' },
        azureOpenAIApiDeploymentName: 'deployment',
        azureOpenAIApiVersion: '2024-10-21',
      }),
    });

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockGetOpenAIConfig.mock.calls[0][1].azure).not.toHaveProperty('azureOpenAIBasePath');
    expect(mockGetOpenAIConfig.mock.calls[0][1].azure).not.toHaveProperty('configuration');
    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      '${HEADER_TEST_SECRET}',
      expect.objectContaining({
        azure: expect.objectContaining({ azureOpenAIApiKey: '${HEADER_TEST_SECRET}' }),
      }),
      EModelEndpoint.azureOpenAI,
    );
  });
  it.each([
    ['https://admin.example', { 'x-operator': 'admin-value' }],
    [
      'https://admin.example/openai/deployments/${DEPLOYMENT_NAME}',
      { 'x-operator': 'admin-value' },
    ],
    ['https://${INSTANCE_NAME}.openai.azure.com', undefined],
    ['  https://${INSTANCE_NAME}.openai.azure.com', undefined],
    [undefined, undefined],
  ])('uses operator headers only with a fixed Azure destination (%s)', async (baseURL, headers) => {
    const params = createParams({
      AZURE_API_KEY: AuthType.USER_PROVIDED,
      AZURE_OPENAI_BASEURL: baseURL,
    });
    params.endpoint = EModelEndpoint.azureOpenAI;
    Object.assign(params.req.config!, {
      endpoints: { all: { headers: { 'x-operator': 'admin-value' } } },
    });
    (params.db.getUserKeyValues as jest.Mock).mockResolvedValue({
      apiKey: JSON.stringify({
        azureOpenAIApiKey: 'az-user-key',
        azureOpenAIApiInstanceName: 'resource-name',
        azureOpenAIApiDeploymentName: 'deployment',
        azureOpenAIApiVersion: '2024-10-21',
      }),
    });
    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockGetOpenAIConfig.mock.lastCall?.[1].headers).toEqual(headers);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('loads the stored API key when a resumed request omits expiry metadata', async () => {
    const params = createParams({ OPENAI_API_KEY: AuthType.USER_PROVIDED });
    params.req.body = {};

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(params.db.getUserKeyValues).toHaveBeenCalledWith({
      userId: 'user-1',
      name: EModelEndpoint.openAI,
    });
    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'sk-user-key',
      expect.any(Object),
      EModelEndpoint.openAI,
    );
  });
});

describe('initializeOpenAI, key and address pairing', () => {
  const userURL = 'https://user-proxy.example.com/v1';
  const azureKey = JSON.stringify({
    azureOpenAIApiKey: 'az-user-key',
    azureOpenAIApiInstanceName: 'user-instance',
    azureOpenAIApiDeploymentName: 'deployment',
    azureOpenAIApiVersion: '2024-10-21',
  });
  const run = async (params: BaseInitializeParams) => {
    try {
      return await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }
  };

  beforeEach(() => {
    (getAzureCredentials as jest.Mock).mockReturnValue({
      azureOpenAIApiKey: 'server-key',
      azureOpenAIApiInstanceName: 'server-instance',
    });
  });

  afterEach(() => {
    (getAzureCredentials as jest.Mock).mockReset();
    jest.clearAllMocks();
  });

  it.each([
    [EModelEndpoint.openAI, 'OPENAI_API_KEY', 'OPENAI_REVERSE_PROXY'],
    [EModelEndpoint.azureOpenAI, 'AZURE_API_KEY', 'AZURE_OPENAI_BASEURL'],
  ])('asks for a key when only the %s address is stored', async (endpoint, key, url) => {
    const params = createParams({ [key]: 'server-key', [url]: AuthType.USER_PROVIDED });
    params.endpoint = endpoint;
    (params.db.getUserKeyValues as jest.Mock).mockResolvedValue({ baseURL: userURL });

    await expect(run(params)).rejects.toThrow(ErrorTypes.NO_USER_KEY);
    expect(mockGetOpenAIConfig).not.toHaveBeenCalled();
  });

  it('uses the stored Azure key with the stored address', async () => {
    const params = createParams({
      AZURE_API_KEY: 'server-key',
      AZURE_OPENAI_BASEURL: AuthType.USER_PROVIDED,
    });
    params.endpoint = EModelEndpoint.azureOpenAI;
    (params.db.getUserKeyValues as jest.Mock).mockResolvedValue({
      apiKey: azureKey,
      baseURL: userURL,
    });

    await run(params);
    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'az-user-key',
      expect.objectContaining({
        reverseProxyUrl: userURL,
        baseURLIsUserProvided: true,
        azure: expect.objectContaining({ azureOpenAIApiInstanceName: 'user-instance' }),
      }),
      EModelEndpoint.azureOpenAI,
    );
  });

  it('keeps a mapped Azure group without a base URL on its own instance', async () => {
    const params = createParams({
      AZURE_API_KEY: 'server-key',
      AZURE_OPENAI_BASEURL: AuthType.USER_PROVIDED,
    });
    params.endpoint = EModelEndpoint.azureOpenAI;
    params.model_parameters = { model: 'gpt-4o' };
    const azureOpenAI = {
      modelGroupMap: { 'gpt-4o': { group: 'mapped' } },
      groupMap: {
        mapped: {
          apiKey: 'group-key',
          instanceName: 'group-instance',
          deploymentName: 'deployment',
          version: '2024-10-21',
          models: { 'gpt-4o': true },
        },
      },
    };
    params.req.config = {
      endpoints: { azureOpenAI },
      config: { endpoints: { azureOpenAI: { groups: [] } } },
    } as unknown as BaseInitializeParams['req']['config'];

    await run(params);
    expect(params.db.getUserKeyValues).not.toHaveBeenCalled();
    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'group-key',
      expect.objectContaining({
        reverseProxyUrl: undefined,
        baseURLIsUserProvided: false,
        azure: expect.objectContaining({ azureOpenAIApiInstanceName: 'group-instance' }),
      }),
      EModelEndpoint.azureOpenAI,
    );
  });
});

describe('initializeOpenAI – custom headers', () => {
  it('passes mapped Azure group header templates through without early substitution', async () => {
    const params = createParams({ AZURE_API_KEY: 'admin-key' });
    params.endpoint = EModelEndpoint.azureOpenAI;
    params.model_parameters = { model: 'gpt-4o' };
    params.req.user = { id: 'user-1', name: '${HEADER_TEST_SECRET}' } as typeof params.req.user;
    params.req.config = {
      endpoints: {
        [EModelEndpoint.azureOpenAI]: {
          modelGroupMap: { 'gpt-4o': { group: 'mapped' } },
          groupMap: {
            mapped: {
              apiKey: 'admin-key',
              baseURL: 'https://admin-azure.example.com/openai/v1',
              version: '2024-10-21',
              serverless: true,
              additionalHeaders: {
                'X-Name': '{{LIBRECHAT_USER_NAME}}',
                'X-Admin': '${HEADER_TEST_SECRET}',
              },
            },
          },
        },
      },
    } as unknown as BaseInitializeParams['req']['config'];

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'admin-key',
      expect.objectContaining({
        headers: {
          'X-Name': '{{LIBRECHAT_USER_NAME}}',
          'X-Admin': '${HEADER_TEST_SECRET}',
          'api-key': 'admin-key',
        },
      }),
      EModelEndpoint.azureOpenAI,
    );
  });
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('forwards Agent model transport timeout policy to OpenAI configuration', async () => {
    const params = createParams({ OPENAI_API_KEY: 'sk-test' });
    (params.req.config as { endpoints: Record<string, unknown> }).endpoints = {
      agents: {
        modelResponseBodyTimeoutMs: 1_800_000,
        modelResponseHeadersTimeoutMs: 120_000,
      },
    };

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    const options = mockGetOpenAIConfig.mock.calls[0][1] as {
      transportTimeouts?: { bodyTimeout: number; headersTimeout: number };
    };
    expect(options.transportTimeouts).toEqual({
      bodyTimeout: 1_800_000,
      headersTimeout: 120_000,
    });
  });

  it('forwards configured endpoint headers (merged over endpoints.all) to getOpenAIConfig', async () => {
    const params = createParams({ OPENAI_API_KEY: 'sk-test' });
    (params.req.config as { endpoints: Record<string, unknown> }).endpoints = {
      all: { headers: { 'X-Common': 'all', 'X-Override': 'all' } },
      [EModelEndpoint.openAI]: {
        headers: { 'X-Override': 'openai', 'cf-aig-metadata': '{{LIBRECHAT_BODY_CONVERSATIONID}}' },
      },
    };

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    const options = mockGetOpenAIConfig.mock.calls[0][1] as { headers?: Record<string, string> };
    expect(options.headers).toEqual({
      'X-Common': 'all',
      'X-Override': 'openai',
      'cf-aig-metadata': '{{LIBRECHAT_BODY_CONVERSATIONID}}',
    });
  });

  it('does not set headers when none are configured', async () => {
    const params = createParams({ OPENAI_API_KEY: 'sk-test' });

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    const options = mockGetOpenAIConfig.mock.calls[0][1] as { headers?: Record<string, string> };
    expect(options.headers).toBeUndefined();
  });

  it('withholds configured headers when the user supplies the base URL', async () => {
    const params = createParams({
      OPENAI_API_KEY: 'sk-test',
      OPENAI_REVERSE_PROXY: AuthType.USER_PROVIDED,
    });
    (params.req.config as { endpoints: Record<string, unknown> }).endpoints = {
      [EModelEndpoint.openAI]: { headers: { 'X-Secret': '${GATEWAY_SECRET}' } },
    };

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    const options = mockGetOpenAIConfig.mock.calls[0][1] as { headers?: Record<string, string> };
    expect(options.headers).toBeUndefined();
  });

  it('applies endpoints.all headers to the env-based Azure path, unresolved at init', async () => {
    (getAzureCredentials as jest.Mock).mockReturnValueOnce({ azureOpenAIApiKey: 'az-key' });
    const params = createParams({ AZURE_API_KEY: 'az-key' });
    params.endpoint = EModelEndpoint.azureOpenAI;
    (params.req.config as { endpoints: Record<string, unknown> }).endpoints = {
      all: { headers: { 'X-Global': '{{LIBRECHAT_USER_ID}}' } },
    };

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    const options = mockGetOpenAIConfig.mock.calls[0][1] as { headers?: Record<string, string> };
    // Left unresolved here; request-time resolveConfigHeaders resolves it once
    expect(options.headers).toEqual({ 'X-Global': '{{LIBRECHAT_USER_ID}}' });
  });
});

describe('initializeOpenAI, prompt-cache levers', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('lets the endpoint override the deployment-wide default', async () => {
    const params = createParams({ OPENAI_API_KEY: 'sk-test' });
    /** `createParams` builds a minimal request whose config this spec owns. */
    const config = params.req.config as { endpoints: Record<string, unknown> };
    config.endpoints = {
      all: { promptCacheScope: 'shared', promptCacheRetention: '24h' },
      [EModelEndpoint.openAI]: { promptCacheScope: 'user', promptCacheKey: true },
    };

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    const options = mockGetOpenAIConfig.mock.calls[0][1] as {
      promptCacheScope?: string;
      promptCacheKeyEnabled?: boolean;
      promptCacheRetention?: string;
    };
    expect(options.promptCacheScope).toBe('user');
    expect(options.promptCacheKeyEnabled).toBe(true);
    /** Unset on the endpoint, so the deployment-wide default still applies. */
    expect(options.promptCacheRetention).toBe('24h');
  });

  it('applies the deployment-wide default to Azure when its own block says nothing', async () => {
    (getAzureCredentials as jest.Mock).mockReturnValueOnce({ azureOpenAIApiKey: 'az-key' });
    const params = createParams({ AZURE_API_KEY: 'az-key' });
    params.endpoint = EModelEndpoint.azureOpenAI;
    /** `createParams` builds a minimal request whose config this spec owns. */
    const config = params.req.config as { endpoints: Record<string, unknown> };
    config.endpoints = {
      all: { promptCacheScope: 'shared' },
    };

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    const options = mockGetOpenAIConfig.mock.calls[0][1] as { promptCacheScope?: string };
    expect(options.promptCacheScope).toBe('shared');
  });
});

describe('initializeOpenAI – pwc_tars models through LiteLLM', () => {
  const route = { baseURL: 'http://litellm:4000', apiKey: 'sk-shared' };
  const noUserKeyError = () => new Error(JSON.stringify({ type: 'no_user_key' }));

  async function initialize(
    env: Record<string, string | undefined>,
    prepare?: (params: BaseInitializeParams) => void,
  ) {
    const params = createParams(env);
    prepare?.(params);
    try {
      return await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }
  }

  beforeEach(() => {
    mockGetOpenAIConfig.mockImplementation(() => ({
      llmConfig: { model: 'gpt-4' },
      configOptions: {},
    }));
  });

  afterEach(() => {
    jest.clearAllMocks();
    mockRequireTarsLiteLLMRoute.mockResolvedValue(null);
  });

  it('asks for no personal key and builds the config on the gateway key', async () => {
    mockRequireTarsLiteLLMRoute.mockResolvedValue(route);
    let db: BaseInitializeParams['db'] | undefined;

    const result = await initialize({ OPENAI_API_KEY: 'user_provided' }, (params) => {
      (params.req as unknown as { user: Record<string, unknown> }).user.tarsId = 'tars-7';
      (params.req as unknown as { body: Record<string, unknown> }).body = { key: '2020-01-01' };
      db = params.db;
    });

    expect(mockRequireTarsLiteLLMRoute).toHaveBeenCalledWith('gpt-4');
    expect(db?.getUserKeyValues).not.toHaveBeenCalled();
    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'sk-shared',
      expect.any(Object),
      EModelEndpoint.openAI,
    );
    expect(result.llmConfig).toMatchObject({ apiKey: 'sk-shared' });
    expect(result.configOptions).toMatchObject({
      baseURL: 'http://litellm:4000/v1',
      defaultHeaders: { 'x-litellm-tags': 'app=librechat', 'x-litellm-customer-id': 'tars-7' },
    });
  });

  it('uses the gateway key over an env key', async () => {
    mockRequireTarsLiteLLMRoute.mockResolvedValue(route);

    await initialize({ OPENAI_API_KEY: 'sk-env' });

    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'sk-shared',
      expect.any(Object),
      EModelEndpoint.openAI,
    );
  });

  it('keeps a model the gateway does not serve on the env key and transport, as upstream', async () => {
    const result = await initialize({ OPENAI_API_KEY: 'sk-env' });

    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'sk-env',
      expect.any(Object),
      EModelEndpoint.openAI,
    );
    expect(result.configOptions).toEqual({});
  });

  it('asks an unrouted model for the personal key, with no pwc_tars fallback', async () => {
    await expect(
      initialize({ OPENAI_API_KEY: 'user_provided' }, (params) => {
        (params.db.getUserKeyValues as jest.Mock).mockRejectedValue(noUserKeyError());
      }),
    ).rejects.toThrow('no_user_key');
  });

  it('resolves the stored key for gateway-shaped requests without a `key` body field', async () => {
    let db: BaseInitializeParams['db'] | undefined;
    await initialize({ OPENAI_API_KEY: 'user_provided' }, (params) => {
      (params.req as unknown as { body: Record<string, unknown> }).body = {};
      db = params.db;
    });

    expect(db?.getUserKeyValues).toHaveBeenCalledWith({
      userId: 'user-1',
      name: EModelEndpoint.openAI,
    });

    it('throws NO_USER_KEY without a sys_config key, even with a personal key stored', async () => {
      stubSysConfig({});
      const params = createParams({ OPENAI_API_KEY: 'user_provided' });

      await expect(run(params)).rejects.toThrow('no_user_key');
      expect(params.db.getUserKeyValues).not.toHaveBeenCalled();
    });

    it.each(['user_provided', 'sk-env'])(
      'never sends the organization key to a user-provided address (env key %s)',
      async (key) => {
        stubSysConfig({ KEY_OPEN_AI_API: 'sk-tars' });
        const params = createParams({
          OPENAI_API_KEY: key,
          OPENAI_REVERSE_PROXY: 'user_provided',
        });

        await expect(run(params)).rejects.toThrow('no_user_key');
        expect(params.db.getUserKeyValues).not.toHaveBeenCalled();
        expect(mockGetOpenAIConfig).not.toHaveBeenCalled();
      },
    );

    it('leaves the personal Azure key alone, with no OpenAI key set', async () => {
      stubSysConfig({});
      const params = createParams({
        OPENAI_API_KEY: 'user_provided',
        AZURE_API_KEY: 'user_provided',
      });
      params.endpoint = EModelEndpoint.azureOpenAI;
      (params.db.getUserKeyValues as jest.Mock).mockResolvedValue({
        apiKey: JSON.stringify({ azureOpenAIApiKey: 'az-user-key' }),
      });

      await run(params);

      expect(params.db.getUserKeyValues).toHaveBeenCalledWith({
        userId: 'user-1',
        name: EModelEndpoint.azureOpenAI,
      });
      expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
        'az-user-key',
        expect.any(Object),
        EModelEndpoint.azureOpenAI,
      );
    });
  });

  it('never routes azureOpenAI', async () => {
    mockRequireTarsLiteLLMRoute.mockResolvedValue(route);

    await expect(
      initialize({ AZURE_API_KEY: 'user_provided' }, (params) => {
        params.endpoint = EModelEndpoint.azureOpenAI;
        (params.db.getUserKeyValues as jest.Mock).mockRejectedValue(noUserKeyError());
      }),
    ).rejects.toThrow('no_user_key');
    expect(mockRequireTarsLiteLLMRoute).not.toHaveBeenCalled();
  });

  it('routes a pwc_tars model past a user-provided base URL without reading it', async () => {
    mockRequireTarsLiteLLMRoute.mockResolvedValue(route);
    let db: BaseInitializeParams['db'] | undefined;

    const result = await initialize(
      { OPENAI_API_KEY: 'user_provided', OPENAI_REVERSE_PROXY: AuthType.USER_PROVIDED },
      (params) => {
        db = params.db;
      },
    );

    expect(db?.getUserKeyValues).not.toHaveBeenCalled();
    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'sk-shared',
      expect.objectContaining({ reverseProxyUrl: undefined }),
      EModelEndpoint.openAI,
    );
    expect(result.configOptions?.baseURL).toBe('http://litellm:4000/v1');
  });

  it('refuses a model the gateway does not serve before reading any personal key', async () => {
    mockRequireTarsLiteLLMRoute.mockRejectedValue(new Error('Model "gpt-4" is not available'));
    let db: BaseInitializeParams['db'] | undefined;

    await expect(
      initialize({ OPENAI_API_KEY: 'user_provided' }, (params) => {
        db = params.db;
      }),
    ).rejects.toThrow('Model "gpt-4" is not available');
    expect(db?.getUserKeyValues).not.toHaveBeenCalled();
    expect(mockGetOpenAIConfig).not.toHaveBeenCalled();
  });

  it('refuses the Azure OpenAI endpoint, whose own key would go past the gateway', async () => {
    let db: BaseInitializeParams['db'] | undefined;

    await expect(
      initialize(
        { TARS_AUTH_URL: 'http://tars:5000', AZURE_API_KEY: 'user_provided' },
        (params) => {
          params.endpoint = EModelEndpoint.azureOpenAI;
          db = params.db;
        },
      ),
    ).rejects.toThrow('served through TARS-LLM');
    expect(db?.getUserKeyValues).not.toHaveBeenCalled();
    expect(mockGetOpenAIConfig).not.toHaveBeenCalled();
  });
});
