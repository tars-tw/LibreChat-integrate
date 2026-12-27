const express = require('express');
const request = require('supertest');

/** Every export is a no-op: the gates under test decide before any handler reaches pwc_tars. */
jest.mock('@librechat/api', () => {
  /** Constants read at module load stay numbers; a stub function would make multer's limits NaN.
   *  Factories called at module load must hand back what their caller mounts or keeps. */
  const stubs = {
    TARS_TICKET_MAX_FILES: 5,
    TARS_TICKET_MAX_FILE_MB: 20,
    createWorkflowTicketHandler: () => (req, res) => res.json({ ticket: 'stub' }),
    createTarsAuditDocumentHandler: () => (req, res) => res.sendStatus(404),
    createWorkflowAccountsHandler: () => (req, res) => res.json({ accounts: [] }),
    createWorkflowTransfer: () => ({ start: () => {}, requestSweep: () => {}, stop: () => {} }),
    /** Per-knowledge-base guards: mounted at load, so they must pass the request on. */
    requireTarsKnowledgeBase: jest.fn((req, res, next) => next()),
    requireTarsScheduleAccess: jest.fn((req, res, next) => next()),
    generateCheckAccess: () => (req, res, next) => next(),
    createTarsMemoryHandlers: () =>
      new Proxy({}, { get: () => (req, res) => res.json({ memories: [] }) }),
    createTarsFileExtensionHandlers: () => ({
      list: (req, res) => res.json({ extensions: [] }),
      save: (req, res) => res.json({ extensions: [] }),
      remove: (req, res) => res.json({ extensions: [] }),
    }),
    TARS_NOTIFICATION_ROUTES: [],
    createWorkflowSharesReadHandler: () => (req, res) => res.json({}),
    createWorkflowSharesSaveHandler: () => (req, res) => res.json({}),
    createTarsUpload: () => ({
      single: () => (req, res, next) => next(),
      array: () => (req, res, next) => next(),
      fields: () => (req, res, next) => next(),
    }),
    createTarsSourcePermit: () => jest.fn(),
    createTarsReplayHandlers: () => ({
      create: (req, res) => res.sendStatus(404),
      describe: (req, res) => res.sendStatus(404),
    }),
    createTarsSourceFileHandler: () => (req, res) => res.sendStatus(204),
    createTarsSourceAccessHandler: () => (req, res) => res.json({ allowed: [] }),
    createGatewayAuthorizeHandler: () => (req, res) => res.json({ redirect: 'stub' }),
    createGatewayTokenHandler: () => (req, res) => res.sendStatus(401),
    createGatewayUserInfoHandler: () => (req, res) => res.sendStatus(401),
  };
  return new Proxy(stubs, {
    get: (target, key) => {
      if (key === '__esModule') {
        return false;
      }
      target[key] ??= jest.fn();
      return target[key];
    },
  });
});

