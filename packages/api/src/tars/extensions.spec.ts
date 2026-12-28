import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { PrincipalType, mergeFileConfig } from 'librechat-data-provider';
import {
  logger,
  AppService,
  createModels,
  createMethods,
  BASE_CONFIG_PRINCIPAL_ID,
  ConfigRevisionConflictError,
} from '@librechat/data-schemas';
import type { TFileExtensionList } from 'librechat-data-provider';
import type { Response } from 'express';
import type { TarsFileExtensionDeps } from './extensions';
import type { ServerRequest } from '~/types/http';
import { createTarsFileExtensionHandlers } from './extensions';
import { createAppConfigService } from '~/app/service';

const YAML: Parameters<typeof AppService>[0] = {
  config: {
    fileConfig: {
      extensions: { s2p: { parse: true, description: 'Touchstone' }, dwg: { parse: false } },
      extensionPreviewTokens: 1500,
    },
  },
};

const CACHE_NAMESPACE = 'app_config';

let mongoServer: MongoMemoryServer;
let methods: ReturnType<typeof createMethods>;

function setup(overrides: Partial<TarsFileExtensionDeps> = {}) {
  /* Keys carry the namespace in the store, as Keyv keeps them, which is how they are cleared. */
  const store = new Map<string, unknown>();
  const stored = (key: string) => `${CACHE_NAMESPACE}:${key}`;
  const cache = {
    get: async (key: string) => store.get(stored(key)),
    set: async (key: string, value: unknown) => store.set(stored(key), value),
    delete: async (key: string) => store.delete(stored(key)),
    opts: { store: { keys: () => store.keys() } },
  };
  const service = createAppConfigService({
    loadBaseConfig: () => AppService(YAML),
    setCachedTools: async () => undefined,
    getCache: () => cache,
    cacheKeys: { APP_CONFIG: CACHE_NAMESPACE },
    getApplicableConfigs: methods.getApplicableConfigs,
    getUserPrincipals: methods.getUserPrincipals,
  });
  const recordAudit = jest.fn().mockResolvedValue(undefined);
  const invalidateConfigCaches = jest.fn((tenantId?: string) =>
    service.clearOverrideCache(tenantId),
  );
  const handlers = createTarsFileExtensionHandlers({
    ...methods,
    recordAudit,
    invalidateConfigCaches,
    getAppConfig: service.getAppConfig,
    ...overrides,
  });
  const call = async (
    handler: keyof typeof handlers,
    input: { body?: unknown; extension?: string } = {},
  ) => {
    const reply = { status: 200, body: undefined as unknown };
    const res = {
      status(code: number) {
        reply.status = code;
        return res;
      },
      json(body: unknown) {
        reply.body = body;
        return res;
      },
    };
    const req = {
      body: input.body,
      params: { extension: input.extension },
      user: { id: 'admin', tarsId: 'tars-admin' },
    };
    await handlers[handler](req as unknown as ServerRequest, res as unknown as Response);
    return reply;
  };
  const effectiveRules = async () =>
    mergeFileConfig((await service.getAppConfig()).fileConfig).extensions;
  return { call, effectiveRules, recordAudit, invalidateConfigCaches };
}

const listed = (body: unknown) =>
  (body as TFileExtensionList).extensions.map(({ extension, parse, source }) => [
    extension,
    parse,
    source,
  ]);

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri(), { autoIndex: false });
  createModels(mongoose);
  methods = createMethods(mongoose);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer?.stop();
});

beforeEach(async () => {
  await mongoose.models.Config.deleteMany({});
  jest.spyOn(logger, 'error').mockReturnValue(logger);
});

