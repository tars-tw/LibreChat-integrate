import { Providers, initializeModel } from '@librechat/agents';
import { AuthKeys, EModelEndpoint, ErrorTypes } from 'librechat-data-provider';
import type { GoogleClientOptions } from '@librechat/agents';
import type { EndpointDbMethods, ServerRequest } from '~/types';

const mockGetGoogleConfig = jest.fn(
  (_credentials?: unknown, _options?: unknown, _acceptRawApiKey?: unknown) => ({
    provider: Providers.VERTEXAI,
    llmConfig: { model: 'gemini-2.5-flash' },
  }),
);
const mockIsEnabled = jest.fn();
const mockLoadServiceKey = jest.fn();
const mockCheckUserKeyExpiry = jest.fn();

jest.mock('./llm', () => ({
  getGoogleConfig: (credentials: unknown, options: unknown, acceptRawApiKey?: unknown) =>
    mockGetGoogleConfig(credentials, options, acceptRawApiKey),
}));

jest.mock('~/utils', () => ({
  ...jest.requireActual('~/utils'),
  isEnabled: (value: unknown) => mockIsEnabled(value),
  loadServiceKey: (keyPath: unknown) => mockLoadServiceKey(keyPath),
  checkUserKeyExpiry: (expiresAt: unknown, endpoint: unknown) =>
    mockCheckUserKeyExpiry(expiresAt, endpoint),
}));

const mockResolveTarsProviderKey = jest.fn((envValue: unknown, provider: unknown) =>
  jest.requireActual('~/tars/sysconfig').resolveTarsProviderKey(envValue, provider),
);
const mockGetTarsVertexServiceKey = jest.fn();
/**
 * Only the sysconfig and vertex modules: the whole `~/tars` barrel reaches `cacheConfig`, which
 * calls the mocked `isEnabled` at load time, before `mockIsEnabled` is initialised.
 */
jest.mock('~/tars/sysconfig', () => ({
  ...jest.requireActual('~/tars/sysconfig'),
  resolveTarsProviderKey: (envValue: unknown, provider: unknown) =>
    mockResolveTarsProviderKey(envValue, provider),
}));
jest.mock('~/tars/vertex', () => ({
  ...jest.requireActual('~/tars/vertex'),
  getTarsVertexServiceKey: () => mockGetTarsVertexServiceKey(),
}));

const mockGetGoogleModels = jest.fn(async (): Promise<string[]> => []);
/** Its module reaches `cacheConfig` too, for the same reason as above. */
jest.mock('~/endpoints/models', () => ({
  getGoogleModels: () => mockGetGoogleModels(),
}));

const mockNameVertexToolResponses = jest.fn();
jest.mock('~/agents/vertex', () => ({
  nameVertexToolResponses: () => mockNameVertexToolResponses(),
}));

import { initializeGoogle, resolveGoogleBaseURL, getGoogleReverseProxyUrl } from './initialize';
import { invalidateTarsSysConfigCache } from '~/tars/sysconfig';
import { resolveConfigHeaders } from '~/utils/headers';

function createDb(): EndpointDbMethods {
  return {
    getUserKey: jest.fn().mockResolvedValue('user-google-key'),
    getUserKeyValues: jest.fn().mockResolvedValue({}),
  };
}

function createReq(): ServerRequest {
  return {
    body: {},
    config: {},
    user: { id: 'user-1' },
  } as ServerRequest;
}

function getGoogleConfigCall(): [Record<string, unknown>, Record<string, unknown>] {
  expect(mockGetGoogleConfig).toHaveBeenCalled();
  return mockGetGoogleConfig.mock.calls[0] as unknown as [
    Record<string, unknown>,
    Record<string, unknown>,
  ];
}