jest.mock('@librechat/data-schemas', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('~/models', () => ({
  getUserById: jest.fn(),
  getConvo: jest.fn(),
  saveConvo: jest.fn(),
}));

jest.mock('~/server/services/Config', () => ({ invalidateConfigCaches: jest.fn() }));

jest.mock('~/server/controllers/ModelController', () => ({ getModelsConfig: jest.fn() }));
jest.mock('~/server/services/Endpoints/agents/skillDeps', () => ({}));

/** These reach `getLogStores`, whose `new Keyv` at module load rejects the stubbed `logFile`. */
jest.mock('~/server/services/MCP', () => ({ resolveAllMcpConfigs: jest.fn() }));
jest.mock('~/server/services/Tools/mcp', () => ({ loadMCPServerCatalogs: jest.fn() }));
jest.mock('~/server/services/Files/strategies', () => ({ getStrategyFunctions: jest.fn() }));
jest.mock('~/server/services/tarsOidcTeardown', () => jest.fn());
jest.mock('~/server/services/PermissionService', () => ({ checkPermission: jest.fn() }));
/** Built at load from `generateCapabilityCheck`, which the stubbed `@librechat/api` leaves undefined. */
jest.mock('~/server/middleware/roles/capabilities', () => ({ hasCapability: jest.fn() }));
/** Built from `tarsSharing.directory` at load, which the stubbed `createTarsSharing` leaves undefined. */
jest.mock('~/server/services/tarsMcpGrantEnable', () => ({
  saveThenEnable: jest.fn((actor, save) => save()),
}));

jest.mock('~/server/middleware', () => ({
  /** A factory the agent-prompt routes call at load; the gate tests need only `requireJwtAuth`. */
  canAccessAgentResource: () => (req, res, next) => next(),
  configMiddleware: jest.fn((req, res, next) => next()),
  requireJwtAuth: jest.fn((req, res, next) => {
    const header = req.headers['x-test-user'];
    if (!header) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    req.user = JSON.parse(header);
    return next();
  }),
  requireTarsAdmin: jest.fn((req, res, next) =>
    req.user?.admin ? next() : res.status(403).json({ error: 'pwc_tars admin access required' }),
  ),
  requireTarsMenuAccess: jest.fn(
    (...keys) =>
      (req, res, next) =>
        req.user?.admin || keys.some((key) => req.user?.menuKeys?.includes(key))
          ? next()
          : res.status(403).json({ error: 'pwc_tars menu access required' }),
  ),
}));

const api = require('@librechat/api');
const { requireJwtAuth, requireTarsAdmin } = require('~/server/middleware');
const tarsRouter = require('../tars');

/**
 * Reachable without a JWT on purpose: the MCP gateway checks its own key, LiteLLM's sign-in
 * calls carry a client secret or an access token, the rest serve the login page.
 */
const PUBLIC_ROUTES = new Set([
  'POST /mcp',
  'GET /mcp',
  'DELETE /mcp',
  'POST /mcp/:serverId',
  'GET /mcp/:serverId',
  'DELETE /mcp/:serverId',
  'POST /litellm/token',
  'GET /litellm/userinfo',
  'GET /settings/logo',
  'GET /settings/license-status',
  'POST /settings/license',
]);

const collectRoutes = (stack) =>
  stack.flatMap((layer) => {
    if (layer.route) {
      const paths = [].concat(layer.route.path);
      const methods = Object.keys(layer.route.methods).filter((method) => method !== '_all');
      return paths.flatMap((path) => methods.map((method) => ({ method, path })));
    }
    return layer.handle?.stack ? collectRoutes(layer.handle.stack) : [];
  });

const toUrl = (path) => `/api/tars${path.replace(/[:*][A-Za-z]+/g, '1')}`;

const user = (fields) => JSON.stringify({ id: 'user-1', tarsId: 7, ...fields });

describe('/api/tars/kb-files', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/tars/kb-files', require('../tars/sources'));

  it.each([
    ['get', '/api/tars/kb-files/agent_1/kb1/d1?sig=x'],
    ['post', '/api/tars/kb-files/access'],
  ])('needs a signed-in user for %s %s', async (method, path) => {
    expect((await request(app)[method](path)).status).toBe(401);
    expect((await request(app)[method](path).set('x-test-user', user({}))).status).not.toBe(401);
  });
});

