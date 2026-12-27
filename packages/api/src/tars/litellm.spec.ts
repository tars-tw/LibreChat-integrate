const mockSysConfig = jest.fn();

jest.mock('./sysconfig', () => ({
  getTarsSysConfigValue: (key: string) => mockSysConfig(key),
}));

import { EModelEndpoint } from 'librechat-data-provider';
import { Providers, initializeModel } from '@librechat/agents';
import type { InitializeResultBase } from '~/types';
import { getLLMConfig as getAnthropicLLMConfig } from '~/endpoints/anthropic/llm';
import { getOpenAIConfig } from '~/endpoints/openai/config';
import {
  googleReasoningLevel,
  openAIReasoningLevel,
  isTarsLiteLLMConfigured,
  anthropicReasoningLevel,
  withTarsLiteLLMModels,
  withTarsGatewayEndpoints,
  claimedTarsLiteLLMProviders,
  withTarsLiteLLMProviderEndpoints,
  tarsLiteLLMEndpointsInjectionFailed,
  tarsLiteLLMEndpointProviders,
  getTarsLiteLLMProviderModels,
  getTarsLiteLLMContextWindow,
  isTarsLiteLLMTextOnly,
  holdToTarsLiteLLMModel,
  withTarsLiteLLMTokenomics,
  refuseTarsDirectProvider,
  requireTarsLiteLLMRoute,
  resolveTarsLiteLLMRoute,
  listTarsLocalChatModels,
  resolveTarsCustomLiteLLMRoute,
  getTarsLiteLLMModelsVersion,
  invalidateTarsLiteLLMModels,
  routeSpeechThroughTarsLiteLLM,
  routeOpenAIConfigThroughTarsLiteLLM,
  routeAnthropicConfigThroughTarsLiteLLM,
} from './litellm';

const ROUTE = { baseURL: 'http://litellm:4000', apiKey: 'sk-shared' };
const SYS_CONFIG: Record<string, string> = {
  KEY_LITELLM_BASE_URL: 'http://litellm:4000/v1/',
  KEY_LITELLM_API_KEY: 'sk-shared',
};

type GatewayRow =
  | string
  | {
      name: string;
      model: string;
      mode?: string;
      info?: Record<string, unknown>;
      params?: Record<string, unknown>;
    };

/** LiteLLM's `GET /model/info`; a bare name is an OpenAI chat model. */
function gatewayModels(rows: GatewayRow[] | Error) {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    if (rows instanceof Error) {
      throw rows;
    }
    expect(String(input)).toBe('http://litellm:4000/model/info');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer sk-shared');
    const data = rows.map((row) => {
      const { name, model, mode, info, params } =
        typeof row === 'string'
          ? {
              name: row,
              model: `openai/${row}`,
              mode: undefined,
              info: undefined,
              params: undefined,
            }
          : row;
      return {
        model_name: name,
        litellm_params: { model, ...params },
        model_info: { mode, ...info },
      };
    });
    return new Response(JSON.stringify({ data }), { status: 200 });
  });
}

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

