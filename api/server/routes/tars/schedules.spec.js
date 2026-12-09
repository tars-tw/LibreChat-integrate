const express = require('express');
const request = require('supertest');

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  isTarsConfigured: () => true,
  requireTarsScheduleAccess: jest.fn((_req, _res, next) => next()),
  fetchTarsScheduleLimit: jest.fn(),
  relayTarsScheduleNotification: jest.fn(),
  relayTarsScheduleNotificationOptions: jest.fn(),
}));

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = JSON.parse(req.headers['x-test-user']);
    next();
  },
  requireTarsMenuAccess: jest.requireActual('~/server/middleware/requireTarsMenuAccess'),
}));

const {
  fetchTarsScheduleLimit,
  requireTarsScheduleAccess,
  relayTarsScheduleNotification,
  relayTarsScheduleNotificationOptions,
  invalidateTarsManagedKnowledgeBasesCache,
} = require('@librechat/api');
const schedulesRouter = require('./schedules');

const app = express().use(express.json()).use('/api/tars', schedulesRouter);

const LIMIT_QUERY =
  '/api/tars/schedule-limit?knowledgeBaseId=kb-1&datasetType=file_system&datasetId=fs-1&associationId=a-1';

const getLimitAs = (menuKeys) =>
  request(app)
    .get(LIMIT_QUERY)
    .set(
      'x-test-user',
      JSON.stringify({ tarsId: 'u-1', tarsRoleId: 109, tarsAdminMenuKeys: menuKeys }),
    );

describe('GET /api/tars/schedule-limit', () => {
  beforeEach(() => {
    process.env.TARS_AUTH_URL = 'http://tars.test';
    invalidateTarsManagedKnowledgeBasesCache();
    fetchTarsScheduleLimit.mockReset().mockResolvedValue({ file_count: 18, min_minutes: 54 });
    /** pwc_tars: this user manages no knowledge base, so 知識庫清單 is not opened that way. */
    jest.spyOn(global, 'fetch').mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ success: true, data: { all: false, knowledge_base_ids: [] } }),
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('answers 排程維護 as well as 知識庫清單, like the other schedule routes', async () => {
    for (const keys of [['kb.schedules'], ['kb.list']]) {
      const res = await getLimitAs(keys);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ file_count: 18, min_minutes: 54 });
    }
    expect(fetchTarsScheduleLimit).toHaveBeenCalledWith({
      knowledgeBaseId: 'kb-1',
      datasetType: 'file_system',
      datasetId: 'fs-1',
      associationId: 'a-1',
    });
  });

  it('refuses a user holding neither page', async () => {
    expect((await getLimitAs(['audit.messages'])).status).toBe(403);
    expect(fetchTarsScheduleLimit).not.toHaveBeenCalled();
  });
});