describe('initializeGoogle', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.GOOGLE_KEY;
    delete process.env.GOOGLE_REVERSE_PROXY;
    delete process.env.GOOGLE_AUTH_HEADER;
    delete process.env.GOOGLE_SERVICE_KEY_FILE;
    delete process.env.VERTEX_PROJECT_ID;
    delete process.env.GOOGLE_CLOUD_PROJECT;
    delete process.env.GCLOUD_PROJECT;
    delete process.env.GOOGLE_PROJECT_ID;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it.each([EModelEndpoint.google, Providers.VERTEXAI])(
    'carries configured rates into %s chat and Agent initialization',
    async (endpoint) => {
      process.env.GOOGLE_KEY = 'test-key';
      process.env.VERTEX_PROJECT_ID = 'test-project';
      mockLoadServiceKey.mockResolvedValue(null);
      mockGetGoogleConfig.mockImplementationOnce((credentials, options) =>
        jest.requireActual('./llm').getGoogleConfig(credentials, options),
      );
      const req = createReq();
      if (!req.config) throw new Error('Expected initialized test config');
      req.config.endpoints = {
        google: {
          tokenConfig: {
            'gemini-2.5-flash': { prompt: 0, completion: 0, cacheRead: 0 },
          },
        },
      };
      const result = await initializeGoogle({
        runtime: { appConfig: req.config, user: req.user, requestBody: {} },
        endpoint,
        model_parameters: { model: 'models/gemini-2.5-flash' },
        db: createDb(),
      });
      expect(result.endpointTokenConfig).toEqual({
        'models/gemini-2.5-flash': { prompt: 0, completion: 0, cacheRead: 0, read: 0 },
        'gemini-2.5-flash': { prompt: 0, completion: 0, cacheRead: 0, read: 0 },
      });
      expect(result.provider).toBe(
        endpoint === EModelEndpoint.google ? Providers.GOOGLE : Providers.VERTEXAI,
      );
    },
  );

  it.each(['google', 'all'])(
    'resolves %s agent headers after initialization without touching provider auth',
    async (endpoint) => {
      const apiKey = 'literal-${NOT_AN_ENV_VAR}-{{LIBRECHAT_AGENT_ID}}';
      process.env.GOOGLE_KEY = apiKey;
      process.env.GOOGLE_AUTH_HEADER = 'true';
      mockIsEnabled.mockImplementation((value) => value === 'true');
      mockGetGoogleConfig.mockImplementationOnce((credentials, options) =>
        jest.requireActual('./llm').getGoogleConfig(credentials, options),
      );
      const req = createReq();
      if (!req.config) throw new Error('Expected initialized test config');
      const configuredHeaders = { 'X-Agent-Id': '{{LIBRECHAT_AGENT_ID}}' };
      req.config.endpoints =
        endpoint === 'google'
          ? { google: { headers: configuredHeaders } }
          : { all: { headers: configuredHeaders } };
      const result = await initializeGoogle({
        req,
        endpoint: EModelEndpoint.google,
        model_parameters: { model: 'gemini-2.5-flash' },
        db: createDb(),
      });
      const headers = (result.llmConfig as { customHeaders?: Record<string, string> })
        .customHeaders;
      expect(headers?.['X-Agent-Id']).toBe('{{LIBRECHAT_AGENT_ID}}');
      expect(headers?.Authorization).toBe(`Bearer ${apiKey}`);
      resolveConfigHeaders({ llmConfig: result.llmConfig, agent: { id: 'agent_root' } });
      const resolved = (result.llmConfig as { customHeaders?: Record<string, string> })
        .customHeaders;
      expect(resolved?.['X-Agent-Id']).toBe('agent_root');
      expect(resolved?.Authorization).toBe(`Bearer ${apiKey}`);
    },
  );

  it.each([
    ['google', 'Authorization'],
    ['google', 'authorization'],
    ['all', 'Authorization'],
    ['all', 'authorization'],
  ])('resolves operator %s %s without provider-managed auth', async (endpoint, name) => {
    process.env.GOOGLE_KEY = 'test-key';
    mockIsEnabled.mockImplementation((value) => value === 'true');
    mockGetGoogleConfig.mockImplementationOnce((credentials, options) =>
      jest.requireActual('./llm').getGoogleConfig(credentials, options),
    );
    const req = createReq();
    if (!req.config) throw new Error('Expected initialized test config');
    const headers = { [name]: 'Bearer {{LIBRECHAT_USER_TENANT_ID}}/{{LIBRECHAT_AGENT_ID}}' };
    req.config.endpoints = endpoint === 'google' ? { google: { headers } } : { all: { headers } };
    const result = await initializeGoogle({
      req,
      endpoint: EModelEndpoint.google,
      model_parameters: { model: 'gemini-2.5-flash' },
      db: createDb(),
    });
    const runConfig = { ...result.llmConfig };
    resolveConfigHeaders({
      llmConfig: runConfig,
      tenantId: 'tenant-one',
      agent: { id: 'agent_root' },
    });
    expect((runConfig as { customHeaders?: Record<string, string> }).customHeaders?.[name]).toBe(
      'Bearer tenant-one/agent_root',
    );
  });

  it('forces Vertex AI ADC config and ignores GOOGLE_KEY for vertexai endpoint', async () => {
    process.env.GOOGLE_KEY = 'test-api-key';
    process.env.VERTEX_PROJECT_ID = 'fiery-catwalk-385918';
    mockLoadServiceKey.mockResolvedValue(null);

    const db = createDb();

    await initializeGoogle({
      req: createReq(),
      endpoint: Providers.VERTEXAI,
      model_parameters: { model: 'gemini-2.5-flash' },
      db,
    });

    expect(mockLoadServiceKey).toHaveBeenCalledTimes(1);
    expect(db.getUserKey).not.toHaveBeenCalled();
    expect(mockCheckUserKeyExpiry).not.toHaveBeenCalled();

    const [credentials, options] = getGoogleConfigCall();
    expect(credentials).toEqual({
      [AuthKeys.GOOGLE_SERVICE_KEY]: {},
    });
    expect(credentials).not.toHaveProperty(AuthKeys.GOOGLE_API_KEY);
    expect(options).toEqual(
      expect.objectContaining({
        forceVertex: true,
        projectId: 'fiery-catwalk-385918',
        modelOptions: { model: 'gemini-2.5-flash' },
      }),
    );
  });

  it('keeps Google API-key config for the google endpoint', async () => {
    process.env.GOOGLE_KEY = 'test-api-key';
    process.env.VERTEX_PROJECT_ID = 'fiery-catwalk-385918';

    await initializeGoogle({
      req: createReq(),
      endpoint: EModelEndpoint.google,
      model_parameters: { model: 'gemini-2.5-flash' },
      db: createDb(),
    });

    expect(mockLoadServiceKey).not.toHaveBeenCalled();

    const [credentials, options] = getGoogleConfigCall();
    expect(credentials).toEqual({
      [AuthKeys.GOOGLE_SERVICE_KEY]: {},
      [AuthKeys.GOOGLE_API_KEY]: 'test-api-key',
    });
    expect(options).toEqual(
      expect.objectContaining({
        forceVertex: false,
        projectId: undefined,
        modelOptions: { model: 'gemini-2.5-flash' },
      }),
    );
  });

  it('loads the stored API key when a resumed request omits expiry metadata', async () => {
    process.env.GOOGLE_KEY = 'user_provided';
    const db = createDb();

    await initializeGoogle({
      req: createReq(),
      endpoint: EModelEndpoint.google,
      model_parameters: { model: 'gemini-2.5-flash' },
      db,
    });

    expect(db.getUserKey).toHaveBeenCalledWith({
      userId: 'user-1',
      name: EModelEndpoint.google,
    });
    expect(mockCheckUserKeyExpiry).not.toHaveBeenCalled();

    const [credentials] = getGoogleConfigCall();
    expect(credentials).toEqual({ [AuthKeys.GOOGLE_API_KEY]: 'user-google-key' });
  });

  it('rejects unsupported stored Google credential types at use time', async () => {
    process.env.GOOGLE_KEY = 'user_provided';
    const db = createDb();
    jest.mocked(db.getUserKey).mockResolvedValue(
      JSON.stringify({
        [AuthKeys.GOOGLE_SERVICE_KEY]: JSON.stringify({ type: 'authorized_user' }),
      }),
    );
    await expect(
      initializeGoogle({
        req: createReq(),
        endpoint: EModelEndpoint.google,
        model_parameters: { model: 'gemini-2.5-flash' },
        db,
      }),
    ).rejects.toThrow(ErrorTypes.INVALID_USER_KEY);
    expect(mockGetGoogleConfig).not.toHaveBeenCalled();
  });

  it.each([undefined, 'service_account'])(
    'uses only safe service-account fields for a stored Google key with type %s',
    async (type) => {
      process.env.GOOGLE_KEY = 'user_provided';
      const db = createDb();
      jest.mocked(db.getUserKey).mockResolvedValue(
        JSON.stringify({
          [AuthKeys.GOOGLE_SERVICE_KEY]: JSON.stringify({
            type,
            project_id: 'project',
            client_email: 'account@example.test',
            private_key: 'key',
            token_uri: 'https://custom.example.test',
            extra: 'ignored',
          }),
        }),
      );
      await initializeGoogle({
        req: createReq(),
        endpoint: EModelEndpoint.google,
        model_parameters: { model: 'gemini-2.5-flash' },
        db,
      });
      const [credentials] = getGoogleConfigCall();
      expect(credentials[AuthKeys.GOOGLE_SERVICE_KEY]).toEqual({
        type: 'service_account',
        project_id: 'project',
        client_email: 'account@example.test',
        private_key: 'key',
      });
    },
  );

  it('preserves API-key precedence when a stored Google key also has a service account', async () => {
    process.env.GOOGLE_KEY = 'user_provided';
    const db = createDb();
    jest.mocked(db.getUserKey).mockResolvedValue(
      JSON.stringify({
        [AuthKeys.GOOGLE_API_KEY]: 'saved-api-key',
        [AuthKeys.GOOGLE_SERVICE_KEY]: JSON.stringify({
          type: 'service_account',
          project_id: 'project',
          client_email: 'account@example.test',
          private_key: 'key',
        }),
      }),
    );
    mockGetGoogleConfig.mockImplementationOnce((credentials, options) =>
      jest.requireActual('./llm').getGoogleConfig(credentials, options),
    );
    const result = await initializeGoogle({
      req: createReq(),
      endpoint: EModelEndpoint.google,
      model_parameters: { model: 'gemini-2.5-flash' },
      db,
    });
    expect(result.provider).toBe(Providers.GOOGLE);
    expect(result.llmConfig).toHaveProperty('apiKey', 'saved-api-key');
  });

  it('resolves configured headers at init (merged over endpoints.all) before getGoogleConfig', async () => {
    process.env.GOOGLE_KEY = 'test-api-key';

    const req = {
      body: { conversationId: 'convo-9' },
      user: { id: 'user-1' },
      config: {
        endpoints: {
          all: { headers: { 'X-Common': 'all', 'X-Override': 'all' } },
          [EModelEndpoint.google]: {
            headers: {
              'X-Override': 'google',
              'X-Conversation-Id': '{{LIBRECHAT_BODY_CONVERSATIONID}}',
              'X-User-Id': '{{LIBRECHAT_USER_ID}}',
            },
          },
        },
      },
    } as unknown as ServerRequest;

    await initializeGoogle({
      req,
      endpoint: EModelEndpoint.google,
      model_parameters: { model: 'gemini-2.5-flash' },
      db: createDb(),
    });

    const [, options] = getGoogleConfigCall();
    expect(options.headers).toEqual({
      'X-Common': 'all',
      'X-Override': 'google',
      'X-Conversation-Id': 'convo-9',
      'X-User-Id': 'user-1',
    });
  });

  it('passes endpoints.google.baseURL into llmConfig.baseUrl and the built Google client', async () => {
    process.env.GOOGLE_KEY = 'test-api-key';
    mockGetGoogleConfig.mockImplementationOnce((credentials, options) =>
      jest.requireActual('./llm').getGoogleConfig(credentials, options),
    );
    const req = createReq();
    if (!req.config) throw new Error('Expected initialized test config');
    req.config.endpoints = {
      [EModelEndpoint.google]: {
        baseURL: 'https://custom-google-proxy.example.test',
      },
    };

    const result = await initializeGoogle({
      req,
      endpoint: EModelEndpoint.google,
      model_parameters: { model: 'gemini-2.5-flash' },
      db: createDb(),
    });

    expect(result.llmConfig).toHaveProperty('baseUrl', 'https://custom-google-proxy.example.test');
    const client = initializeModel({
      provider: Providers.GOOGLE,
      clientOptions: result.llmConfig as GoogleClientOptions,
    }) as { transport?: { options?: { baseUrl?: string } } };
    expect(client.transport?.options?.baseUrl).toBe('https://custom-google-proxy.example.test');
  });

  it('prefers endpoints.google.baseURL over GOOGLE_REVERSE_PROXY and falls back when unset or blank', async () => {
    process.env.GOOGLE_KEY = 'test-api-key';
    process.env.GOOGLE_REVERSE_PROXY = 'https://env-google-proxy.example.test';
    mockGetGoogleConfig.mockImplementation((credentials, options) =>
      jest.requireActual('./llm').getGoogleConfig(credentials, options),
    );

    const withYaml = createReq();
    if (!withYaml.config) throw new Error('Expected initialized test config');
    withYaml.config.endpoints = {
      [EModelEndpoint.google]: { baseURL: '  https://yaml-google-proxy.example.test  ' },
    };
    const yamlResult = await initializeGoogle({
      req: withYaml,
      endpoint: EModelEndpoint.google,
      model_parameters: { model: 'gemini-2.5-flash' },
      db: createDb(),
    });
    expect(yamlResult.llmConfig).toHaveProperty(
      'baseUrl',
      'https://yaml-google-proxy.example.test',
    );

    const withBlankYaml = createReq();
    if (!withBlankYaml.config) throw new Error('Expected initialized test config');
    withBlankYaml.config.endpoints = {
      [EModelEndpoint.google]: { baseURL: '   ' },
    };
    const fallbackResult = await initializeGoogle({
      req: withBlankYaml,
      endpoint: EModelEndpoint.google,
      model_parameters: { model: 'gemini-2.5-flash' },
      db: createDb(),
    });
    expect(fallbackResult.llmConfig).toHaveProperty(
      'baseUrl',
      'https://env-google-proxy.example.test',
    );
  });

  it('expands env placeholders in endpoints.google.baseURL and fails closed when unresolved', async () => {
    process.env.GOOGLE_KEY = 'test-api-key';
    process.env.CUSTOM_GOOGLE_GATEWAY = 'https://expanded-gateway.example.test';
    process.env.CUSTOM_GOOGLE_PATH = 'v1/gemini';
    process.env.CREDS_KEY = '0123456789abcdef0123456789abcdef';
    mockGetGoogleConfig.mockImplementation((credentials, options) =>
      jest.requireActual('./llm').getGoogleConfig(credentials, options),
    );

    const expandedReq = createReq();
    if (!expandedReq.config) throw new Error('Expected initialized test config');
    expandedReq.config.endpoints = {
      [EModelEndpoint.google]: { baseURL: '${CUSTOM_GOOGLE_GATEWAY}' },
    };
    const expanded = await initializeGoogle({
      req: expandedReq,
      endpoint: EModelEndpoint.google,
      model_parameters: { model: 'gemini-2.5-flash' },
      db: createDb(),
    });
    expect(expanded.llmConfig).toHaveProperty('baseUrl', 'https://expanded-gateway.example.test');

    const compositeReq = createReq();
    if (!compositeReq.config) throw new Error('Expected initialized test config');
    compositeReq.config.endpoints = {
      [EModelEndpoint.google]: { baseURL: '${CUSTOM_GOOGLE_GATEWAY}/${CUSTOM_GOOGLE_PATH}' },
    };
    const composite = await initializeGoogle({
      req: compositeReq,
      endpoint: EModelEndpoint.google,
      model_parameters: { model: 'gemini-2.5-flash' },
      db: createDb(),
    });
    expect(composite.llmConfig).toHaveProperty(
      'baseUrl',
      'https://expanded-gateway.example.test/v1/gemini',
    );

    for (const unresolved of [
      '${UNSET_GOOGLE_GATEWAY}',
      '${CUSTOM_GOOGLE_GATEWAY}/${UNSET_GOOGLE_PATH}',
      '${CREDS_KEY}',
    ]) {
      const badReq = createReq();
      if (!badReq.config) throw new Error('Expected initialized test config');
      badReq.config.endpoints = {
        [EModelEndpoint.google]: { baseURL: unresolved },
      };
      await expect(
        initializeGoogle({
          req: badReq,
          endpoint: EModelEndpoint.google,
          model_parameters: { model: 'gemini-2.5-flash' },
          db: createDb(),
        }),
      ).rejects.toThrow('Missing Base URL for google.');
    }
  });

  it('resolves Google base URLs against an injected env without reading process.env', () => {
    process.env.CUSTOM_GOOGLE_GATEWAY = 'https://global-env.example.test';
    process.env.GOOGLE_REVERSE_PROXY = 'https://global-reverse.example.test';

    const injectedEnv = {
      CUSTOM_GOOGLE_GATEWAY: 'https://injected-gw.example.test',
      CUSTOM_GOOGLE_PATH: 'gemini-proxy',
      GOOGLE_REVERSE_PROXY: 'https://injected-reverse.example.test',
    };

    expect(
      resolveGoogleBaseURL('${CUSTOM_GOOGLE_GATEWAY}/${CUSTOM_GOOGLE_PATH}', injectedEnv),
    ).toBe('https://injected-gw.example.test/gemini-proxy');
    expect(getGoogleReverseProxyUrl(undefined, injectedEnv)).toBe(
      'https://injected-reverse.example.test',
    );
    expect(getGoogleReverseProxyUrl('${CUSTOM_GOOGLE_GATEWAY}', {})).toBe(
      '${CUSTOM_GOOGLE_GATEWAY}',
    );
  });
});

