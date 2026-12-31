const express = require('express');
const request = require('supertest');

const mockFetchSettings = jest.fn();
const mockSaveSettings = jest.fn();

jest.mock('@librechat/api', () => ({
  fetchTarsToolMemorySettings: (...args) => mockFetchSettings(...args),
  saveTarsToolMemorySettings: (...args) => mockSaveSettings(...args),
  tarsErrorReply: (_err, fallback) => ({ status: 500, error: fallback }),
}));

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, res, next) => {
    if (!req.headers['x-test-user']) {
      return res.status(401).end();
    }
    req.user = JSON.parse(req.headers['x-test-user']);
    next();
  },
  requireTarsAdmin: (req, res, next) =>
    req.user.tarsRoleId === 1 ? next() : res.status(403).end(),
}));

const toolMemoryRouter = require('./toolMemory');

const PATH = '/api/tars/tool-memory/settings';
const app = express().use(express.json()).use('/api/tars', toolMemoryRouter);
const as = (user, req) => req.set('x-test-user', JSON.stringify(user));
const admin = { id: 'u1', tarsId: 'tars-admin', tarsRoleId: 1 };
const member = { id: 'u2', tarsId: 'tars-user', tarsRoleId: 2 };

describe('/api/tars/tool-memory/settings', () => {
  beforeEach(() => jest.clearAllMocks());

  it('rejects unauthenticated callers and non-admins on GET and PUT', async () => {
    expect((await request(app).get(PATH)).status).toBe(401);
    expect((await as(member, request(app).get(PATH))).status).toBe(403);
    expect((await as(member, request(app).put(PATH).send({ enabled: true }))).status).toBe(403);
    expect(mockFetchSettings).not.toHaveBeenCalled();
    expect(mockSaveSettings).not.toHaveBeenCalled();
  });

  it('allows a pwc_tars admin to read and update tool memory settings', async () => {
    mockFetchSettings.mockResolvedValue({ settings: { enabled: false, tool_count_threshold: 20 } });
    const getRes = await as(admin, request(app).get(PATH));
    expect(getRes.status).toBe(200);
    expect(getRes.body.settings.tool_count_threshold).toBe(20);
    expect(mockFetchSettings).toHaveBeenCalledWith('tars-admin');

    mockSaveSettings.mockResolvedValue({ settings: { enabled: true, tool_count_threshold: 20 } });
    const putRes = await as(admin, request(app).put(PATH).send({ enabled: true }));
    expect(putRes.status).toBe(200);
    expect(putRes.body.settings.enabled).toBe(true);
    expect(mockSaveSettings).toHaveBeenCalledWith('tars-admin', { enabled: true });
  });

  it('relays upstream errors via tarsErrorReply on GET and PUT', async () => {
    mockFetchSettings.mockRejectedValueOnce(new Error('upstream down'));
    const getRes = await as(admin, request(app).get(PATH));
    expect(getRes.status).toBe(500);
    expect(getRes.body.error).toBe('Failed to fetch Tool Memory settings');

    mockSaveSettings.mockRejectedValueOnce(new Error('invalid payload'));
    const putRes = await as(admin, request(app).put(PATH).send({ enabled: true }));
    expect(putRes.status).toBe(500);
    expect(putRes.body.error).toBe('Failed to update Tool Memory settings');
  });
});