describe('TARS file extension rules', () => {
  it('lists what librechat.yaml defines', async () => {
    const { status, body } = await setup().call('list');
    expect(status).toBe(200);
    expect(listed(body)).toEqual([
      ['dwg', false, 'config'],
      ['s2p', true, 'config'],
    ]);
    expect((body as TFileExtensionList).previewTokens).toBe(1500);
  });

  it('adds several at once, in effect for the next request', async () => {
    const { call, effectiveRules, recordAudit, invalidateConfigCaches } = setup();
    await effectiveRules();

    const { status, body } = await call('save', {
      body: {
        rules: [
          { extension: '.S4P', parse: true, description: ' 4-port ' },
          { extension: 's3p', parse: true },
        ],
      },
    });

    expect(status).toBe(200);
    expect(listed(body)).toEqual([
      ['dwg', false, 'config'],
      ['s2p', true, 'config'],
      ['s3p', true, 'admin'],
      ['s4p', true, 'admin'],
    ]);
    expect(invalidateConfigCaches).toHaveBeenCalledTimes(1);
    expect(await effectiveRules()).toMatchObject({ s4p: { parse: true, description: '4-port' } });
    expect(recordAudit).toHaveBeenCalledWith(
      'tars-admin',
      expect.objectContaining({ action_type: 'CREATE', target_name: 's4p, s3p' }),
    );
  });

  it('changes a librechat.yaml rule, blank description included', async () => {
    const { call, effectiveRules, recordAudit } = setup();
    const { body } = await call('save', { body: { rules: [{ extension: 's2p', parse: false }] } });
    expect(listed(body)).toContainEqual(['s2p', false, 'admin']);
    expect((await effectiveRules())?.s2p).toEqual({
      parse: false,
      description: '',
      instructions: '',
    });
    expect(recordAudit.mock.calls[0][1].action_type).toBe('UPDATE');
  });

  it('saves the instructions for the model, and says so in the audit log', async () => {
    const { call, effectiveRules, recordAudit } = setup();
    const rule = { extension: 's2p', parse: true, description: 'Touchstone' };
    const { body } = await call('save', {
      body: { rules: [{ ...rule, instructions: ' Use scikit-rf\n' }] },
    });
    expect(listed(body)).toContainEqual(['s2p', true, 'admin']);
    expect((await effectiveRules())?.s2p.instructions).toBe('Use scikit-rf');
    expect(recordAudit.mock.calls[0][1].description).toContain('有用法提示');

    const cleared = await call('save', { body: { rules: [rule] } });
    expect(listed(cleared.body)).toContainEqual(['s2p', true, 'config']);
    expect((await effectiveRules())?.s2p.instructions).toBe('');
  });

  it('refuses instructions past the limit', async () => {
    const { status } = await setup().call('save', {
      body: { rules: [{ extension: 's2p', parse: true, instructions: 'x'.repeat(2001) }] },
    });
    expect(status).toBe(400);
  });

  it('deletes a librechat.yaml rule, and brings it back when saved again', async () => {
    const { call, effectiveRules } = setup();
    const removed = await call('remove', { extension: 's2p' });
    expect(listed(removed.body)).toEqual([['dwg', false, 'config']]);
    expect(await effectiveRules()).not.toHaveProperty('s2p');

    await call('save', { body: { rules: [{ extension: 's2p', parse: true }] } });
    expect(await effectiveRules()).toHaveProperty('s2p.parse', true);
  });

  it('leaves nothing behind when a page-only rule is deleted', async () => {
    const { call } = setup();
    await call('save', { body: { rules: [{ extension: 's4p', parse: true }] } });
    const { body } = await call('remove', { extension: 's4p' });
    expect(listed(body)).toHaveLength(2);
    const stored = await methods.findConfigByPrincipal(
      PrincipalType.ROLE,
      BASE_CONFIG_PRINCIPAL_ID,
      { includeInactive: true },
    );
    expect(stored?.tombstones ?? []).toEqual([]);
    expect(stored?.overrides).not.toHaveProperty('fileConfig.extensions.s4p');
  });

  it('switches a disabled Base override back on', async () => {
    const { call, effectiveRules } = setup();
    await call('save', { body: { rules: [{ extension: 's4p', parse: true }] } });
    await methods.toggleConfigActive(PrincipalType.ROLE, BASE_CONFIG_PRINCIPAL_ID, false);
    await call('save', { body: { rules: [{ extension: 's1p', parse: true }] } });
    expect(await effectiveRules()).toMatchObject({ s4p: { parse: true }, s1p: { parse: true } });
  });

  it.each([
    ['exe', 'blocked'],
    ['xlsx', 'builtin'],
    ['s 2p', 'invalid'],
  ])('refuses %s and saves none of the batch', async (extension, problem) => {
    const { call, effectiveRules, recordAudit } = setup();
    const { status, body } = await call('save', {
      body: {
        rules: [
          { extension: 's4p', parse: true },
          { extension, parse: true },
        ],
      },
    });
    expect(status).toBe(400);
    expect(body).toMatchObject({ extension, problem });
    expect(await effectiveRules()).not.toHaveProperty('s4p');
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it('answers a malformed body and an unknown extension', async () => {
    const { call } = setup();
    expect((await call('save', { body: { rules: [] } })).status).toBe(400);
    expect((await call('save', { body: null })).status).toBe(400);
    expect((await call('remove', { extension: 's9p' })).status).toBe(404);
  });

  it('keeps a saved change when the cache or the audit log cannot be reached', async () => {
    const { call, recordAudit, invalidateConfigCaches } = setup();
    invalidateConfigCaches.mockRejectedValueOnce(new Error('Redis is down'));
    recordAudit.mockRejectedValueOnce(new Error('pwc_tars is down'));
    const { status, body } = await call('save', {
      body: { rules: [{ extension: 's4p', parse: true }] },
    });
    expect(status).toBe(200);
    expect(listed(body)).toContainEqual(['s4p', true, 'admin']);
    expect(recordAudit).toHaveBeenCalledTimes(1);
  });

  it('answers 409 when another admin saved at the same moment, and records nothing', async () => {
    const { call, recordAudit } = setup({
      patchConfigFields: jest.fn().mockRejectedValue(new ConfigRevisionConflictError()),
    });
    const { status } = await call('save', { body: { rules: [{ extension: 's4p', parse: true }] } });
    expect(status).toBe(409);
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it.each([
    ['list', {}],
    ['save', { body: { rules: [{ extension: 's4p', parse: true }] } }],
    ['remove', { extension: 's2p' }],
  ] as const)('answers 500 to %s when the config cannot be read', async (handler, input) => {
    const patchConfigFields = jest.fn();
    const getAppConfig = jest.fn().mockRejectedValue(new Error('Mongo is down'));
    const { call, recordAudit } = setup({ getAppConfig, patchConfigFields });
    expect((await call(handler, input)).status).toBe(500);
    expect(patchConfigFields).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it('leaves out a stored rule that is malformed, and lets a save replace it', async () => {
    const { call, effectiveRules } = setup();
    await call('save', { body: { rules: [{ extension: 's4p', parse: true }] } });
    await mongoose.models.Config.updateOne(
      {},
      { $set: { 'overrides.fileConfig.extensions.s4p': { parse: 'yes', instructions: 1 } } },
    );
    expect(await effectiveRules()).not.toHaveProperty('s4p');
    expect(listed((await call('list')).body)).toHaveLength(2);

    const { body } = await call('save', { body: { rules: [{ extension: 's4p', parse: true }] } });
    expect(listed(body)).toContainEqual(['s4p', true, 'admin']);
  });
});
