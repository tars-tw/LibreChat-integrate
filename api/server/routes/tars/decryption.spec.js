const express = require('express');
const request = require('supertest');

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  getTarsDecryptionPolicy: jest.fn(),
}));

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, res, next) => {
    if (!req.headers['x-test-user']) {
      return res.status(401).end();
    }
    req.user = JSON.parse(req.headers['x-test-user']);
    next();
  },
  requireTarsAdmin: (_req, res) => res.status(403).end(),
  configMiddleware: (req, _res, next) => {
    req.config = { config: { tars: { fileDecryption: { policyCacheTtlMs: 5000 } } } };
    next();
  },
}));

const { getTarsDecryptionPolicy } = require('@librechat/api');
const decryptionRouter = require('./decryption');

const POLICY = {
  enabled: true,
  trigger_mode: 'magic_bytes',
  magic_headers: [{ offset: 0, format: 'ascii', value: 'IGEF' }],
  include_extensions: [],
  exclude_extensions: ['key'],
  scopes: { librechat_chat: true },
  max_file_bytes: 1024,
  on_failure: 'fail_closed',
};

const app = express().use('/api/tars', decryptionRouter);
const getPolicy = () =>
  request(app)
    .get('/api/tars/file-decryption/policy')
    .set('x-test-user', JSON.stringify({ id: 'u1' }));

describe('GET /api/tars/file-decryption/policy', () => {
  beforeEach(() => {
    getTarsDecryptionPolicy.mockReset().mockResolvedValue(POLICY);
  });

  it('serves the non-secret rules to any signed-in user, under the configured overrides', async () => {
    const res = await getPolicy();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: POLICY });
    expect(getTarsDecryptionPolicy).toHaveBeenCalledWith({ policyCacheTtlMs: 5000 });
  });

  it('refuses an anonymous request', async () => {
    const res = await request(app).get('/api/tars/file-decryption/policy');

    expect(res.status).toBe(401);
    expect(getTarsDecryptionPolicy).not.toHaveBeenCalled();
  });

  it('answers 500 when the rules cannot be read', async () => {
    getTarsDecryptionPolicy.mockRejectedValue(new Error('boom'));

    const res = await getPolicy();

    expect(res.status).toBe(500);
    expect(res.body.error).toBeDefined();
  });

  it('keeps the admin settings behind the admin gate', async () => {
    const res = await request(app)
      .get('/api/tars/file-decryption/config')
      .set('x-test-user', JSON.stringify({ id: 'u1' }));

    expect(res.status).toBe(403);
  });
});
