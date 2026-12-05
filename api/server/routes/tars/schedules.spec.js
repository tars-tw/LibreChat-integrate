const express = require('express');
const request = require('supertest');

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  isTarsConfigured: () => true,
  requireTarsScheduleAccess: (_req, _res, next) => next(),
  fetchTarsScheduleLimit: jest.fn(),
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
  invalidateTarsManagedKnowledgeBasesCache,
} = require('@librechat/api');
const schedulesRouter = require('./schedules');

const app = express().use('/api/tars', schedulesRouter);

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
