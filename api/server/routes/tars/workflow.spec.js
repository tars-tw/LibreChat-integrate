const jwt = require('jsonwebtoken');
const express = require('express');
const request = require('supertest');

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  isTarsConfigured: () => true,
}));

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = JSON.parse(req.headers['x-test-user']);
    next();
  },
  requireTarsMenuAccess: jest.requireActual('~/server/middleware/requireTarsMenuAccess'),
  requireTarsAdmin: jest.requireActual('~/server/middleware/requireTarsAdmin'),
}));

const SECRET = 'workflow-route-test-secret-0123456789abcdef';

const workflowRouter = require('./workflow');

/** The app parses JSON bodies globally (`api/server/index.js`). */
const app = express().use(express.json()).use('/api/tars', workflowRouter);

const postAs = (user) =>
  request(app).post('/api/tars/workflow/ticket').set('x-test-user', JSON.stringify(user));

const claimsOf = (res) =>
  jwt.verify(res.body.ticket, SECRET, { issuer: 'librechat', audience: 'langflow' });

describe('POST /api/tars/workflow/ticket', () => {
  const saved = process.env.TARS_LANGFLOW_SSO_SECRET;

  beforeEach(() => {
    process.env.TARS_LANGFLOW_SSO_SECRET = SECRET;
  });

  afterAll(() => {
    if (saved === undefined) {
      delete process.env.TARS_LANGFLOW_SSO_SECRET;
    } else {
      process.env.TARS_LANGFLOW_SSO_SECRET = saved;
    }
  });

  it('signs a ticket for a role granted Workflow', async () => {
    const res = await postAs({
      tarsId: 'u-1',
      username: 'alice',
      tarsRoleId: 109,
      tarsAdminMenuKeys: ['admin.langflow'],
    });

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(claimsOf(res)).toMatchObject({ sub: 'u-1', preferred_username: 'alice', admin: false });
  });

  it('signs an admin ticket for a tars admin without an explicit grant', async () => {
    const res = await postAs({
      tarsId: '1',
      username: 'root',
      tarsRoleId: 1,
      tarsAdminMenuKeys: [],
    });

    expect(res.status).toBe(200);
    expect(claimsOf(res)).toMatchObject({ sub: '1', admin: true });
  });

  it('refuses a user whose roles do not grant Workflow', async () => {
    const res = await postAs({ tarsId: 'u-2', tarsRoleId: 109, tarsAdminMenuKeys: ['kb.list'] });

    expect(res.status).toBe(403);
    expect(res.body.ticket).toBeUndefined();
  });

  it('answers 503 until the shared secret is configured', async () => {
    delete process.env.TARS_LANGFLOW_SSO_SECRET;

    const res = await postAs({ tarsId: '1', tarsRoleId: 1 });

    expect(res.status).toBe(503);
  });

  it('refuses an identity switch requested by a non-admin', async () => {
    const res = await request(app)
      .post('/api/tars/workflow/ticket')
      .set(
        'x-test-user',
        JSON.stringify({ tarsId: 'u-1', tarsRoleId: 109, tarsAdminMenuKeys: ['admin.langflow'] }),
      )
      .send({ actAs: { type: 'system' } });

    expect(res.status).toBe(403);
    expect(res.body.ticket).toBeUndefined();
  });
});

describe('GET /api/tars/workflow/accounts', () => {
  const getAs = (user) =>
    request(app).get('/api/tars/workflow/accounts').set('x-test-user', JSON.stringify(user));

  it('is closed to anyone but a pwc_tars admin, even with the Workflow grant', async () => {
    const res = await getAs({
      tarsId: 'u-1',
      tarsRoleId: 109,
      tarsAdminMenuKeys: ['admin.langflow'],
    });

    expect(res.status).toBe(403);
  });
});

describe('/api/tars/workflow/projects/:projectId/shares', () => {
  const path = '/api/tars/workflow/projects/36caa181-5172-4d37-9eb9-3aced42e82c1/shares';
  const saved = {
    secret: process.env.TARS_LANGFLOW_SSO_SECRET,
    url: process.env.VITE_LANGFLOW_URL,
  };

  beforeEach(() => {
    process.env.TARS_LANGFLOW_SSO_SECRET = SECRET;
    process.env.VITE_LANGFLOW_URL = 'http://langflow:7860';
  });

  afterAll(() => {
    for (const [key, value] of [
      ['TARS_LANGFLOW_SSO_SECRET', saved.secret],
      ['VITE_LANGFLOW_URL', saved.url],
    ]) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it('refuses a reader with no pwc_tars account before asking anyone', async () => {
    const res = await request(app)
      .get(path)
      .set('x-test-user', JSON.stringify({ id: 'mongo-1' }));

    expect(res.status).toBe(403);
  });

  it('refuses a malformed share list', async () => {
    const res = await request(app)
      .put(path)
      .set('x-test-user', JSON.stringify({ tarsId: 'u-2' }))
      .send({ shares: 'everyone' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('shares must be an array');
  });
});