describe('getTarsLiteLLMModelsVersion', () => {
  const versionOf = (rows: GatewayRow[] | Error) => {
    invalidateTarsLiteLLMModels();
    gatewayModels(rows);
    return getTarsLiteLLMModelsVersion();
  };
  const grok = { name: 'grok', model: 'xai/grok' };

  it('changes with the models, their provider and their limits, not with their order', async () => {
    const version = await versionOf(['gpt-6-sol', grok]);

    expect(version).toMatch(/^[0-9a-f]{16}$/);
    await expect(versionOf([grok, 'gpt-6-sol'])).resolves.toBe(version);
    for (const changed of [
      ['gpt-6-sol'],
      ['gpt-6-sol', grok, 'gpt-6-luna'],
      ['gpt-6-sol', { ...grok, model: 'openai/grok' }],
      ['gpt-6-sol', { ...grok, info: { max_output_tokens: 4096 } }],
    ]) {
      await expect(versionOf(changed)).resolves.not.toBe(version);
    }
  });

  it('asks the gateway no more often than its list is cached', async () => {
    const fetchSpy = gatewayModels(['gpt-6-sol']);
    await getTarsLiteLLMModelsVersion();
    await getTarsLiteLLMModelsVersion();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('is null while the gateway cannot be read, and without pwc_tars', async () => {
    await expect(versionOf(new Error('ECONNREFUSED'))).resolves.toBeNull();
    delete process.env.TARS_AUTH_URL;
    await expect(versionOf(['gpt-6-sol'])).resolves.toBeNull();
  });
});

describe('resolveTarsLiteLLMRoute', () => {
  it('routes a model the gateway serves, normalizing its root', async () => {
    gatewayModels(['gpt-6-sol', 'gpt-4o-mini-transcribe']);
    await expect(resolveTarsLiteLLMRoute('gpt-6-sol')).resolves.toEqual(ROUTE);
    await expect(resolveTarsLiteLLMRoute('gpt-4o-mini-transcribe')).resolves.toEqual(ROUTE);
  });

  it('reads the model list once a minute, not per call', async () => {
    const fetchSpy = gatewayModels(['gpt-6-sol']);
    await resolveTarsLiteLLMRoute('gpt-6-sol');
    await resolveTarsLiteLLMRoute('gpt-6-sol');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('keeps models the gateway does not serve, or every model while it cannot answer, direct', async () => {
    gatewayModels(['gpt-6-sol']);
    await expect(resolveTarsLiteLLMRoute('gpt-4o')).resolves.toBeNull();
    invalidateTarsLiteLLMModels();
    jest.restoreAllMocks();
    gatewayModels(new Error('ECONNREFUSED'));
    await expect(resolveTarsLiteLLMRoute('gpt-6-sol')).resolves.toBeNull();
  });

  it('stays direct while the gateway is unconfigured or incomplete', async () => {
    const fetchSpy = gatewayModels(['gpt-6-sol']);
    mockSysConfig.mockImplementation(async () => undefined);
    await expect(resolveTarsLiteLLMRoute('gpt-6-sol')).resolves.toBeNull();
    mockSysConfig.mockImplementation(async (key: string) =>
      key === 'KEY_LITELLM_API_KEY' ? undefined : SYS_CONFIG[key],
    );
    await expect(resolveTarsLiteLLMRoute('gpt-6-sol')).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('requireTarsLiteLLMRoute', () => {
  it('routes a model the gateway serves', async () => {
    gatewayModels(['gpt-6-sol']);
    await expect(requireTarsLiteLLMRoute('gpt-6-sol')).resolves.toEqual(ROUTE);
  });

  it('refuses a model the gateway does not serve rather than letting it go direct', async () => {
    gatewayModels(['gpt-6-sol']);
    await expect(requireTarsLiteLLMRoute('gpt-4o')).rejects.toThrow(
      'Model "gpt-4o" is not available: models are served through TARS-LLM',
    );
  });

  it('refuses every model while the gateway cannot answer or pwc_tars names none', async () => {
    gatewayModels(new Error('ECONNREFUSED'));
    await expect(requireTarsLiteLLMRoute('gpt-6-sol')).rejects.toThrow('is not available');
    mockSysConfig.mockImplementation(async () => undefined);
    await expect(requireTarsLiteLLMRoute('gpt-6-sol')).rejects.toThrow('is not available');
  });

  it('leaves the endpoint its own path on a deployment without pwc_tars', async () => {
    delete process.env.TARS_AUTH_URL;
    mockSysConfig.mockImplementation(async () => undefined);
    await expect(requireTarsLiteLLMRoute('gpt-4o')).resolves.toBeNull();
  });
});

describe('resolveTarsCustomLiteLLMRoute', () => {
  const adapter = jest.fn(async (model: string) => model === 'lora-adapter');

  beforeEach(() => adapter.mockClear());

  it('routes a model the gateway serves without asking whether it is an adapter', async () => {
    gatewayModels(['Qwen']);
    await expect(resolveTarsCustomLiteLLMRoute('Qwen', adapter)).resolves.toEqual(ROUTE);
    expect(adapter).not.toHaveBeenCalled();
  });

  it('leaves only an adapter pwc_tars deployed to the endpoint itself', async () => {
    gatewayModels(['Qwen']);
    await expect(resolveTarsCustomLiteLLMRoute('lora-adapter', adapter)).resolves.toBeNull();
    await expect(resolveTarsCustomLiteLLMRoute('unregistered', adapter)).rejects.toThrow(
      'Model "unregistered" is not available: models are served through TARS-LLM',
    );
  });

  it('refuses a model the gateway does not serve on an endpoint that hosts no adapters', async () => {
    gatewayModels(['Qwen']);
    await expect(resolveTarsCustomLiteLLMRoute('lora-adapter')).rejects.toThrow('is not available');
  });

  it('refuses every model, an adapter included, while the gateway cannot answer or is not named', async () => {
    gatewayModels(new Error('ECONNREFUSED'));
    await expect(resolveTarsCustomLiteLLMRoute('Qwen', adapter)).rejects.toThrow(
      'is not available',
    );
    await expect(resolveTarsCustomLiteLLMRoute('lora-adapter', adapter)).rejects.toThrow(
      'is not available',
    );
    mockSysConfig.mockImplementation(async () => undefined);
    await expect(resolveTarsCustomLiteLLMRoute('lora-adapter', adapter)).rejects.toThrow(
      'is not available',
    );
    expect(adapter).not.toHaveBeenCalled();
  });

  it('leaves the endpoint its own path on a deployment without pwc_tars', async () => {
    delete process.env.TARS_AUTH_URL;
    const fetchSpy = gatewayModels(['Qwen']);
    await expect(resolveTarsCustomLiteLLMRoute('anything')).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('listTarsLocalChatModels', () => {
  const adapter = async (model: string) => model === 'lora-adapter';
  const loaded = ['Qwen', 'lora-adapter', 'unregistered', 'whisper'];

  it("keeps the gateway's chat models and the deployed adapters, in the order given", async () => {
    gatewayModels([
      { name: 'Qwen', model: 'hosted_vllm/Qwen' },
      { name: 'whisper', model: 'hosted_vllm/whisper', mode: 'audio_transcription' },
    ]);
    await expect(listTarsLocalChatModels(loaded, adapter)).resolves.toEqual([
      'Qwen',
      'lora-adapter',
    ]);
  });

  it('lists nothing while the gateway cannot answer, and without pwc_tars', async () => {
    gatewayModels(new Error('ECONNREFUSED'));
    await expect(listTarsLocalChatModels(loaded, adapter)).resolves.toEqual([]);
    delete process.env.TARS_AUTH_URL;
    await expect(listTarsLocalChatModels(loaded, adapter)).resolves.toEqual([]);
  });
});

describe('refuseTarsDirectProvider', () => {
  it('refuses an endpoint that calls its provider itself, whether or not the gateway answers', () => {
    expect(() => refuseTarsDirectProvider('bedrock')).toThrow('served through TARS-LLM');
    mockSysConfig.mockImplementation(async () => undefined);
    expect(() => refuseTarsDirectProvider('azureOpenAI')).toThrow('served through TARS-LLM');
  });

  it('refuses nothing on a deployment without pwc_tars', () => {
    delete process.env.TARS_AUTH_URL;
    expect(() => refuseTarsDirectProvider('bedrock')).not.toThrow();
  });
});

describe('withTarsGatewayEndpoints', () => {
  const defaults = {
    openAI: { userProvide: true, userProvideURL: true },
    anthropic: false as const,
    google: undefined,
    azureOpenAI: { userProvide: true },
    agents: { userProvide: false },
  };

  it('turns on the gateway endpoints and off the direct ones, whatever .env set', () => {
    expect(withTarsGatewayEndpoints(defaults)).toEqual({
      openAI: { userProvide: false },
      anthropic: { userProvide: false },
      google: { userProvide: false },
      azureOpenAI: false,
      bedrock: false,
      agents: { userProvide: false },
    });
  });

  it('changes nothing on a deployment without pwc_tars', () => {
    delete process.env.TARS_AUTH_URL;
    expect(withTarsGatewayEndpoints(defaults)).toEqual(defaults);
  });
});

describe('isTarsLiteLLMConfigured', () => {
  it('is true only when both the gateway address and its key are set', async () => {
    await expect(isTarsLiteLLMConfigured()).resolves.toBe(true);
    mockSysConfig.mockImplementation(async (key: string) =>
      key === 'KEY_LITELLM_BASE_URL' ? undefined : SYS_CONFIG[key],
    );
    await expect(isTarsLiteLLMConfigured()).resolves.toBe(false);
    mockSysConfig.mockImplementation(async (key: string) =>
      key === 'KEY_LITELLM_API_KEY' ? '' : SYS_CONFIG[key],
    );
    await expect(isTarsLiteLLMConfigured()).resolves.toBe(false);
  });
});

describe('context windows from LiteLLM', () => {
  const rows: GatewayRow[] = [
    { name: 'gpt56-luna-dev', model: 'openai/gpt56-luna-dev', info: { max_input_tokens: 400000 } },
    {
      name: 'gpt-5.4',
      model: 'openai/gpt-5.4',
      info: { max_input_tokens: 400000, tars: { context_windows: 128000 } },
    },
    { name: 'no-window', model: 'openai/no-window', info: { max_input_tokens: null } },
    { name: 'bad-window', model: 'openai/bad-window', info: { max_input_tokens: '400000' } },
  ];

  it('reads the window LiteLLM lists, the tars block first', async () => {
    gatewayModels(rows);
    await expect(getTarsLiteLLMContextWindow('gpt56-luna-dev')).resolves.toBe(400000);
    await expect(getTarsLiteLLMContextWindow('gpt-5.4')).resolves.toBe(128000);
  });

  it('gives none for a model without a usable window or one the gateway does not list', async () => {
    gatewayModels(rows);
    await expect(getTarsLiteLLMContextWindow('no-window')).resolves.toBeUndefined();
    await expect(getTarsLiteLLMContextWindow('bad-window')).resolves.toBeUndefined();
    await expect(getTarsLiteLLMContextWindow('unlisted')).resolves.toBeUndefined();
    await expect(getTarsLiteLLMContextWindow(undefined)).resolves.toBeUndefined();
  });

  it('gives none while the gateway cannot answer', async () => {
    gatewayModels(new Error('gateway down'));
    await expect(getTarsLiteLLMContextWindow('gpt-5.4')).resolves.toBeUndefined();
  });

  it('asks nothing without pwc_tars', async () => {
    delete process.env.TARS_AUTH_URL;
    const fetchSpy = gatewayModels(rows);
    await expect(getTarsLiteLLMContextWindow('gpt-5.4')).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('replaces the window of the listed models in a token-config map and keeps the rest', async () => {
    gatewayModels(rows);
    const map = {
      openAI: {
        'gpt-5.4': { context: 1050000, prompt: 2.5, completion: 15 },
        'gpt56-luna-dev': {},
        'no-window': { context: 8000 },
      },
      bedrock: { nova: { context: 300000 } },
    };
    await expect(withTarsLiteLLMTokenomics(map)).resolves.toEqual({
      openAI: {
        'gpt-5.4': { context: 128000, prompt: 2.5, completion: 15 },
        'gpt56-luna-dev': { context: 400000 },
        'no-window': { context: 8000 },
      },
      bedrock: { nova: { context: 300000 } },
    });
  });

  it('returns the map as it is while the gateway cannot answer', async () => {
    gatewayModels(new Error('gateway down'));
    const map = { openAI: { 'gpt-5.4': { context: 1050000 } } };
    await expect(withTarsLiteLLMTokenomics(map)).resolves.toBe(map);
  });
});

/** Built endpoint options, as loose as the client options each provider returns. */
function builtOptions(
  llmConfig: Record<string, unknown>,
  endpointTokenConfig?: InitializeResultBase['endpointTokenConfig'],
): InitializeResultBase {
  return {
    llmConfig: llmConfig as InitializeResultBase['llmConfig'],
    ...(endpointTokenConfig && { endpointTokenConfig }),
  };
}

describe('image support from LiteLLM', () => {
  const rows: GatewayRow[] = [
    { name: 'text-model', model: 'hosted_vllm/text-model', info: { supports_vision: false } },
    { name: 'vision-model', model: 'openai/vision-model', info: { supports_vision: true } },
    { name: 'unset-model', model: 'openai/unset-model', info: { supports_vision: null } },
    'bare-model',
  ];

  it('marks only a model LiteLLM explicitly lists without vision', async () => {
    gatewayModels(rows);
    await expect(isTarsLiteLLMTextOnly('text-model')).resolves.toBe(true);
    for (const model of ['vision-model', 'unset-model', 'bare-model', 'unlisted', undefined]) {
      await expect(isTarsLiteLLMTextOnly(model)).resolves.toBe(false);
    }
  });

  it('marks nothing while the gateway cannot answer', async () => {
    gatewayModels(new Error('gateway down'));
    await expect(isTarsLiteLLMTextOnly('text-model')).resolves.toBe(false);
  });

  it('asks nothing without pwc_tars', async () => {
    delete process.env.TARS_AUTH_URL;
    const fetchSpy = gatewayModels(rows);
    await expect(isTarsLiteLLMTextOnly('text-model')).resolves.toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('prices and output limits from LiteLLM', () => {
  const rows: GatewayRow[] = [
    {
      name: 'claude-sonnet-4-6',
      model: 'anthropic/claude-sonnet-4-6',
      info: {
        max_input_tokens: 192000,
        max_output_tokens: 64000,
        input_cost_per_token: 3e-6,
        output_cost_per_token: 1.5e-5,
        cache_read_input_token_cost: 3e-7,
        cache_creation_input_token_cost: 3.75e-6,
        cache_creation_input_token_cost_above_1hr: 6e-6,
      },
    },
    {
      name: 'gpt56-luna-dev',
      model: 'openai/gpt56-luna-dev',
      info: { input_cost_per_token: 1e-6, output_cost_per_token: 2e-6, max_tokens: 400000 },
      params: { input_cost_per_token: 4.0000000000000003e-7, output_cost_per_token: 1.8e-6 },
    },
    {
      name: 'Qwen3.6-35B-A3B',
      model: 'hosted_vllm/Qwen3.6-35B-A3B',
      info: { max_output_tokens: 8000 },
    },
  ];

  it("prices the model at LiteLLM's rates, per 1M tokens, with its context window", async () => {
    gatewayModels(rows);
    const options = builtOptions(
      { model: 'claude-sonnet-4-6' },
      { other: { prompt: 1, completion: 2 } },
    );
    await holdToTarsLiteLLMModel(options);
    expect(options.endpointTokenConfig).toEqual({
      other: { prompt: 1, completion: 2 },
      'claude-sonnet-4-6': {
        prompt: 3,
        completion: 15,
        read: 0.3,
        cacheRead: 0.3,
        write: 3.75,
        cacheWrite: 3.75,
        write1h: 6,
        context: 192000,
      },
    });
  });

  it('takes a custom price on the deployment over the price list', async () => {
    gatewayModels(rows);
    const options = builtOptions({ model: 'gpt56-luna-dev' });
    await holdToTarsLiteLLMModel(options);
    expect(options.endpointTokenConfig).toEqual({
      'gpt56-luna-dev': { prompt: 0.4, completion: 1.8 },
    });
  });

  it("lowers an output limit above the model's and leaves the rest as built", async () => {
    gatewayModels(rows);
    const options = builtOptions({
      model: 'claude-sonnet-4-6',
      maxTokens: 128000,
      temperature: 0.2,
      modelKwargs: { max_completion_tokens: 90000, max_output_tokens: 1000 },
    });
    await holdToTarsLiteLLMModel(options);
    expect(options.llmConfig).toEqual({
      model: 'claude-sonnet-4-6',
      maxTokens: 64000,
      temperature: 0.2,
      modelKwargs: { max_completion_tokens: 64000, max_output_tokens: 1000 },
    });
  });

  it('sets no output limit of its own and no entry without both prices', async () => {
    gatewayModels(rows);
    const unset = builtOptions({ model: 'Qwen3.6-35B-A3B' });
    await holdToTarsLiteLLMModel(unset);
    expect(unset).toEqual({ llmConfig: { model: 'Qwen3.6-35B-A3B' } });
    const noLimit = builtOptions({ model: 'gpt56-luna-dev', maxTokens: 300000 });
    await holdToTarsLiteLLMModel(noLimit);
    expect(noLimit.llmConfig).toEqual({ model: 'gpt56-luna-dev', maxTokens: 300000 });
  });

  it('leaves a model the gateway does not list, and everything while it cannot answer', async () => {
    gatewayModels(rows);
    const unlisted = builtOptions({ model: 'lora-adapter', maxTokens: 999999 });
    await holdToTarsLiteLLMModel(unlisted);
    expect(unlisted).toEqual({ llmConfig: { model: 'lora-adapter', maxTokens: 999999 } });
    invalidateTarsLiteLLMModels();
    jest.restoreAllMocks();
    mockSysConfig.mockImplementation(async (key: string) => SYS_CONFIG[key]);
    gatewayModels(new Error('gateway down'));
    const down = builtOptions({ model: 'claude-sonnet-4-6', maxTokens: 128000 });
    await holdToTarsLiteLLMModel(down);
    expect(down).toEqual({ llmConfig: { model: 'claude-sonnet-4-6', maxTokens: 128000 } });
  });

  it("gives the client LiteLLM's rates only when the map carries pricing", async () => {
    gatewayModels(rows);
    const map = {
      anthropic: {
        'claude-sonnet-4-6': { context: 1000000, prompt: 9, completion: 9, cacheRead: 9 },
      },
      vLLM: { 'Qwen3.6-35B-A3B': { context: 32000 } },
    };
    await expect(withTarsLiteLLMTokenomics(map, true)).resolves.toEqual({
      anthropic: {
        'claude-sonnet-4-6': {
          context: 192000,
          prompt: 3,
          completion: 15,
          cacheRead: 0.3,
          cacheWrite: 3.75,
          maxOutput: 64000,
        },
      },
      vLLM: { 'Qwen3.6-35B-A3B': { context: 32000, maxOutput: 8000 } },
    });
    await expect(withTarsLiteLLMTokenomics(map)).resolves.toEqual({
      anthropic: {
        'claude-sonnet-4-6': {
          context: 192000,
          prompt: 9,
          completion: 9,
          cacheRead: 9,
          maxOutput: 64000,
        },
      },
      vLLM: { 'Qwen3.6-35B-A3B': { context: 32000, maxOutput: 8000 } },
    });
  });
});

describe('withTarsLiteLLMModels', () => {
  const rows: GatewayRow[] = [
    'gpt-6-sol',
    { name: 'gpt-6-luna', model: 'azure/gpt-6-luna' },
    { name: 'deepseek-flash', model: 'deepseek/deepseek-flash' },
    { name: 'claude-sonnet-4-6', model: 'anthropic/claude-sonnet-4-6' },
    { name: 'gemini-3.6-flash', model: 'gemini/gemini-3.6-flash' },
    { name: 'gemini-x (enterprise)', model: 'vertex_ai/gemini-x' },
    { name: 'Qwen3.6-35B-A3B', model: 'hosted_vllm/Qwen3.6-35B-A3B' },
    { name: 'gpt-4o-transcribe', model: 'openai/gpt-4o-transcribe', mode: 'audio_transcription' },
    { name: 'text-embedding-3-small', model: 'openai/text-embedding-3-small', mode: 'embedding' },
  ];
  const direct = jest.fn(async () => ['from-provider']);

  beforeEach(() => direct.mockClear());

  it('lists each endpoint from LiteLLM while it manages the models', async () => {
    gatewayModels(rows);
    await expect(withTarsLiteLLMModels('openAI', direct)).resolves.toEqual([
      'gpt-6-sol',
      'gpt-6-luna',
      'deepseek-flash',
    ]);
    await expect(withTarsLiteLLMModels('anthropic', direct)).resolves.toEqual([
      'claude-sonnet-4-6',
    ]);
    await expect(withTarsLiteLLMModels('google', direct)).resolves.toEqual([
      'gemini-3.6-flash',
      'gemini-x (enterprise)',
    ]);
    expect(direct).not.toHaveBeenCalled();
  });

  it('asks the provider only on a deployment without pwc_tars', async () => {
    const fetchSpy = gatewayModels(rows);
    delete process.env.TARS_AUTH_URL;
    mockSysConfig.mockImplementation(async () => undefined);
    await expect(withTarsLiteLLMModels('openAI', direct)).resolves.toEqual(['from-provider']);
    expect(direct).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('lists nothing, and never asks the provider, while pwc_tars names no gateway', async () => {
    const fetchSpy = gatewayModels(rows);
    mockSysConfig.mockImplementation(async () => undefined);
    await expect(withTarsLiteLLMModels('anthropic', direct)).resolves.toEqual([]);
    expect(direct).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('lists nothing, and never asks the provider, while the configured gateway cannot answer', async () => {
    gatewayModels(new Error('ECONNREFUSED'));
    await expect(withTarsLiteLLMModels('openAI', direct)).resolves.toEqual([]);
    await expect(withTarsLiteLLMModels('google', direct)).resolves.toEqual([]);
    expect(direct).not.toHaveBeenCalled();
  });

  it("lists only OpenAI's own models on OpenAI for people to pick from", async () => {
    gatewayModels(rows);
    await expect(withTarsLiteLLMModels('openAI', direct, true)).resolves.toEqual([
      'gpt-6-sol',
      'gpt-6-luna',
    ]);
    await expect(withTarsLiteLLMModels('anthropic', direct, true)).resolves.toEqual([
      'claude-sonnet-4-6',
    ]);
  });
});

describe('custom endpoints on the gateway (tars://litellm/<provider>)', () => {
  it('reads the providers a baseURL claims', () => {
    expect(tarsLiteLLMEndpointProviders('tars://litellm/deepseek')).toEqual(['deepseek']);
    expect(tarsLiteLLMEndpointProviders(' tars://litellm/DeepSeek, xai ')).toEqual([
      'deepseek',
      'xai',
    ]);
    expect(tarsLiteLLMEndpointProviders('tars://litellm/')).toBeNull();
    expect(tarsLiteLLMEndpointProviders('tars://local')).toBeNull();
    expect(tarsLiteLLMEndpointProviders('https://api.deepseek.com/v1')).toBeNull();
    expect(tarsLiteLLMEndpointProviders(undefined)).toBeNull();
  });

  it('collects what every custom endpoint claims', () => {
    const claimed = claimedTarsLiteLLMProviders([
      { baseURL: 'tars://litellm/deepseek' },
      { baseURL: 'tars://local' },
      { baseURL: 'tars://litellm/xai,mistral' },
      {},
    ]);
    expect([...claimed].sort()).toEqual(['deepseek', 'mistral', 'xai']);
    expect(claimedTarsLiteLLMProviders(undefined).size).toBe(0);
  });

  it("lists the gateway's chat models of the claimed providers", async () => {
    gatewayModels([
      'gpt-6-sol',
      { name: 'deepseek-flash', model: 'deepseek/deepseek-flash' },
      { name: 'deepseek-v4-pro', model: 'deepseek/deepseek-v4-pro' },
      { name: 'deepseek-embed', model: 'deepseek/deepseek-embed', mode: 'embedding' },
    ]);
    await expect(getTarsLiteLLMProviderModels(['deepseek'])).resolves.toEqual([
      'deepseek-flash',
      'deepseek-v4-pro',
    ]);
  });

  it('lists nothing without pwc_tars or while the gateway cannot answer', async () => {
    gatewayModels(new Error('ECONNREFUSED'));
    await expect(getTarsLiteLLMProviderModels(['deepseek'])).resolves.toEqual([]);
    delete process.env.TARS_AUTH_URL;
    await expect(getTarsLiteLLMProviderModels(['deepseek'])).resolves.toEqual([]);
  });
});

describe('reasoning level read from a built config', () => {
  it.each([
    [{ reasoning: { effort: 'xhigh' } }, 'xhigh'],
    [{ reasoning_effort: 'none' }, 'off'],
    [{ modelKwargs: { reasoning_effort: 'low' } }, 'low'],
    [{}, undefined],
  ])('OpenAI %j → %s', (config, level) => {
    expect(openAIReasoningLevel(config)).toBe(level);
  });

  it.each([
    [{}, 'off'],
    [{ thinking: { type: 'disabled' } }, 'off'],
    [{ thinking: { type: 'adaptive' }, outputConfig: { effort: 'max' } }, 'max'],
    [{ thinking: { type: 'enabled', budget_tokens: 6000 } }, 'medium'],
  ])('Anthropic %j → %s', (config, level) => {
    expect(anthropicReasoningLevel(config)).toBe(level);
  });

  it.each([
    [{}, 'off'],
    [{ thinkingConfig: { includeThoughts: true, thinkingLevel: 'HIGH' } }, 'high'],
    [{ thinkingConfig: { thinkingBudget: 0 } }, 'off'],
    [{ thinkingConfig: { thinkingBudget: -1 } }, undefined],
  ])('Google %j → %s', (config, level) => {
    expect(googleReasoningLevel(config)).toBe(level);
  });
});

describe('routing a built config through the gateway', () => {
  it('keeps the OpenAI request decisions and swaps only the transport', () => {
    const direct = getOpenAIConfig(
      'provider-key',
      { modelOptions: { model: 'gpt-5.4', reasoning_effort: 'high' } } as never,
      EModelEndpoint.openAI,
    );
    const routed = routeOpenAIConfigThroughTarsLiteLLM(
      getOpenAIConfig(
        'provider-key',
        { modelOptions: { model: 'gpt-5.4', reasoning_effort: 'high' } } as never,
        EModelEndpoint.openAI,
      ),
      ROUTE,
      'tars-7',
    );

    const { apiKey: _directKey, ...directRequest } = direct.llmConfig as { apiKey?: string };
    const { apiKey, ...routedRequest } = routed.llmConfig as { apiKey?: string };
    expect(routedRequest).toEqual(directRequest);
    expect(apiKey).toBe('sk-shared');
    expect(routed.configOptions).toMatchObject({
      baseURL: 'http://litellm:4000/v1',
      defaultHeaders: {
        'x-litellm-tags': 'app=librechat',
        'x-litellm-customer-id': 'tars-7',
        'x-tars-reasoning-effort': 'high',
      },
    });
  });

  it.each([
    ['gpt-5.4-mini', false, { max_completion_tokens: 5000 }],
    ['gpt-6-luna', false, { max_completion_tokens: 5000 }],
    ['gpt-4.1-mini', false, { max_tokens: 5000 }],
    ['gpt-5.4-mini', true, { max_output_tokens: 5000 }],
  ])('sends the output limit of %s (Responses: %s)', (model, useResponsesApi, expected) => {
    const { llmConfig, configOptions } = routeOpenAIConfigThroughTarsLiteLLM(
      getOpenAIConfig(
        'provider-key',
        { modelOptions: { model, max_tokens: 5000, useResponsesApi } } as never,
        EModelEndpoint.openAI,
      ),
      ROUTE,
    );
    const client = initializeModel({
      provider: Providers.OPENAI,
      clientOptions: { ...llmConfig, configuration: configOptions } as never,
    }) as unknown as { invocationParams: (options: object) => Record<string, unknown> };
    const sent = client.invocationParams({});
    const limits = Object.fromEntries(
      ['max_tokens', 'max_completion_tokens', 'max_output_tokens']
        .filter((key) => sent[key] != null)
        .map((key) => [key, sent[key]]),
    );
    expect(limits).toEqual(expected);
  });

  it('points Anthropic at the gateway root and keeps the Claude headers', () => {
    const result = getAnthropicLLMConfig('provider-key', {
      modelOptions: { model: 'claude-sonnet-4-6', thinking: false },
    });
    routeAnthropicConfigThroughTarsLiteLLM(result, ROUTE, 'tars-7');

    const llmConfig = result.llmConfig as {
      apiKey?: string;
      anthropicApiUrl?: string;
      clientOptions?: { baseURL?: string; defaultHeaders?: Record<string, string> };
    };
    expect(llmConfig.apiKey).toBe('sk-shared');
    expect(llmConfig.anthropicApiUrl).toBe('http://litellm:4000');
    expect(llmConfig.clientOptions?.baseURL).toBe('http://litellm:4000');
    expect(llmConfig.clientOptions?.defaultHeaders).toMatchObject({
      'x-litellm-customer-id': 'tars-7',
      'x-tars-reasoning-effort': 'off',
    });
  });
});

describe('routeSpeechThroughTarsLiteLLM', () => {
  it('points OpenAI STT at the gateway and exempts its address from the SSRF guard', async () => {
    gatewayModels(['gpt-4o-mini-transcribe']);
    const routed = await routeSpeechThroughTarsLiteLLM(
      'openai',
      { apiKey: '${tars:KEY_OPEN_AI_API}', model: 'gpt-4o-mini-transcribe' },
      { allowedAddresses: ['10.0.0.5:8080'], operatorHost: false },
      'tars-7',
    );
    expect(routed).toEqual({
      schema: {
        apiKey: 'sk-shared',
        model: 'gpt-4o-mini-transcribe',
        url: 'http://litellm:4000/v1/audio/transcriptions',
        headers: { 'x-litellm-tags': 'app=librechat', 'x-litellm-customer-id': 'tars-7' },
      },
      transport: { allowedAddresses: ['10.0.0.5:8080', 'litellm:4000'], operatorHost: true },
    });
  });

  it('points Gemini STT at the gateway generateContent root', async () => {
    gatewayModels(['gemini-3.6-flash']);
    const routed = await routeSpeechThroughTarsLiteLLM(
      'gemini',
      { apiKey: 'g', model: 'gemini-3.6-flash' },
      undefined,
    );
    expect(routed?.schema.url).toBe('http://litellm:4000/v1beta');
    expect(routed?.schema.headers).toEqual({
      'x-litellm-tags': 'app=librechat',
      'x-tars-reasoning-effort': 'medium',
    });
    expect(routed?.transport).toEqual({ allowedAddresses: ['litellm:4000'], operatorHost: true });
  });

  it('leaves providers the gateway does not speak alone', async () => {
    const fetchSpy = gatewayModels(['whisper-1']);
    await expect(
      routeSpeechThroughTarsLiteLLM('azureOpenAI', { model: 'whisper-1' }, undefined),
    ).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses a model the configured gateway does not serve', async () => {
    gatewayModels(['whisper-1']);
    await expect(
      routeSpeechThroughTarsLiteLLM('openai', { model: 'gpt-4o-transcribe' }, undefined),
    ).rejects.toThrow('Model "gpt-4o-transcribe" is not available');
  });

  it('refuses every model while the configured gateway cannot answer', async () => {
    gatewayModels(new Error('ECONNREFUSED'));
    await expect(
      routeSpeechThroughTarsLiteLLM('gemini', { model: 'gemini-3.6-flash' }, undefined),
    ).rejects.toThrow('is not available');
  });

  it('refuses every model while pwc_tars names no gateway', async () => {
    mockSysConfig.mockImplementation(async () => undefined);
    await expect(
      routeSpeechThroughTarsLiteLLM('openai', { model: 'gpt-4o-transcribe' }, undefined),
    ).rejects.toThrow('is not available');
  });

  it('keeps the provider schema on a deployment without pwc_tars', async () => {
    delete process.env.TARS_AUTH_URL;
    mockSysConfig.mockImplementation(async () => undefined);
    await expect(
      routeSpeechThroughTarsLiteLLM('openai', { model: 'gpt-4o-transcribe' }, undefined),
    ).resolves.toBeNull();
  });
});

describe('provider groups written into the config (withTarsLiteLLMProviderEndpoints)', () => {
  const rows: GatewayRow[] = [
    'gpt-6-sol',
    { name: 'gpt-6-luna', model: 'azure/gpt-6-luna' },
    { name: 'deepseek-v4-pro', model: 'deepseek/deepseek-v4-pro' },
    { name: 'deepseek-flash', model: 'deepseek/deepseek-flash' },
    { name: 'grok-5', model: 'xai/grok-5' },
    { name: 'claude-sonnet-4-6', model: 'anthropic/claude-sonnet-4-6' },
    { name: 'gemini-3.6-flash', model: 'gemini/gemini-3.6-flash' },
    { name: 'Qwen3.6-35B-A3B', model: 'hosted_vllm/Qwen3.6-35B-A3B' },
    { name: 'deepseek-embed', model: 'deepseek/deepseek-embed', mode: 'embedding' },
  ];
  const vLLM = { name: 'vLLM', baseURL: 'tars://local', apiKey: 'x', models: { default: ['q'] } };

  it('adds one endpoint per provider the built-in endpoints do not stand for, ahead of the yaml ones', async () => {
    gatewayModels(rows);
    const config = await withTarsLiteLLMProviderEndpoints({ endpoints: { custom: [vLLM] } });
    expect(config.endpoints?.custom).toEqual([
      {
        name: 'DeepSeek',
        apiKey: '${tars:KEY_LITELLM_API_KEY}',
        baseURL: 'tars://litellm/deepseek',
        models: { default: ['deepseek-v4-pro', 'deepseek-flash'] },
        titleConvo: true,
        titleModel: 'current_model',
        modelDisplayLabel: 'DeepSeek',
        addParams: { streamUsage: true },
      },
      expect.objectContaining({ name: 'xAI', baseURL: 'tars://litellm/xai' }),
      vLLM,
    ]);
    expect(tarsLiteLLMEndpointsInjectionFailed()).toBe(false);
  });

  it('leaves a provider a yaml endpoint claims, and a name one takes, to that endpoint', async () => {
    gatewayModels(rows);
    const own = { ...vLLM, name: 'Mine', baseURL: 'tars://litellm/deepseek' };
    const named = { ...vLLM, name: 'xAI', baseURL: 'https://api.x.ai/v1' };
    const config = await withTarsLiteLLMProviderEndpoints({ endpoints: { custom: [own, named] } });
    expect(config.endpoints?.custom).toEqual([own, named]);
  });

  it('changes nothing without pwc_tars, and flags a retry while the gateway cannot answer', async () => {
    const config = { endpoints: { custom: [vLLM] } };
    gatewayModels(new Error('ECONNREFUSED'));
    await expect(withTarsLiteLLMProviderEndpoints(config)).resolves.toBe(config);
    expect(tarsLiteLLMEndpointsInjectionFailed()).toBe(true);
    delete process.env.TARS_AUTH_URL;
    await expect(withTarsLiteLLMProviderEndpoints(config)).resolves.toBe(config);
    expect(tarsLiteLLMEndpointsInjectionFailed()).toBe(false);
  });

  it('asks for a config reload once, when a later model list brings a new provider', async () => {
    gatewayModels(rows);
    const onChange = jest.fn();
    await withTarsLiteLLMProviderEndpoints({}, { onChange });

    invalidateTarsLiteLLMModels();
    jest.restoreAllMocks();
    gatewayModels([...rows, 'gpt-6-astra']);
    await resolveTarsLiteLLMRoute('gpt-6-astra');
    expect(onChange).not.toHaveBeenCalled();

    invalidateTarsLiteLLMModels();
    jest.restoreAllMocks();
    gatewayModels([...rows, { name: 'mistral-large', model: 'mistral/mistral-large' }]);
    await resolveTarsLiteLLMRoute('mistral-large');
    invalidateTarsLiteLLMModels();
    await resolveTarsLiteLLMRoute('mistral-large');
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