describe('initializeGoogle streamRate resolution', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GOOGLE_KEY = 'test-api-key';
  });

  async function initWithConfig(
    endpointsConfig: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const req = createReq();
    (req as unknown as { config: Record<string, unknown> }).config = {
      endpoints: endpointsConfig,
    };
    const result = await initializeGoogle({
      req,
      endpoint: EModelEndpoint.google,
      model_parameters: { model: 'gemini-2.5-flash' },
      db: createDb(),
    });
    return result.llmConfig as Record<string, unknown>;
  }

  it('wires the endpoint streamRate into llmConfig._lc_stream_delay', async () => {
    const llmConfig = await initWithConfig({ [EModelEndpoint.google]: { streamRate: 25 } });
    expect(llmConfig._lc_stream_delay).toBe(25);
  });

  it('preserves the endpoint streamRate when `endpoints.all` exists without one', async () => {
    const llmConfig = await initWithConfig({
      [EModelEndpoint.google]: { streamRate: 25 },
      all: { activityLabel: true },
    });
    expect(llmConfig._lc_stream_delay).toBe(25);
  });

  it('lets `endpoints.all.streamRate` override the endpoint value', async () => {
    const llmConfig = await initWithConfig({
      [EModelEndpoint.google]: { streamRate: 25 },
      all: { streamRate: 10 },
    });
    expect(llmConfig._lc_stream_delay).toBe(10);
  });

  it('lets `endpoints.all.streamRate: 0` disable smoothing explicitly', async () => {
    const llmConfig = await initWithConfig({
      [EModelEndpoint.google]: { streamRate: 25 },
      all: { streamRate: 0 },
    });
    expect(llmConfig._lc_stream_delay).toBe(0);
  });

  it('leaves the delay unset when neither level configures a streamRate', async () => {
    const llmConfig = await initWithConfig({ all: { activityLabel: true } });
    expect(llmConfig._lc_stream_delay).toBeUndefined();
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

describe('initializeGoogle – sentinel key chain', () => {
  const originalEnv = process.env;

  const run = async (db: EndpointDbMethods, endpoint: string = EModelEndpoint.google) => {
    const req = createReq();
    /** The browser still sends the expiry of a key saved before. */
    req.body = { key: '2020-01-01' };
    return initializeGoogle({
      req,
      endpoint,
      model_parameters: { model: 'gemini-2.5-flash' },
      db,
    });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv, GOOGLE_KEY: 'user_provided' };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('with TARS', () => {
    afterEach(clearSysConfig);

    it('uses the sys_config key and never reads the stored personal key', async () => {
      stubSysConfig({ KEY_GEMINI_API: 'g-tars-key' });
      const db = createDb();

      await run(db);

      const [credentials] = getGoogleConfigCall();
      expect(credentials).toEqual({
        [AuthKeys.GOOGLE_API_KEY]: 'g-tars-key',
        [AuthKeys.GOOGLE_SERVICE_KEY]: {},
      });
      expect(db.getUserKey).not.toHaveBeenCalled();
      expect(mockCheckUserKeyExpiry).not.toHaveBeenCalled();
    });

    it.each([
      ['no sys_config key', {}],
      ['the sentinel saved as the sys_config key', { KEY_GEMINI_API: 'user_provided' }],
    ])('throws NO_USER_KEY with %s, even with a personal key stored', async (_label, rows) => {
      stubSysConfig(rows);
      const db = createDb();

      await expect(run(db)).rejects.toThrow('no_user_key');
      expect(db.getUserKey).not.toHaveBeenCalled();
    });

    it('never consults sys_config on the vertexai endpoint', async () => {
      stubSysConfig({ KEY_GEMINI_API: 'g-tars-key' });
      mockLoadServiceKey.mockResolvedValue(null);
      const db = createDb();

      await run(db, Providers.VERTEXAI);

      expect(global.fetch).not.toHaveBeenCalled();
      expect(db.getUserKey).not.toHaveBeenCalled();
    });
  });

  it('uses the stored personal key without TARS', async () => {
    const db = createDb();

    await run(db);

    const [credentials] = getGoogleConfigCall();
    expect(credentials).toEqual({ GOOGLE_API_KEY: 'user-google-key' });
    expect(mockCheckUserKeyExpiry).toHaveBeenCalledWith('2020-01-01', EModelEndpoint.google);
  });
});

describe('initializeGoogle – pwc_tars (enterprise) models on Vertex AI', () => {
  const originalEnv = process.env;
  const serviceKey = {
    type: 'service_account',
    project_id: 'acme-gemini',
    client_email: 'tars@acme-gemini.iam.gserviceaccount.com',
    private_key: 'pk',
  };

  const initializeModel = (model: string) =>
    initializeGoogle({
      req: createReq(),
      endpoint: EModelEndpoint.google,
      model_parameters: { model },
      db: createDb(),
    });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    process.env.GOOGLE_KEY = 'user_provided';
    process.env.VERTEX_PROJECT_ID = 'env-project';
    mockGetGoogleModels.mockResolvedValue([
      'gemini-3.5-flash(enterprise)',
      'gemini-2.5-pro(enterprise)',
    ]);
  });

  afterAll(() => {
    process.env = originalEnv;
    mockGetGoogleModels.mockResolvedValue([]);
  });

  it('refuses an unlisted model without waiting on the key read', async () => {
    mockGetTarsVertexServiceKey.mockReturnValue(new Promise(() => undefined));

    await expect(initializeModel('gemini-9-flash(enterprise)')).rejects.toThrow(
      'not listed by pwc_tars',
    );
  });

  it('names tool responses on the Vertex client, and leaves the Gemini API alone', async () => {
    mockGetTarsVertexServiceKey.mockResolvedValue(serviceKey);

    await initializeModel('gemini-3.5-flash(enterprise)');
    expect(mockNameVertexToolResponses).toHaveBeenCalledTimes(1);

    mockNameVertexToolResponses.mockClear();
    await initializeModel('gemini-3.5-flash');
    expect(mockNameVertexToolResponses).not.toHaveBeenCalled();
  });

  it.each([
    ['a name neither listed nor pinned', 'gemini-9-flash(enterprise)'],
    ['a marker placed elsewhere in the name', 'gemini(enterprise)-3.5-flash'],
    ['a path in the name', 'gemini-3.5-flash(enterprise)/../../../endpoints/other'],
  ])('refuses %s before building a client', async (_label, model) => {
    mockGetTarsVertexServiceKey.mockResolvedValue(serviceKey);

    await expect(initializeModel(model)).rejects.toThrow('not listed by pwc_tars');

    expect(mockGetGoogleConfig).not.toHaveBeenCalled();
  });

  it('runs a model pwc_tars lists without a pin', async () => {
    const { invalidateTarsModelProfilesCache } = jest.requireActual('~/tars/models');
    invalidateTarsModelProfilesCache();
    process.env.TARS_AUTH_URL = 'http://tars.test';
    mockGetGoogleModels.mockResolvedValue([]);
    mockGetTarsVertexServiceKey.mockResolvedValue(serviceKey);
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(
      async (url) =>
        ({
          status: 200,
          ok: true,
          json: async () =>
            String(url).includes('get_model_list')
              ? [{ model_name: 'gemini-3.5-flash(enterprise)' }]
              : { model_profiles: [{ name: 'gemini-3.5-flash(enterprise)', endpoint: null }] },
        }) as Response,
    );

    await initializeModel('gemini-3.5-flash(enterprise)');

    expect(mockGetGoogleConfig).toHaveBeenCalled();
    fetchMock.mockRestore();
    invalidateTarsModelProfilesCache();
  });

  it('refuses a listed model whose row the endpoint list lacks', async () => {
    const { invalidateTarsModelProfilesCache } = jest.requireActual('~/tars/models');
    invalidateTarsModelProfilesCache();
    process.env.TARS_AUTH_URL = 'http://tars.test';
    delete process.env.GOOGLE_LOC;
    mockGetGoogleModels.mockResolvedValue([]);
    mockGetTarsVertexServiceKey.mockResolvedValue(serviceKey);
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(
      async (url) =>
        ({
          status: 200,
          ok: true,
          json: async () =>
            String(url).includes('get_model_list')
              ? [{ model_name: 'gemini-3.5-flash(enterprise)' }]
              : { model_profiles: [] },
        }) as Response,
    );

    await expect(initializeModel('gemini-3.5-flash(enterprise)')).rejects.toThrow(
      'has no known location',
    );

    expect(mockGetGoogleConfig).not.toHaveBeenCalled();
    fetchMock.mockRestore();
    invalidateTarsModelProfilesCache();
  });

  describe('when pwc_tars cannot say where a model runs', () => {
    const { invalidateTarsModelProfilesCache } = jest.requireActual('~/tars/models');
    const model = 'gemini-3.5-flash(enterprise)';
    let fetchMock: jest.SpyInstance;

    beforeEach(() => {
      invalidateTarsModelProfilesCache();
      process.env.TARS_AUTH_URL = 'http://tars.test';
      delete process.env.GOOGLE_LOC;
      mockGetTarsVertexServiceKey.mockResolvedValue(serviceKey);
      fetchMock = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('down'));
    });

    afterEach(() => {
      fetchMock.mockRestore();
      invalidateTarsModelProfilesCache();
    });

    it('refuses a pinned model rather than send it to global', async () => {
      await expect(initializeModel(model)).rejects.toThrow('no known location');

      expect(mockGetGoogleConfig).not.toHaveBeenCalled();
    });

    it('runs it on GOOGLE_LOC, with nothing to read', async () => {
      process.env.GOOGLE_LOC = 'asia-east1';

      await initializeModel(model);

      expect(getGoogleConfigCall()[1].defaultLocation).toBe('asia-east1');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it('runs on Vertex with the sys_config service account and the bare model id', async () => {
    mockGetTarsVertexServiceKey.mockResolvedValue(serviceKey);
    const db = createDb();

    const result = await initializeGoogle({
      req: createReq(),
      endpoint: EModelEndpoint.google,
      model_parameters: { model: 'gemini-3.5-flash(enterprise)', temperature: 0.2 },
      db,
    });

    expect(result.llmConfig).toMatchObject({
      metadata: { tars_model: 'gemini-3.5-flash(enterprise)' },
    });

    const [credentials, options] = getGoogleConfigCall();
    expect(credentials).toEqual({ [AuthKeys.GOOGLE_SERVICE_KEY]: serviceKey });
    expect(options).toMatchObject({
      forceVertex: true,
      projectId: undefined,
      modelOptions: { model: 'gemini-3.5-flash', temperature: 0.2 },
    });
    expect(db.getUserKey).not.toHaveBeenCalled();
    expect(mockResolveTarsProviderKey).not.toHaveBeenCalled();
    expect(mockLoadServiceKey).not.toHaveBeenCalled();
  });

  it('falls back to the service key file when sys_config holds none', async () => {
    mockGetTarsVertexServiceKey.mockResolvedValue(undefined);
    mockLoadServiceKey.mockResolvedValue(serviceKey);
    process.env.GOOGLE_SERVICE_KEY_FILE = '/keys/vertex.json';

    await initializeModel('gemini-2.5-pro(enterprise)');

    expect(mockLoadServiceKey).toHaveBeenCalledWith('/keys/vertex.json');
    const [credentials, options] = getGoogleConfigCall();
    expect(credentials).toEqual({ [AuthKeys.GOOGLE_SERVICE_KEY]: serviceKey });
    expect(options).toMatchObject({ modelOptions: { model: 'gemini-2.5-pro' } });
  });

  it('refuses with a setup hint when no service account is available', async () => {
    mockGetTarsVertexServiceKey.mockResolvedValue(undefined);
    mockLoadServiceKey.mockResolvedValue(null);

    await expect(initializeModel('gemini-3.5-flash(enterprise)')).rejects.toThrow(
      'KEY_VERTEX_AI_API',
    );
    expect(mockGetGoogleConfig).not.toHaveBeenCalled();
  });

  it.each([
    ['a project, which Vertex could not bill', { client_email: 'a@b.c', private_key: 'pk' }],
    ['a private key, which Google auth signs with', { project_id: 'p', client_email: 'a@b.c' }],
    ['a client email, as an OAuth client lacks', { project_id: 'p', private_key: 'pk' }],
  ])('refuses a key file without %s', async (_label, key) => {
    mockGetTarsVertexServiceKey.mockResolvedValue(undefined);
    mockLoadServiceKey.mockResolvedValue(key);

    await expect(initializeModel('gemini-3.5-flash(enterprise)')).rejects.toThrow(
      'needs a service account',
    );
  });

  it('refuses when reading the key file throws, instead of calling Vertex without a project', async () => {
    mockGetTarsVertexServiceKey.mockResolvedValue(undefined);
    mockLoadServiceKey.mockRejectedValue(new Error('EACCES'));

    await expect(initializeModel('gemini-3.5-flash(enterprise)')).rejects.toThrow(
      'needs a service account',
    );
  });

  it('ignores a configured GOOGLE_KEY, which is not a Vertex credential', async () => {
    process.env.GOOGLE_KEY = 'real-gemini-api-key';
    mockGetTarsVertexServiceKey.mockResolvedValue(serviceKey);

    await initializeModel('gemini-3.5-flash(enterprise)');

    const [credentials, options] = getGoogleConfigCall();
    expect(credentials).toEqual({ [AuthKeys.GOOGLE_SERVICE_KEY]: serviceKey });
    expect(options).toMatchObject({ forceVertex: true });
    expect(mockResolveTarsProviderKey).not.toHaveBeenCalled();
  });

  it("drops the Gemini API's reverse proxy and auth header, and defaults to the global location", async () => {
    process.env.GOOGLE_REVERSE_PROXY = 'https://gemini-proxy.example.com';
    process.env.GOOGLE_AUTH_HEADER = 'true';
    mockIsEnabled.mockReturnValue(true);
    mockGetTarsVertexServiceKey.mockResolvedValue(serviceKey);

    await initializeModel('gemini-3.5-flash(enterprise)');

    const [, options] = getGoogleConfigCall();
    expect(options.reverseProxyUrl).toBeUndefined();
    expect(options.authHeader).toBeUndefined();
    expect(options.defaultLocation).toBe('global');
  });

  it('keeps the reverse proxy and auth header for an unmarked model', async () => {
    process.env.GOOGLE_REVERSE_PROXY = 'https://gemini-proxy.example.com';
    process.env.GOOGLE_AUTH_HEADER = 'true';
    mockIsEnabled.mockReturnValue(true);

    await initializeModel('gemini-3.5-flash');

    const [, options] = getGoogleConfigCall();
    expect(options.reverseProxyUrl).toBe('https://gemini-proxy.example.com');
    expect(options.authHeader).toBe(true);
    expect(options.defaultLocation).toBeUndefined();
  });

  it('leaves unmarked Gemini models on the Gemini API key chain', async () => {
    await initializeModel('gemini-3.5-flash');

    expect(mockGetTarsVertexServiceKey).not.toHaveBeenCalled();
    expect(mockGetGoogleConfig.mock.results[0].value.llmConfig).not.toHaveProperty('metadata');
    const [credentials, options] = getGoogleConfigCall();
    expect(credentials).toEqual({ GOOGLE_API_KEY: 'user-google-key' });
    expect(options).toMatchObject({
      forceVertex: false,
      modelOptions: { model: 'gemini-3.5-flash' },
    });
  });
});
