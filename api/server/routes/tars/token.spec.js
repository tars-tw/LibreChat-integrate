const express = require('express');
const request = require('supertest');

const mockFetchMessage = jest.fn();

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  isTarsConfigured: () => true,
  fetchTarsTokenPrepareData: jest.fn(),
  fetchTarsTokenUserQuotas: jest.fn(),
  fetchTarsTokenSystemDefaults: jest.fn(),
  updateTarsTokenSystemDefault: jest.fn(),
  batchDeleteTarsTokenUserQuotas: jest.fn(),
  fetchTarsTokenReportOverview: jest.fn(),
  fetchTarsTokenReportProviders: jest.fn(),
  getTarsEmbeddingUsageConfig: () => ({}),
  createTarsEmbeddingUsageClient: () => ({ fetchMessage: mockFetchMessage }),
}));

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = JSON.parse(req.headers['x-test-user']);
    next();
  },
  requireTarsMenuAccess: jest.requireActual('~/server/middleware/requireTarsMenuAccess'),
  configMiddleware: (_req, _res, next) => next(),
}));

const {
  fetchTarsTokenPrepareData,
  fetchTarsTokenUserQuotas,
  fetchTarsTokenSystemDefaults,
  updateTarsTokenSystemDefault,
  batchDeleteTarsTokenUserQuotas,
  fetchTarsTokenReportOverview,
  fetchTarsTokenReportProviders,
} = require('@librechat/api');
const tokenRouter = require('./token');

const app = express().use(express.json()).use('/api/tars', tokenRouter);

const REPORT = ['audit.tokens'];
const QUOTAS = ['admin.token_quotas'];
const RANGE = { start_date: '2026-11-10', end_date: '2026-12-10' };

const as = (method, path, menuKeys, body) => {
  const call = request(app)
    [method](`/api/tars${path}`)
    .set(
      'x-test-user',
      JSON.stringify({ tarsId: 'u-1', tarsRoleId: 109, tarsAdminMenuKeys: menuKeys }),
    );
  return body === undefined ? call : call.send(body);
};

const getAs = (path, menuKeys) => as('get', path, menuKeys);

describe('the /token gate', () => {
  beforeEach(() => {
    fetchTarsTokenPrepareData.mockReset().mockResolvedValue({ groups: [], domains: [] });
    fetchTarsTokenUserQuotas.mockReset().mockResolvedValue([]);
    fetchTarsTokenSystemDefaults.mockReset().mockResolvedValue([]);
    updateTarsTokenSystemDefault.mockReset().mockResolvedValue({ provider: 'OPENAI' });
    batchDeleteTarsTokenUserQuotas.mockReset().mockResolvedValue({ deleted: 1 });
    fetchTarsTokenReportOverview.mockReset().mockResolvedValue({ group_overview: [] });
    fetchTarsTokenReportProviders.mockReset().mockResolvedValue([]);
    mockFetchMessage.mockReset().mockResolvedValue({ total_tokens: 3 });
  });

  it('opens what both pages read to either grant, and nothing to anyone else', async () => {
    for (const keys of [REPORT, QUOTAS]) {
      expect((await getAs('/token/prepare-data', keys)).status).toBe(200);
      expect((await getAs('/token/quotas', keys)).status).toBe(200);
      expect((await getAs('/token/system-defaults', keys)).status).toBe(200);
      expect(
        (await as('post', '/token/report/providers', keys, { ...RANGE, user_ids: ['u-2'] })).status,
      ).toBe(200);
    }
    expect((await getAs('/token/prepare-data', ['audit.messages'])).status).toBe(403);
    expect((await getAs('/token/quotas', ['audit.messages'])).status).toBe(403);
    expect(fetchTarsTokenPrepareData).toHaveBeenCalledTimes(2);
    expect(fetchTarsTokenUserQuotas).toHaveBeenCalledTimes(2);
  });

  it('keeps the usage report to the Token audit grant', async () => {
    expect((await as('post', '/token/report/overview', REPORT, RANGE)).status).toBe(200);
    expect((await as('post', '/token/report/overview', QUOTAS, RANGE)).status).toBe(403);
    expect(
      (await getAs('/token/embedding/summary?start_date=2026-11-10&end_date=2026-12-10', QUOTAS))
        .status,
    ).toBe(403);
    expect(fetchTarsTokenReportOverview).toHaveBeenCalledTimes(1);
  });

  it('keeps every quota change to the quota settings grant', async () => {
    const setDefault = { provider: 'OPENAI', default_user_limit: 1000 };
    expect((await as('put', '/token/system-defaults', REPORT, setDefault)).status).toBe(403);
    expect((await as('post', '/token/quotas/batch-delete', REPORT, { ids: ['q-1'] })).status).toBe(
      403,
    );
    expect((await as('delete', '/token/quotas/q-1', REPORT)).status).toBe(403);
    expect(updateTarsTokenSystemDefault).not.toHaveBeenCalled();
    expect(batchDeleteTarsTokenUserQuotas).not.toHaveBeenCalled();

    expect((await as('put', '/token/system-defaults', QUOTAS, setDefault)).status).toBe(200);
    expect((await as('post', '/token/quotas/batch-delete', QUOTAS, { ids: ['q-1'] })).status).toBe(
      200,
    );
    expect(updateTarsTokenSystemDefault).toHaveBeenCalledWith(
      { tarsId: 'u-1' },
      { provider: 'OPENAI', default_user_limit: 1000 },
    );
    expect(batchDeleteTarsTokenUserQuotas).toHaveBeenCalledWith(['q-1']);
  });

  it('lets the message audit read one message’s embedding usage', async () => {
    const viaMessages = await getAs('/token/embedding/messages/m-1', ['audit.messages']);
    expect(viaMessages.status).toBe(200);
    expect(viaMessages.body).toEqual({ total_tokens: 3 });
    expect((await getAs('/token/embedding/messages/m-1', REPORT)).status).toBe(200);
    expect((await getAs('/token/embedding/messages/m-1', QUOTAS)).status).toBe(403);
    expect((await getAs('/token/embedding/messages/m-1', ['kb.list'])).status).toBe(403);
    expect(mockFetchMessage).toHaveBeenCalledTimes(2);
  });
});
