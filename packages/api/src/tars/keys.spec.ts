jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import type { TPlugin } from 'librechat-data-provider';
import type { Request, Response as ExpressResponse } from 'express';
import { withTarsToolKeys, loadTarsToolAuthValues, rejectTarsManagedToolKey } from './keys';
import { invalidateTarsSysConfigCache } from './sysconfig';
import { invalidateTarsLiteLLMModels, tarsLiteLLMToolTransport } from './litellm';

const imageTool: TPlugin = {
  name: 'OpenAI Image Tools',
  pluginKey: 'image_gen_oai',
  toolkit: true,
  description: 'Image Generation and Editing',
  authConfig: [{ authField: 'IMAGE_GEN_OAI_API_KEY', label: 'Key', description: 'Key' }],
};

const geminiTool: TPlugin = {
  name: 'Gemini Image Tools',
  pluginKey: 'gemini_image_gen',
  description: 'Generate images using Gemini',
  authConfig: [
    {
      authField: 'GEMINI_API_KEY||GOOGLE_KEY||GOOGLE_SERVICE_KEY_FILE',
      label: 'Key',
      description: 'Key',
      optional: true,
    },
  ],
};

const otherTool: TPlugin = {
  name: 'Wolfram',
  pluginKey: 'wolfram',
  authConfig: [{ authField: 'WOLFRAM_APP_ID', label: 'App ID', description: 'App ID' }],
};

const GATEWAY_ROWS = [
  { key: 'KEY_LITELLM_BASE_URL', value: 'http://litellm:4000' },
  { key: 'KEY_LITELLM_API_KEY', value: 'sk-shared' },
];

/** pwc_tars sys_config plus LiteLLM's `GET /model/info`, which lists `models` as image models. */
const respondWith = (
  rows: Array<{ key: string; value: string | null; status?: string }>,
  models: string[] = [],
) =>
  jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const body = String(input).endsWith('/model/info')
      ? {
          data: models.map((name) => ({
            model_name: name,
            litellm_params: { model: `gemini/${name}` },
            model_info: { mode: 'image_generation' },
          })),
        }
      : rows.map((row) => ({ status: 'active', ...row }));
    return { status: 200, ok: true, json: async () => body } as Response;
  });

beforeEach(() => {
  process.env.TARS_AUTH_URL = 'http://tars.test';
  invalidateTarsSysConfigCache();
  invalidateTarsLiteLLMModels();
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.TARS_AUTH_URL;
  delete process.env.IMAGE_GEN_OAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
});