describe('/api/tars/schedules/:id/notification', () => {
  const as = (req, menuKeys) =>
    req.set(
      'x-test-user',
      JSON.stringify({ tarsId: 'u-1', tarsRoleId: 109, tarsAdminMenuKeys: menuKeys }),
    );

  beforeEach(() => {
    process.env.TARS_AUTH_URL = 'http://tars.test';
    invalidateTarsManagedKnowledgeBasesCache();
    requireTarsScheduleAccess.mockClear();
    relayTarsScheduleNotification
      .mockReset()
      .mockResolvedValue({ data: { rule: null }, message: undefined });
    jest.spyOn(global, 'fetch').mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ success: true, data: { all: false, knowledge_base_ids: [] } }),
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('reads and saves as the user, after the schedule check sees the schedule id', async () => {
    const read = await as(request(app).get('/api/tars/schedules/s-1/notification'), [
      'kb.schedules',
    ]);
    expect(read.status).toBe(200);
    expect(read.body).toEqual({ data: { rule: null } });

    const saved = await as(
      request(app).put('/api/tars/schedules/s-1/notification').send({ is_enabled: false }),
      ['kb.list'],
    );
    expect(saved.status).toBe(200);
    expect(relayTarsScheduleNotification).toHaveBeenNthCalledWith(1, 'get', {
      tarsId: 'u-1',
      scheduleId: 's-1',
      body: undefined,
    });
    expect(relayTarsScheduleNotification).toHaveBeenNthCalledWith(2, 'put', {
      tarsId: 'u-1',
      scheduleId: 's-1',
      body: { is_enabled: false },
    });
    const ids = requireTarsScheduleAccess.mock.calls.map(([req]) => req.params?.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    expect(ids.every((id) => id === 's-1')).toBe(true);
  });

  it('refuses a user holding neither page', async () => {
    const res = await as(request(app).get('/api/tars/schedules/s-1/notification'), ['chat']);
    expect(res.status).toBe(403);
    expect(relayTarsScheduleNotification).not.toHaveBeenCalled();
  });

  it("passes pwc_tars's refusal through", async () => {
    const { TarsRequestError } = jest.requireActual('@librechat/api');
    relayTarsScheduleNotification.mockRejectedValue(
      new TarsRequestError(403, '/api/notification/schedules/s-1', '沒有權限設定這個排程的通知'),
    );
    const res = await as(request(app).get('/api/tars/schedules/s-1/notification'), ['kb.list']);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: '沒有權限設定這個排程的通知' });
  });
});

describe('GET /api/tars/schedule-notification-options', () => {
  const getAs = (path, menuKeys) =>
    request(app)
      .get(path)
      .set(
        'x-test-user',
        JSON.stringify({ tarsId: 'u-1', tarsRoleId: 109, tarsAdminMenuKeys: menuKeys }),
      );

  beforeEach(() => {
    process.env.TARS_AUTH_URL = 'http://tars.test';
    invalidateTarsManagedKnowledgeBasesCache();
    requireTarsScheduleAccess.mockClear();
    relayTarsScheduleNotificationOptions
      .mockReset()
      .mockResolvedValue({ data: { schedule: null, rule: null }, message: undefined });
    jest.spyOn(global, 'fetch').mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ success: true, data: { all: false, knowledge_base_ids: [] } }),
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('reads as the user, after the knowledge-base check sees the knowledge base', async () => {
    for (const keys of [['kb.schedules'], ['kb.list']]) {
      const res = await getAs('/api/tars/schedule-notification-options?knowledgeBaseId=kb-1', keys);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ data: { schedule: null, rule: null } });
    }
    expect(relayTarsScheduleNotificationOptions).toHaveBeenCalledWith({
      tarsId: 'u-1',
      knowledgeBaseId: 'kb-1',
    });
    const checked = requireTarsScheduleAccess.mock.calls.map(([req]) => req.query?.knowledgeBaseId);
    expect(checked).toEqual(['kb-1', 'kb-1']);
  });

  it('needs the knowledge base the schedule will belong to', async () => {
    const res = await getAs('/api/tars/schedule-notification-options', ['kb.list']);
    expect(res.status).toBe(400);
    expect(relayTarsScheduleNotificationOptions).not.toHaveBeenCalled();
  });

  it('refuses a user holding neither page', async () => {
    const res = await getAs('/api/tars/schedule-notification-options?knowledgeBaseId=kb-1', [
      'chat',
    ]);
    expect(res.status).toBe(403);
    expect(relayTarsScheduleNotificationOptions).not.toHaveBeenCalled();
  });

  it("passes pwc_tars's refusal through", async () => {
    const { TarsRequestError } = jest.requireActual('@librechat/api');
    relayTarsScheduleNotificationOptions.mockRejectedValue(
      new TarsRequestError(
        403,
        '/api/notification/schedules/options',
        '沒有權限設定這個知識庫的排程通知',
      ),
    );
    const res = await getAs('/api/tars/schedule-notification-options?knowledgeBaseId=kb-1', [
      'kb.list',
    ]);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: '沒有權限設定這個知識庫的排程通知' });
  });
});
