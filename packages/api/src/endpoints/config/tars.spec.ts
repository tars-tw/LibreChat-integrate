const mockSysConfig = jest.fn();

jest.mock('~/tars/sysconfig', () => ({
  ...jest.requireActual('~/tars/sysconfig'),
  getTarsSysConfigValue: (key: string) => mockSysConfig(key),
}));

import { FileSources } from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import type { ServerRequest } from '~/types';
import { invalidateTarsLiteLLMModels } from '~/tars';
import { loadDefaultEndpointModels } from './defaults';
import { createModelsService } from './service';

const SYS_CONFIG: Record<string, string> = {
  KEY_LITELLM_BASE_URL: 'http://litellm:4000',
  KEY_LITELLM_API_KEY: 'sk-shared',
};
const GATEWAY_MODELS = [
  { model_name: 'gpt-5.6-sol', litellm_params: { model: 'openai/gpt-5.6-sol' } },
  { model_name: 'deepseek-flash', litellm_params: { model: 'deepseek/deepseek-flash' } },
  { model_name: 'claude-sonnet-4-6', litellm_params: { model: 'anthropic/claude-sonnet-4-6' } },
  { model_name: 'gemini-3.6-flash', litellm_params: { model: 'gemini/gemini-3.6-flash' } },
];

function loaders() {
  return {
    getOpenAIModels: jest.fn().mockResolvedValue(['gpt']),
    getAnthropicModels: jest.fn().mockResolvedValue(['claude']),
    getGoogleModels: jest.fn().mockReturnValue(['gemini']),
    getBedrockModels: jest.fn().mockReturnValue(['nova']),
  };
}

const req = { user: { id: 'user-1', tenantId: 'tenant-1' } } as ServerRequest;
const config: AppConfig = {
  config: {},
  fileStrategy: FileSources.local,
  imageOutputType: 'png',
  endpoints: {},
};
const tarsAuthURL = process.env.TARS_AUTH_URL;

beforeEach(() => {
  invalidateTarsLiteLLMModels();
  process.env.TARS_AUTH_URL = 'http://tars:5000';
  mockSysConfig.mockImplementation(async (key: string) => SYS_CONFIG[key]);
});

afterEach(() => {
  jest.restoreAllMocks();
  if (tarsAuthURL === undefined) {
    delete process.env.TARS_AUTH_URL;
  } else {
    process.env.TARS_AUTH_URL = tarsAuthURL;
  }
});

describe('scoped default model discovery on a pwc_tars deployment', () => {
  it.each([
    ['openAI', ['gpt-5.6-sol', 'deepseek-flash']],
    ['anthropic', ['claude-sonnet-4-6']],
    ['google', ['gemini-3.6-flash']],
  ])('lists %s from the gateway, as the full catalog does', async (endpoint, models) => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ data: GATEWAY_MODELS }), { status: 200 }));
    const deps = loaders();
    await expect(
      loadDefaultEndpointModels(req, config, endpoint, undefined, deps),
    ).resolves.toEqual({
      [endpoint]: models,
    });
    for (const loader of Object.values(deps)) {
      expect(loader).not.toHaveBeenCalled();
    }
  });

  it('lists nothing, and asks no provider, while the gateway cannot answer', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('gateway down'));
    const deps = loaders();
    await expect(
      loadDefaultEndpointModels(req, config, 'openAI', undefined, deps),
    ).resolves.toEqual({
      openAI: [],
    });
    expect(deps.getOpenAIModels).not.toHaveBeenCalled();
  });

  it('leaves the endpoints the gateway does not list on their own source', async () => {
    const deps = loaders();
    await expect(
      loadDefaultEndpointModels(req, config, 'bedrock', undefined, deps),
    ).resolves.toEqual({
      bedrock: ['nova'],
    });
  });
});

describe("one endpoint's models on a pwc_tars deployment without provider keys", () => {
  const originalEndpoints = process.env.ENDPOINTS;
  afterEach(() => {
    if (originalEndpoints === undefined) {
      delete process.env.ENDPOINTS;
    } else {
      process.env.ENDPOINTS = originalEndpoints;
    }
  });

  /** A deployment whose `.env` holds no provider key: no default endpoint is configured. */
  function service() {
    return createModelsService({
      getAppConfig: jest.fn().mockResolvedValue(config),
      loadDefaultModels: jest.fn().mockResolvedValue({}),
      loadConfigModels: jest.fn().mockResolvedValue({}),
      defaultEndpointsConfig: {},
      loadAsyncEndpoints: jest.fn().mockResolvedValue({ google: false }),
      loadDefaultEndpointModels: jest.fn(async (_req, _config, endpoint: string) => ({
        [endpoint]: ['listed'],
      })),
    });
  }

  it.each(['openAI', 'anthropic', 'google'])('finds %s, which the gateway serves', async (name) => {
    await expect(service().getRequestModelsConfig(req, name)).resolves.toEqual({
      ok: true,
      modelsConfig: { [name]: ['listed'] },
    });
  });

  it('still leaves out an endpoint the ENDPOINTS list does not name', async () => {
    process.env.ENDPOINTS = 'google';
    await expect(service().getRequestModelsConfig(req, 'openAI')).resolves.toMatchObject({
      ok: false,
      status: 404,
    });
  });

  it('finds none without pwc_tars', async () => {
    delete process.env.TARS_AUTH_URL;
    await expect(service().getRequestModelsConfig(req, 'openAI')).resolves.toMatchObject({
      ok: false,
      status: 404,
    });
  });
});

describe('a provider listed in a group of its own (DeepSeek)', () => {
  function service() {
    return createModelsService({
      getAppConfig: jest.fn().mockResolvedValue(config),
      loadDefaultModels: jest.fn().mockResolvedValue({}),
      loadConfigModels: jest.fn().mockResolvedValue({}),
      defaultEndpointsConfig: {},
      loadAsyncEndpoints: jest.fn().mockResolvedValue({ google: false }),
    });
  }

  beforeEach(() => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ data: GATEWAY_MODELS }), { status: 200 }));
  });

  it('is left out of the OpenAI list people pick from', async () => {
    await expect(
      service().getRequestModelsConfig({ ...req, config } as ServerRequest, 'openAI'),
    ).resolves.toEqual({ ok: true, modelsConfig: { openAI: ['gpt-5.6-sol'] } });
  });

  it('is still accepted under OpenAI where a saved conversation or agent is checked', async () => {
    await expect(
      service().getEndpointModelsConfig({ ...req, config } as ServerRequest, 'openAI'),
    ).resolves.toEqual({ openAI: ['gpt-5.6-sol', 'deepseek-flash'] });
  });
});
