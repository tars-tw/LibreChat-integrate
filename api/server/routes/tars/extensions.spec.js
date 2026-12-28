const express = require('express');
const request = require('supertest');

jest.mock('~/models', () => ({
  patchConfigFields: jest.fn(async () => ({ isActive: true })),
  toggleConfigActive: jest.fn(),
  tombstoneConfigField: jest.fn(),
  unsetConfigFieldTracked: jest.fn(),
}));

jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn(async () => ({ fileConfig: { extensions: { s2p: { parse: true } } } })),
  invalidateConfigCaches: jest.fn(async () => undefined),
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

const db = require('~/models');
const { invalidateConfigCaches } = require('~/server/services/Config');
const extensionsRouter = require('./extensions');

const PATH = '/api/tars/file-extensions';
const app = express().use(express.json()).use('/api/tars', extensionsRouter);
const as = (user, test) => test.set('x-test-user', JSON.stringify(user));
const admin = { id: 'u1', tarsRoleId: 1 };
const member = { id: 'u2', tarsRoleId: 2 };

describe('/api/tars/file-extensions', () => {
  beforeEach(() => jest.clearAllMocks());

  it('refuses anyone but a pwc_tars admin, on every method', async () => {
    const rules = { rules: [{ extension: 's4p', parse: true }] };
    expect((await request(app).get(PATH)).status).toBe(401);
    expect((await as(member, request(app).get(PATH))).status).toBe(403);
    expect((await as(member, request(app).put(PATH).send(rules))).status).toBe(403);
    expect((await as(member, request(app).delete(`${PATH}/s2p`))).status).toBe(403);
    expect(db.patchConfigFields).not.toHaveBeenCalled();
  });

  it('lists the rules', async () => {
    const res = await as(admin, request(app).get(PATH));
    expect(res.status).toBe(200);
    expect(res.body.extensions).toEqual([{ extension: 's2p', parse: true, source: 'config' }]);
  });

  it('saves through the Base config override and drops the config caches', async () => {
    const res = await as(
      admin,
      request(app)
        .put(PATH)
        .send({ rules: [{ extension: 's4p', parse: false }] }),
    );
    expect(res.status).toBe(200);
    expect(db.patchConfigFields.mock.calls[0][3]).toEqual({
      'fileConfig.extensions.s4p': { parse: false, description: '', instructions: '' },
    });
    expect(invalidateConfigCaches).toHaveBeenCalledTimes(1);
  });

  it('hides a librechat.yaml rule on delete', async () => {
    const res = await as(admin, request(app).delete(`${PATH}/s2p`));
    expect(res.status).toBe(200);
    expect(db.tombstoneConfigField.mock.calls[0][3]).toBe('fileConfig.extensions.s2p');
  });
});
