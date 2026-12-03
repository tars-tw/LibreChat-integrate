const mockSysConfig = jest.fn();

jest.mock('./sysconfig', () => ({
  getTarsSysConfigValue: (key: string) => mockSysConfig(key),
}));

import { EModelEndpoint } from 'librechat-data-provider';
import { getLLMConfig as getAnthropicLLMConfig } from '~/endpoints/anthropic/llm';
import { getOpenAIConfig } from '~/endpoints/openai/config';
import {
  googleReasoningLevel,
  openAIReasoningLevel,
  isTarsLiteLLMConfigured,
  anthropicReasoningLevel,
  withTarsLiteLLMModels,
  withTarsGatewayEndpoints,
  requireTarsLiteLLMRoute,
  resolveTarsLiteLLMRoute,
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

type GatewayRow = string | { name: string; model: string; mode?: string };

/** LiteLLM's `GET /model/info`; a bare name is an OpenAI chat model. */
function gatewayModels(rows: GatewayRow[] | Error) {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    if (rows instanceof Error) {
      throw rows;
    }
    expect(String(input)).toBe('http://litellm:4000/model/info');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer sk-shared');
    const data = rows.map((row) => {
      const { name, model, mode } =
        typeof row === 'string' ? { name: row, model: `openai/${row}`, mode: undefined } : row;
      return { model_name: name, litellm_params: { model }, model_info: { mode } };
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
      'Model "gpt-4o" is not available: models are served through LiteLLM',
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

describe('withTarsGatewayEndpoints', () => {
  const defaults = {
    openAI: { userProvide: true, userProvideURL: true },
    anthropic: false as const,
    google: undefined,
    azureOpenAI: { userProvide: true },
    agents: { userProvide: false },
  };

  it('turns on the gateway endpoints asking for nothing, whatever .env set, and leaves the rest', () => {
    expect(withTarsGatewayEndpoints(defaults)).toEqual({
      openAI: { userProvide: false },
      anthropic: { userProvide: false },
      google: { userProvide: false },
      azureOpenAI: { userProvide: true },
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
      ['10.0.0.5:8080'],
      'tars-7',
    );
    expect(routed).toEqual({
      schema: {
        apiKey: 'sk-shared',
        model: 'gpt-4o-mini-transcribe',
        url: 'http://litellm:4000/v1/audio/transcriptions',
        headers: { 'x-litellm-tags': 'app=librechat', 'x-litellm-customer-id': 'tars-7' },
      },
      allowedAddresses: ['10.0.0.5:8080', 'litellm:4000'],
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
    expect(routed?.allowedAddresses).toEqual(['litellm:4000']);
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
