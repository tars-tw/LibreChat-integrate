const express = require('express');
const request = require('supertest');

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = JSON.parse(req.headers['x-test-user']);
    next();
  },
  requireTarsAdmin: jest.requireActual('~/server/middleware/requireTarsAdmin'),
}));

const notificationsRouter = require('./notifications');

const TARS_URL = 'http://tars.test';
const STAFF = { tarsId: 'u-1', tarsRoleId: 99, tarsRoleIds: [99] };
const ADMIN = { tarsId: 'u-9', tarsRoleId: 1, tarsRoleIds: [1] };

/** The app parses JSON bodies globally (`api/server/index.js`). */
const app = express().use(express.json()).use('/api/tars', notificationsRouter);

const as = (user, call) => call(request(app)).set('x-test-user', JSON.stringify(user));

const reply = (status, body) => ({ status, ok: status < 300, json: async () => body });

describe('/api/tars/notifications', () => {
  const saved = { url: process.env.TARS_AUTH_URL, secret: process.env.TARS_JWT_SECRET };
  let fetchMock;

  beforeEach(() => {
    process.env.TARS_AUTH_URL = TARS_URL;
    process.env.TARS_JWT_SECRET = 'secret';
    fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(reply(200, { success: true, data: { id: 'r-1' }, message: '已新增' }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env.TARS_AUTH_URL = saved.url;
    process.env.TARS_JWT_SECRET = saved.secret;
  });

  it('turns away anyone but an admin before reaching pwc_tars', async () => {
    const res = await as(STAFF, (r) => r.get('/api/tars/notifications/overview'));

    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("relays an admin's write and answers with pwc_tars's data and message", async () => {
    const res = await as(ADMIN, (r) =>
      r.put('/api/tars/notifications/rules/r-1').send({ is_enabled: false }),
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { id: 'r-1' }, message: '已新增' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${TARS_URL}/api/notification/rules/r-1`);
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual({ is_enabled: false });
  });

  it("passes pwc_tars's own reason through on a 4xx", async () => {
    fetchMock.mockResolvedValue(
      reply(409, { success: false, message: '還有 1 條通知規則使用這個 Teams 目的地' }),
    );

    const res = await as(ADMIN, (r) => r.delete('/api/tars/notifications/channels/teams/t-1'));

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: '還有 1 條通知規則使用這個 Teams 目的地' });
  });

  it('answers 404 for a path it does not relay', async () => {
    const res = await as(ADMIN, (r) => r.post('/api/tars/notifications/emit'));

    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
