jest.mock('./app');
jest.mock('~/models', () => ({
  getUserKeyValues: jest.fn(),
  initializeMessageBudget: jest.fn(),
  initializeChannelStorageConfig: jest.fn(),
}));
jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { debug: jest.fn(), error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}));

const {
  createModelsService,
  invalidateTarsSysConfigCache,
  reorderTarsWhitelistedModels,
  invalidateTarsLiteLLMModels,
  invalidateTarsModelProfilesCache,
} = require('@librechat/api');
const loadDefaultModels = require('./loadDefaultModels');
const loadConfigModels = require('./loadConfigModels');

/**
 * Every path that serves a built-in model list must carry the models pwc_tars's LiteLLM gateway
 * serves: the full catalog (`loadDefaultModels`), the picker's `GET /api/models?endpoint=…` and
 * the agent validation catalog (`getEndpointModelsConfig`, Google also under `vertexai`). An
 * upstream rebase once added the per-endpoint path without the TARS hook and the picker lost
 * pwc_tars's models while the full-catalog tests stayed green, so each path is read here through
 * the loaders the app wires, with only pwc_tars's and the gateway's HTTP replies stubbed.
 */

const GATEWAY = 'http://litellm.test:4000';
/** One chat model per built-in endpoint, the Vertex-served `(enterprise)` Gemini among them. */
const SERVED = {
  openAI: 'gpt-5.4-mini',
  anthropic: 'claude-sonnet-4-6',
  google: 'gemini-3.5-flash(enterprise)',
};
const GATEWAY_ROWS = [
  { model_name: SERVED.openAI, litellm_params: { model: 'openai/gpt-5.4-mini' } },
  { model_name: SERVED.anthropic, litellm_params: { model: 'anthropic/claude-sonnet-4-6' } },
  { model_name: SERVED.google, litellm_params: { model: 'vertex_ai/gemini-3.5-flash' } },
];
/** Cleared so no provider discovery leaves the process: the test setup sets `OPENAI_API_KEY`. */
const ENV_KEYS = [
  'TARS_AUTH_URL',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GOOGLE_KEY',
  'GOOGLE_MODELS',
  'OPENAI_MODELS',
  'ANTHROPIC_MODELS',
  'ENDPOINTS',
];

const reply = (body) => ({ status: 200, ok: true, json: async () => body });

function stubTars({ gateway }) {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/settings/list_sys_configs') {
      return reply(
        gateway
          ? [
              { key: 'KEY_LITELLM_BASE_URL', value: GATEWAY, status: 'active' },
              { key: 'KEY_LITELLM_API_KEY', value: 'sk-shared', status: 'active' },
            ]
          : [],
      );
    }
    if (url.pathname === '/api/model/get_model_list') {
      return reply(Object.values(SERVED).map((model_name) => ({ model_name })));
    }
    if (url.origin === GATEWAY && url.pathname === '/model/info') {
      return reply({ data: GATEWAY_ROWS });
    }
    throw new Error(`unexpected call: ${url.href}`);
  });
}

const service = createModelsService({
  getAppConfig: async () => {
    throw new Error('the config is on the request');
  },
  loadDefaultModels,
  loadConfigModels,
  loadAsyncEndpoints: async () => ({ google: { userProvide: false } }),
  defaultEndpointsConfig: {},
  orderModels: reorderTarsWhitelistedModels,
});

const request = (query = {}) => ({
  user: { id: 'user-1' },
  config: { endpoints: {} },
  query,
  body: {},
});

/** The list each serving path hands out for one endpoint, by path. */
async function listsByPath(endpoint) {
  const full = await service.loadModels(request());
  const scoped = await service.getRequestModelsConfig(request({ endpoint }));
  const agent = await service.getEndpointModelsConfig(request(), endpoint);
  const lists = {
    'full catalog': full[endpoint],
    [`GET /api/models?endpoint=${endpoint}`]: scoped.ok
      ? scoped.modelsConfig[endpoint]
      : scoped.error,
    [`agent catalog (${endpoint})`]: agent[endpoint],
  };
  if (endpoint === 'google') {
    const vertex = await service.getEndpointModelsConfig(request(), 'vertexai');
    lists['agent catalog (vertexai)'] = vertex.google ?? vertex.vertexai;
  }
  return lists;
}

describe('pwc_tars LiteLLM models on every built-in model path', () => {
  const saved = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    process.env.TARS_AUTH_URL = 'http://tars.test';
    process.env.ENDPOINTS = 'openAI,anthropic,google';
    invalidateTarsSysConfigCache();
    invalidateTarsLiteLLMModels();
    invalidateTarsModelProfilesCache();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    for (const key of ENV_KEYS) {
      if (saved[key] == null) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }
  });

  it.each(Object.entries(SERVED))(
    'lists the gateway model for %s on every path',
    async (endpoint, model) => {
      stubTars({ gateway: true });
      const lists = await listsByPath(endpoint);
      for (const [path, models] of Object.entries(lists)) {
        expect({ path, listed: Array.isArray(models) && models.includes(model) }).toEqual({
          path,
          listed: true,
        });
      }
    },
  );

  it.each(Object.entries(SERVED))(
    'lists nothing for %s on any path while pwc_tars names no gateway',
    async (endpoint, model) => {
      stubTars({ gateway: false });
      const lists = await listsByPath(endpoint);
      for (const [path, models] of Object.entries(lists)) {
        expect({ path, listed: Array.isArray(models) && models.includes(model) }).toEqual({
          path,
          listed: false,
        });
      }
    },
  );
});
