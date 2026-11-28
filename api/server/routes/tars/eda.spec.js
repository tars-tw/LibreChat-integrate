const express = require('express');
const request = require('supertest');

let mockTarsConfig = {};

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = { id: 'lc-1', tarsId: '42', role: 'USER' };
    next();
  },
  configMiddleware: (req, _res, next) => {
    req.config = { config: { tars: mockTarsConfig } };
    next();
  },
}));

const mockAgents = {};
const mockCheckPermission = jest.fn();

const mockGetAgents = jest.fn();
const mockFindAccessibleResources = jest.fn();

jest.mock('~/models', () => ({
  getAgent: jest.fn(async ({ id }) => mockAgents[id] ?? null),
  getAgents: (...args) => mockGetAgents(...args),
}));
jest.mock('~/server/services/PermissionService', () => ({
  checkPermission: (...args) => mockCheckPermission(...args),
  findAccessibleResources: (...args) => mockFindAccessibleResources(...args),
}));
jest.mock('~/server/middleware/roles/capabilities', () => ({
  hasCapability: jest.fn(async () => false),
}));

const edaRouter = require('./eda');

/** The app parses JSON bodies globally (`api/server/index.js`). */
const app = express().use(express.json()).use('/api/tars', edaRouter);

const reply = (body) => ({ status: 200, ok: true, json: async () => body });

const brain = {
  sys_domains: [
    {
      id: 100,
      domain_functions: JSON.stringify({ 'plugin:eda_pdf_to_netlist': { enabled: true } }),
    },
  ],
};

describe('/api/tars/eda routes', () => {
  let fetchMock;

  beforeEach(() => {
    process.env.TARS_AUTH_URL = 'http://tars.test';
    process.env.TARS_JWT_SECRET = 'eda-route-test-secret';
    mockTarsConfig = {};
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchMock.mockRestore();
    delete process.env.TARS_AUTH_URL;
    delete process.env.TARS_JWT_SECRET;
  });

  it('is gone when the deployment switches the screens off', async () => {
    mockTarsConfig = { eda: { enabled: false } };
    await request(app).get('/api/tars/eda/records?domain_id=100').expect(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lists a brain library and takes an upload into it', async () => {
    fetchMock.mockImplementation(async (url) =>
      String(url).includes('get_domain_by_user')
        ? reply(brain)
        : reply(String(url).includes('?') ? [{ id: 1 }] : { saved: [{ id: 2 }], already_kept: [] }),
    );
    const list = await request(app).get('/api/tars/eda/files?domain_id=100').expect(200);
    expect(list.body).toEqual([{ id: 1 }]);

    const upload = await request(app)
      .post('/api/tars/eda/files?domain_id=100')
      .attach('files', Buffer.from('pdf'), '電路圖.pdf')
      .expect(201);
    expect(upload.body.saved).toEqual([{ id: 2 }]);
    const [url, init] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
    expect(String(url)).toBe('http://tars.test/api/domain_files');
    expect(init.body.get('user_id')).toBe('42');
    expect(init.body.get('domain_id')).toBe('100');
    expect(init.body.get('files').name).toBe('電路圖.pdf');
  });

  it('serves an agent the caller may view, and no agent they may not', async () => {
    mockAgents.agent_a = { _id: 'oid-a', id: 'agent_a', tools: ['tars_plugin_eda_pdf_to_netlist'] };
    fetchMock.mockImplementation(async () => reply([{ id: 1 }]));

    mockCheckPermission.mockResolvedValue(true);
    const list = await request(app).get('/api/tars/eda/records?agent_id=agent_a').expect(200);
    expect(list.body).toEqual([{ id: 1 }]);
    expect(mockCheckPermission).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'lc-1', resourceId: 'oid-a' }),
    );
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://tars.test/api/eda_conversion_records?user_id=42&agent_id=agent_a',
    );

    fetchMock.mockClear();
    mockCheckPermission.mockResolvedValue(false);
    await request(app).get('/api/tars/eda/records?agent_id=agent_a').expect(403);
    await request(app).delete('/api/tars/eda/files/abc123?agent_id=agent_a').expect(403);
    await request(app).get('/api/tars/eda/records?agent_id=agent_missing').expect(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('offers the agents the caller may view that carry a schematic tool', async () => {
    mockFindAccessibleResources.mockResolvedValue(['oid-a', 'oid-b']);
    mockGetAgents.mockResolvedValue([
      { id: 'agent_a', name: '電路圖', tools: ['tars_plugin_eda_pdf_to_netlist'] },
    ]);
    const list = await request(app).get('/api/tars/eda/agents').expect(200);
    expect(list.body).toEqual([
      { id: 'agent_a', name: '電路圖', features: { records: true, rules: false, files: true } },
    ]);
    const [filter, select] = mockGetAgents.mock.calls[0];
    expect(filter._id).toEqual({ $in: ['oid-a', 'oid-b'] });
    expect(filter.tools.$in).toContain('tars_plugin_eda_pdf_to_netlist');
    expect(select).toEqual({ id: 1, name: 1, tools: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses the rules screen on a brain without the rules tool', async () => {
    fetchMock.mockResolvedValue(reply(brain));
    const refused = await request(app)
      .post('/api/tars/eda/rules/rule.catalog?domain_id=100')
      .send({});
    expect(refused.status).toBe(403);
    /** Only the brain's switches may have been read (they are cached briefly); the engine never. */
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/eda_rules/'))).toBe(
      false,
    );
  });
});