describe('/api/tars auth gates', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/tars', tarsRouter);

  const routes = collectRoutes(tarsRouter.stack);
  const protectedRoutes = routes.filter(
    ({ method, path }) => !PUBLIC_ROUTES.has(`${method.toUpperCase()} ${path}`),
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('finds every sub-router', () => {
    expect(routes.length).toBeGreaterThan(150);
    expect(protectedRoutes.length).toBe(routes.length - PUBLIC_ROUTES.size);
  });

  it.each(protectedRoutes.map(({ method, path }) => [method.toUpperCase(), path]))(
    'rejects an unauthenticated %s %s',
    async (method, path) => {
      const res = await request(app)[method.toLowerCase()](toUrl(path));
      expect(res.status).toBe(401);
    },
  );

  it.each([
    ['get', '/domains'],
    ['get', '/models'],
    ['get', '/prompts'],
  ])('lets a non-admin through to %s %s, authenticating once', async (method, path) => {
    const res = await request(app)
      [method](toUrl(path))
      .set('x-test-user', user({ admin: false }));
    expect([401, 403]).not.toContain(res.status);
    expect(requireJwtAuth).toHaveBeenCalledTimes(1);
    expect(requireTarsAdmin).not.toHaveBeenCalled();
  });

  it.each([
    ['get', '/data-sources/databases'],
    ['get', '/data-sources/file-systems'],
    ['get', '/data-sources/websites'],
    ['get', '/file-extensions'],
    ['put', '/file-extensions'],
    ['delete', '/file-extensions/s2p'],
    ['get', '/sys-configs'],
    ['get', '/token/configs'],
    ['get', '/usage/openai'],
    ['get', '/workflow/accounts'],
  ])('keeps %s %s admin-only', async (method, path) => {
    const res = await request(app)
      [method](toUrl(path))
      .set('x-test-user', user({ admin: false }));
    expect(res.status).toBe(403);
    expect(requireJwtAuth).toHaveBeenCalledTimes(1);
  });

  describe('knowledge bases follow the 知識庫清單 grant', () => {
    const KB_LIST_ROUTES = [
      ['get', '/knowledge-bases'],
      ['get', '/knowledge-bases/1/datasets'],
      ['get', '/knowledge-bases/1/documents'],
      ['get', '/knowledge-bases/1/model-bindings'],
      ['get', '/documents/1/chunks'],
      ['get', '/schedules'],
    ];

    it.each(KB_LIST_ROUTES)('refuses %s %s without the grant', async (method, path) => {
      const res = await request(app)
        [method](toUrl(path))
        .set('x-test-user', user({ menuKeys: ['audit.messages'] }));
      expect(res.status).toBe(403);
    });

    it.each(KB_LIST_ROUTES)('opens %s %s to the grant', async (method, path) => {
      const res = await request(app)
        [method](toUrl(path))
        .set('x-test-user', user({ menuKeys: ['kb.list'] }));
      expect([401, 403]).not.toContain(res.status);
      expect(requireJwtAuth).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['get', '/knowledge-bases/models'],
      ['post', '/knowledge-bases'],
      ['post', '/knowledge-bases/upload'],
      ['delete', '/knowledge-bases/1'],
      ['post', '/knowledge-bases/1/documents/retry-stuck'],
      ['post', '/knowledge-bases/1/documents/1/retry-stuck'],
    ])('keeps %s %s admin-only even with the grant', async (method, path) => {
      const res = await request(app)
        [method](toUrl(path))
        .set('x-test-user', user({ menuKeys: ['kb.list'] }));
      expect(res.status).toBe(403);
      expect(requireTarsAdmin).toHaveBeenCalledTimes(1);
    });

    it('refuses an admin-only field on an edit before reaching pwc_tars', async () => {
      api.forbiddenTarsKnowledgeBaseFields.mockReturnValueOnce(['allowed_user_ids']);
      const res = await request(app)
        .put(toUrl('/knowledge-bases/1'))
        .set('x-test-user', user({ menuKeys: ['kb.list'] }))
        .send({ name: 'Renamed', allowed_user_ids: [] });
      expect(res.status).toBe(403);
      expect(api.updateTarsKnowledgeBase).not.toHaveBeenCalled();
    });

    it('passes an edit without admin-only fields through', async () => {
      api.forbiddenTarsKnowledgeBaseFields.mockReturnValueOnce([]);
      const res = await request(app)
        .put(toUrl('/knowledge-bases/1'))
        .set('x-test-user', user({ menuKeys: ['kb.list'] }))
        .send({ name: 'Renamed', new_max_retrieve_count: 10 });
      expect(res.status).toBe(200);
      expect(api.updateTarsKnowledgeBase).toHaveBeenCalledWith(7, '1', {
        name: 'Renamed',
        new_max_retrieve_count: 10,
      });
    });

    /** The grant opens the page; which knowledge base a request may touch is checked per request. */
    const guarded = { knowledge: [], schedule: [] };
    const recordParams = (seen) => (req, res, next) => {
      seen.push({ ...req.params });
      next();
    };

    beforeEach(() => {
      guarded.knowledge = [];
      guarded.schedule = [];
      api.requireTarsKnowledgeBase.mockImplementation(recordParams(guarded.knowledge));
      api.requireTarsScheduleAccess.mockImplementation(recordParams(guarded.schedule));
    });

    it.each([
      ['get', '/knowledge-bases/kb1/documents', { id: 'kb1' }],
      ['put', '/knowledge-bases/kb1', { id: 'kb1' }],
      ['get', '/knowledge-bases/kb1/chat-permissions', { id: 'kb1' }],
      ['get', '/knowledge-bases/kb1/download-permissions', { id: 'kb1' }],
      ['put', '/knowledge-bases/kb1/download-permissions', { id: 'kb1' }],
      ['get', '/knowledge-bases/kb1/datasets', { id: 'kb1' }],
      ['post', '/knowledge-bases/kb1/datasets/batch-delete', { id: 'kb1' }],
    ])('checks the knowledge base of %s %s', async (method, path, params) => {
      await request(app)
        [method](`/api/tars${path}`)
        .set('x-test-user', user({ menuKeys: ['kb.list'] }));
      expect(guarded.knowledge).toContainEqual(params);
    });

    it.each([
      ['put', '/knowledge-bases/kb1/documents/d1/rename', { id: 'kb1', docId: 'd1' }],
      ['delete', '/knowledge-bases/kb1/documents/d1', { id: 'kb1', docId: 'd1' }],
      ['get', '/documents/d1/chunks', { docId: 'd1' }],
      ['put', '/documents/d1/chunks/c1', { docId: 'd1', chunkId: 'c1' }],
      ['put', '/knowledge-bases/kb1/websites/w1', { id: 'kb1', websiteId: 'w1' }],
    ])('checks the dataset %s %s names', async (method, path, params) => {
      await request(app)
        [method](`/api/tars${path}`)
        .set('x-test-user', user({ menuKeys: ['kb.list'] }));
      expect(guarded.knowledge).toContainEqual(params);
    });

    it.each([
      ['get', '/schedules', {}],
      ['post', '/schedules/s1/run', { id: 's1' }],
      ['delete', '/schedules/s1', { id: 's1' }],
    ])('checks the schedule %s %s names', async (method, path, params) => {
      await request(app)
        [method](`/api/tars${path}`)
        .set('x-test-user', user({ menuKeys: ['kb.list'] }));
      expect(guarded.schedule).toContainEqual(params);
    });
  });
});
