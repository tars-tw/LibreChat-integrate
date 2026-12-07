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
  invalidateTarsModelProfilesCache,
} = require('@librechat/api');
const loadDefaultModels = require('./loadDefaultModels');
const loadConfigModels = require('./loadConfigModels');

/**
 * Every path that serves the Google model list must carry pwc_tars's `(enterprise)` Gemini
 * profiles: the full catalog (`loadDefaultModels`), the picker's `GET /api/models?endpoint=google`
 * and the agent validation catalog (`getEndpointModelsConfig`, also under `vertexai`). An upstream
 * rebase once added the per-endpoint path without the TARS hook and the picker lost these models
 * while the full-catalog tests stayed green, so each path is read here through the loaders the app
 * wires, with only pwc_tars's HTTP replies stubbed.
 */

const ENTERPRISE = 'gemini-3.5-flash(enterprise)';
const SERVICE_ACCOUNT = JSON.stringify({
  type: 'service_account',
  project_id: 'tars-test',
  client_email: 'vertex@tars-test.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----\n',
});
/** Cleared so no provider discovery leaves the process: the test setup sets `OPENAI_API_KEY`. */
const ENV_KEYS = [
  'TARS_AUTH_URL',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GOOGLE_MODELS',
  'GOOGLE_LOC',
  'ENDPOINTS',
];

const reply = (body) => ({ status: 200, ok: true, json: async () => body });

function stubTars({ vertexKey }) {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const { pathname } = new URL(String(input));
    if (pathname === '/api/settings/list_sys_configs') {
      return reply(
        vertexKey == null ? [] : [{ key: 'KEY_VERTEX_AI_API', value: vertexKey, status: 'active' }],
      );
    }
    if (pathname === '/api/model/get_model_list') {
      return reply([{ model_name: 'gpt-5.4-mini' }, { model_name: ENTERPRISE }]);
    }
    throw new Error(`unexpected pwc_tars call: ${pathname}`);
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

/** The Google list each serving path hands out, by path. */
async function googleListsByPath() {
  const full = await service.loadModels(request());
  const scoped = await service.getRequestModelsConfig(request({ endpoint: 'google' }));
  const agentGoogle = await service.getEndpointModelsConfig(request(), 'google');
  const agentVertex = await service.getEndpointModelsConfig(request(), 'vertexai');
  return {
    'full catalog': full.google,
    'GET /api/models?endpoint=google': scoped.ok ? scoped.modelsConfig.google : scoped.error,
    'agent catalog (google)': agentGoogle.google,
    'agent catalog (vertexai)': agentVertex.google ?? agentVertex.vertexai,
  };
}

describe('pwc_tars Vertex models on every Google model path', () => {
  const saved = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    process.env.TARS_AUTH_URL = 'http://tars.test';
    invalidateTarsSysConfigCache();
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

  it('lists the enterprise models on every path when the service account is usable', async () => {
    stubTars({ vertexKey: SERVICE_ACCOUNT });
    const lists = await googleListsByPath();
    for (const [path, models] of Object.entries(lists)) {
      expect({ path, hasEnterprise: Array.isArray(models) && models.includes(ENTERPRISE) }).toEqual(
        { path, hasEnterprise: true },
      );
    }
  });

  it('hides them on every path when pwc_tars holds no service account', async () => {
    stubTars({ vertexKey: null });
    const lists = await googleListsByPath();
    for (const [path, models] of Object.entries(lists)) {
      expect({ path, hasEnterprise: Array.isArray(models) && models.includes(ENTERPRISE) }).toEqual(
        { path, hasEnterprise: false },
      );
    }
  });
});