describe('withTarsToolKeys', () => {
  it('drops the credential forms and marks the image tools authenticated with a gateway', async () => {
    respondWith(GATEWAY_ROWS);

    const [image, gemini, other] = await withTarsToolKeys([imageTool, geminiTool, otherTool]);

    for (const tool of [image, gemini]) {
      expect(tool.authConfig).toBeUndefined();
      expect(tool.authenticated).toBe(true);
      expect(tool.missingKeyProvider).toBeUndefined();
    }
    expect(other).toBe(otherTool);
  });

  it.each([
    ['unset', []],
    ['missing its key', [{ key: 'KEY_LITELLM_BASE_URL', value: 'http://litellm:4000' }]],
    ['DEFAULT', GATEWAY_ROWS.map((row) => ({ ...row, value: 'DEFAULT' }))],
    ['inactive', GATEWAY_ROWS.map((row) => ({ ...row, status: 'inactive' }))],
    [
      'holding only provider keys',
      [
        { key: 'KEY_OPEN_AI_API', value: 'sk-live' },
        { key: 'KEY_GEMINI_API', value: 'AIza-live' },
      ],
    ],
  ])('names LiteLLM when the gateway is %s, whatever env holds', async (_label, rows) => {
    process.env.IMAGE_GEN_OAI_API_KEY = 'sk-env';
    process.env.GEMINI_API_KEY = 'AIza-env';
    respondWith(rows);

    const tools = await withTarsToolKeys([{ ...imageTool, authenticated: true }, geminiTool]);

    for (const tool of tools) {
      expect(tool.authConfig).toBeUndefined();
      expect(tool.authenticated).toBeUndefined();
      expect(tool.missingKeyProvider).toBe('TARS-LLM');
    }
  });

  it('leaves the listing untouched while pwc_tars is unconfigured', async () => {
    delete process.env.TARS_AUTH_URL;
    const fetchSpy = jest.spyOn(global, 'fetch');
    const tools = [imageTool, otherTool];

    await expect(withTarsToolKeys(tools)).resolves.toBe(tools);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('loadTarsToolAuthValues', () => {
  it('hands the tool the shared key and the gateway when it serves the model', async () => {
    process.env.GEMINI_API_KEY = 'AIza-env';
    respondWith(GATEWAY_ROWS, ['gemini-2.5-flash-image']);

    const values = await loadTarsToolAuthValues('gemini_image_gen', {
      model: 'gemini-2.5-flash-image',
      tarsId: 'tars-7',
    });

    expect(values?.GEMINI_API_KEY).toBe('sk-shared');
    expect(tarsLiteLLMToolTransport(values)).toEqual({
      baseURL: 'http://litellm:4000',
      headers: { 'x-litellm-tags': 'app=librechat', 'x-litellm-customer-id': 'tars-7' },
    });
  });

  it('hands the OpenAI image tool the shared key under its own auth field', async () => {
    respondWith(GATEWAY_ROWS, ['gpt-image-2']);

    const values = await loadTarsToolAuthValues('image_gen_oai', { model: 'gpt-image-2' });

    expect(values?.IMAGE_GEN_OAI_API_KEY).toBe('sk-shared');
    expect(tarsLiteLLMToolTransport(values)?.baseURL).toBe('http://litellm:4000');
  });

  it('throws when the gateway does not serve the model, never falling back to a provider key', async () => {
    process.env.GEMINI_API_KEY = 'AIza-env';
    respondWith(
      [...GATEWAY_ROWS, { key: 'KEY_GEMINI_API', value: 'AIza-live' }],
      ['gemini-3.6-flash'],
    );

    await expect(
      loadTarsToolAuthValues('gemini_image_gen', { model: 'gemini-2.5-flash-image' }),
    ).rejects.toThrow('Image model "gemini-2.5-flash-image" is not a TARS-LLM model');
  });

  it('throws while no gateway is configured, whatever env holds', async () => {
    process.env.IMAGE_GEN_OAI_API_KEY = 'sk-env';
    respondWith([{ key: 'KEY_OPEN_AI_API', value: 'sk-live' }]);

    await expect(loadTarsToolAuthValues('image_gen_oai', { model: 'gpt-image-2' })).rejects.toThrow(
      'is not a TARS-LLM model',
    );
  });

  it('returns undefined for other tools and while pwc_tars is unconfigured', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    await expect(loadTarsToolAuthValues('wolfram')).resolves.toBeUndefined();
    delete process.env.TARS_AUTH_URL;
    await expect(loadTarsToolAuthValues('image_gen_oai')).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('rejectTarsManagedToolKey', () => {
  const run = (body: unknown) => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    rejectTarsManagedToolKey({ body } as Request, res as unknown as ExpressResponse, next);
    return { res, next };
  };
  const auth = { IMAGE_GEN_OAI_API_KEY: 'sk-mine' };

  it.each(['image_gen_oai', 'gemini_image_gen'])('refuses a personal key for %s', (pluginKey) => {
    const { res, next } = run({ pluginKey, action: 'install', auth });

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it.each(['IMAGE_GEN_OAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_KEY', 'GOOGLE_SERVICE_KEY_FILE'])(
    'refuses %s saved under another tool or none',
    (field) => {
      const body = { action: 'install', auth: { WOLFRAM_APP_ID: 'x', [field]: 'sk-mine' } };

      expect(run({ ...body, pluginKey: 'wolfram' }).res.status).toHaveBeenCalledWith(403);
      expect(run(body).res.status).toHaveBeenCalledWith(403);
    },
  );

  it.each([[['mcp_maps']], [{ toString: 'mcp_maps' }], [7]])(
    'refuses a key saved under the malformed tool name %j',
    (pluginKey) => {
      const { res, next } = run({ pluginKey, action: 'install', auth });

      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      "an MCP server's own variable of the same name",
      { pluginKey: 'mcp_maps', action: 'install', auth: { GOOGLE_KEY: 'x' } },
    ],
    ['another tool', { pluginKey: 'wolfram', action: 'install', auth: { WOLFRAM_APP_ID: 'x' } }],
    ['an uninstall', { pluginKey: 'image_gen_oai', action: 'uninstall', auth }],
    ['an install with no key', { pluginKey: 'image_gen_oai', action: 'install', auth: {} }],
    ['an install with a null auth', { pluginKey: 'image_gen_oai', action: 'install', auth: null }],
    ['a missing body', undefined],
  ])('lets %s through', (_, body) => {
    const { res, next } = run(body);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('lets a personal key through while pwc_tars is unconfigured', () => {
    delete process.env.TARS_AUTH_URL;

    expect(run({ pluginKey: 'image_gen_oai', action: 'install', auth }).next).toHaveBeenCalled();
  });
});
