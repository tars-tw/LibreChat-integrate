const express = require('express');
const request = require('supertest');

const mockFetchMessage = jest.fn();

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  isTarsConfigured: () => true,
  fetchTarsTokenPrepareData: jest.fn(),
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

const { fetchTarsTokenPrepareData } = require('@librechat/api');
const tokenRouter = require('./token');

const app = express().use('/api/tars', tokenRouter);

const getAs = (path, menuKeys) =>
  request(app)
    .get(`/api/tars${path}`)
    .set(
      'x-test-user',
      JSON.stringify({ tarsId: 'u-1', tarsRoleId: 109, tarsAdminMenuKeys: menuKeys }),
    );

describe('the /token gate', () => {
  beforeEach(() => {
    fetchTarsTokenPrepareData.mockReset().mockResolvedValue({ groups: [], domains: [] });
    mockFetchMessage.mockReset().mockResolvedValue({ total_tokens: 3 });
  });

  it('opens the Token audit to its own grant only', async () => {
    expect((await getAs('/token/prepare-data', ['audit.tokens'])).status).toBe(200);
    expect((await getAs('/token/prepare-data', ['audit.messages'])).status).toBe(403);
    expect(fetchTarsTokenPrepareData).toHaveBeenCalledTimes(1);
  });

  it('lets the message audit read one message’s embedding usage', async () => {
    const viaMessages = await getAs('/token/embedding/messages/m-1', ['audit.messages']);
    expect(viaMessages.status).toBe(200);
    expect(viaMessages.body).toEqual({ total_tokens: 3 });
    expect((await getAs('/token/embedding/messages/m-1', ['audit.tokens'])).status).toBe(200);
    expect((await getAs('/token/embedding/messages/m-1', ['kb.list'])).status).toBe(403);
    expect(mockFetchMessage).toHaveBeenCalledTimes(2);
  });
});
