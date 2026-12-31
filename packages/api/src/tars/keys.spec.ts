jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import type { TPlugin } from 'librechat-data-provider';
import type { Request, Response as ExpressResponse } from 'express';
import { withTarsToolKeys, loadTarsToolAuthValues, rejectTarsManagedToolKey } from './keys';
import { invalidateTarsSysConfigCache } from './sysconfig';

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

const respondWith = (rows: Array<{ key: string; value: string | null; status?: string }>) =>
  jest.spyOn(global, 'fetch').mockResolvedValue({
    status: 200,
    ok: true,
    json: async () => rows.map((row) => ({ status: 'active', ...row })),
  } as Response);

beforeEach(() => {
  process.env.TARS_AUTH_URL = 'http://tars.test';
  invalidateTarsSysConfigCache();
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.TARS_AUTH_URL;
  delete process.env.IMAGE_GEN_OAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
});

describe('withTarsToolKeys', () => {
  it('drops the credential form and marks the tool authenticated when the key is set', async () => {
    respondWith([{ key: 'KEY_OPEN_AI_API', value: 'sk-live' }]);

    const [image, other] = await withTarsToolKeys([imageTool, otherTool]);

    expect(image.authConfig).toBeUndefined();
    expect(image.authenticated).toBe(true);
    expect(image.missingKeyProvider).toBeUndefined();
    expect(other).toBe(otherTool);
  });

  it.each([
    ['unset', []],
    ['DEFAULT', [{ key: 'KEY_OPEN_AI_API', value: 'DEFAULT' }]],
    ['inactive', [{ key: 'KEY_OPEN_AI_API', value: 'sk-live', status: 'inactive' }]],
  ])('names the provider when the key is %s, whatever env holds', async (_label, rows) => {
    process.env.IMAGE_GEN_OAI_API_KEY = 'sk-env';
    respondWith(rows);

    const [image] = await withTarsToolKeys([{ ...imageTool, authenticated: true }]);

    expect(image.authConfig).toBeUndefined();
    expect(image.authenticated).toBeUndefined();
    expect(image.missingKeyProvider).toBe('OpenAI');
  });

  it('reads the Gemini key from KEY_GEMINI_API', async () => {
    respondWith([{ key: 'KEY_GEMINI_API', value: 'AIza-live' }]);

    const [gemini] = await withTarsToolKeys([geminiTool]);

    expect(gemini.authConfig).toBeUndefined();
    expect(gemini.authenticated).toBe(true);
    expect(gemini.missingKeyProvider).toBeUndefined();
  });

  it.each([
    ['unset', []],
    ['empty', [{ key: 'KEY_GEMINI_API', value: '' }]],
    ['DEFAULT', [{ key: 'KEY_GEMINI_API', value: 'default' }]],
  ])('names Gemini when KEY_GEMINI_API is %s, whatever env holds', async (_label, rows) => {
    process.env.GEMINI_API_KEY = 'AIza-env';
    respondWith(rows);

    const [gemini] = await withTarsToolKeys([geminiTool]);

    expect(gemini.authConfig).toBeUndefined();
    expect(gemini.authenticated).toBeUndefined();
    expect(gemini.missingKeyProvider).toBe('Gemini');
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
  it('hands the 模型金鑰管理 key to the tool under its manifest auth field', async () => {
    process.env.IMAGE_GEN_OAI_API_KEY = 'sk-env';
    respondWith([{ key: 'KEY_OPEN_AI_API', value: ' sk-live ' }]);

    await expect(loadTarsToolAuthValues('image_gen_oai')).resolves.toEqual({
      IMAGE_GEN_OAI_API_KEY: 'sk-live',
    });
  });

  it('hands KEY_GEMINI_API to the Gemini tool as GEMINI_API_KEY', async () => {
    process.env.GEMINI_API_KEY = 'AIza-env';
    respondWith([{ key: 'KEY_GEMINI_API', value: 'AIza-live' }]);

    await expect(loadTarsToolAuthValues('gemini_image_gen')).resolves.toEqual({
      GEMINI_API_KEY: 'AIza-live',
    });
  });

  it('throws for Gemini when KEY_GEMINI_API is DEFAULT', async () => {
    respondWith([{ key: 'KEY_GEMINI_API', value: 'DEFAULT' }]);

    await expect(loadTarsToolAuthValues('gemini_image_gen')).rejects.toThrow('KEY_GEMINI_API');
  });

  it('throws when the key is unset rather than falling back to env', async () => {
    process.env.IMAGE_GEN_OAI_API_KEY = 'sk-env';
    respondWith([]);

    await expect(loadTarsToolAuthValues('image_gen_oai')).rejects.toThrow('KEY_OPEN_AI_API');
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
