const express = require('express');
const request = require('supertest');

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = JSON.parse(req.headers['x-test-user']);
    next();
  },
  requireTarsAdmin: jest.requireActual('~/server/middleware/requireTarsAdmin'),
  canAccessAgentResource: () => (_req, _res, next) => next(),
}));
jest.mock('~/server/services/PermissionService', () => ({ checkPermission: jest.fn() }));
jest.mock('~/server/middleware/roles/capabilities', () => ({ hasCapability: jest.fn() }));
jest.mock('~/models', () => ({ getAgent: jest.fn() }));

const promptsRouter = require('./prompts');

const TARS_URL = 'http://tars.test';
const GUEST = { tarsId: 'u-1', tarsRoleId: 99, tarsRoleIds: [99] };
const ADMIN = { tarsId: 'u-9', tarsRoleId: 1, tarsRoleIds: [1] };
const PROMPT = { name: 'n', content: 'c', category: 'general' };

/** The app parses JSON bodies globally (`api/server/index.js`). */
const app = express().use(express.json()).use('/api/tars', promptsRouter);

const as = (user, call) => call(request(app)).set('x-test-user', JSON.stringify(user));

const reply = (status, body) => ({ status, ok: status < 300, json: async () => body });

/** pwc_tars paths the route reached, past the personal-list lookup the guard makes. */
const writes = (fetchMock) =>
  fetchMock.mock.calls
    .map(([input]) => new URL(String(input)).pathname)
    .filter((path) => path !== '/api/prompt/prepare_data');

describe('generic prompt write routes', () => {
  const saved = process.env.TARS_AUTH_URL;
  let fetchMock;

  beforeEach(() => {
    process.env.TARS_AUTH_URL = TARS_URL;
    fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === '/api/prompt/prepare_data') {
        return reply(200, { prompts: [{ id: 'own', name: 'mine' }] });
      }
      if (path === '/api/prompt/rename_category') {
        return reply(200, { updated_count: 1 });
      }
      return reply(200, { prompt: { id: 'x', name: 'n' } });
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (saved === undefined) {
      delete process.env.TARS_AUTH_URL;
    } else {
      process.env.TARS_AUTH_URL = saved;
    }
  });

  it('refuses every knowledge-base and 專用腦 write from a non-admin before pwc_tars', async () => {
    const kb = { knowledge_base_id: 'kb-1' };
    const calls = [
      (r) => r.post('/api/tars/prompts').send({ ...PROMPT, ...kb }),
      (r) => r.put('/api/tars/prompts/k1').send({ ...PROMPT, ...kb }),
      (r) => r.put('/api/tars/prompts/d1').send({ ...PROMPT, domain_id: 208 }),
      (r) =>
        r
          .put('/api/tars/prompts/categories/rename')
          .send({ old_category: 'a', new_category: 'b', ...kb }),
      (r) => r.delete('/api/tars/prompts/k1?knowledge_base_id=kb-1'),
      (r) => r.delete('/api/tars/prompts/d1?domain_id=208'),
    ];
    for (const call of calls) {
      const res = await as(GUEST, call);
      expect(res.status).toBe(403);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses to edit or delete another user's personal prompt", async () => {
    const put = await as(GUEST, (r) => r.put('/api/tars/prompts/theirs').send(PROMPT));
    const del = await as(GUEST, (r) => r.delete('/api/tars/prompts/theirs'));
    expect([put.status, del.status]).toEqual([404, 404]);
    expect(writes(fetchMock)).toEqual([]);
  });

  it('keeps the personal flow: create, rename, edit and delete own prompts', async () => {
    const created = await as(GUEST, (r) => r.post('/api/tars/prompts').send(PROMPT));
    const renamed = await as(GUEST, (r) =>
      r.put('/api/tars/prompts/categories/rename').send({ old_category: 'a', new_category: 'b' }),
    );
    const edited = await as(GUEST, (r) => r.put('/api/tars/prompts/own').send(PROMPT));
    const deleted = await as(GUEST, (r) => r.delete('/api/tars/prompts/own'));
    expect([created.status, renamed.status, edited.status, deleted.status]).toEqual([
      201, 200, 200, 200,
    ]);
    expect(writes(fetchMock)).toEqual([
      '/api/prompt/create_prompt',
      '/api/prompt/rename_category',
      '/api/prompt/update_prompt/own',
      '/api/prompt/delete_prompt/own',
    ]);
  });

  it('keeps the admin knowledge-base prompt flow', async () => {
    const kb = { knowledge_base_id: 'kb-1' };
    const created = await as(ADMIN, (r) => r.post('/api/tars/prompts').send({ ...PROMPT, ...kb }));
    const edited = await as(ADMIN, (r) => r.put('/api/tars/prompts/k1').send({ ...PROMPT, ...kb }));
    const deleted = await as(ADMIN, (r) => r.delete('/api/tars/prompts/k1?knowledge_base_id=kb-1'));
    expect([created.status, edited.status, deleted.status]).toEqual([201, 200, 200]);
    expect(writes(fetchMock)).toEqual([
      '/api/prompt/create_prompt',
      '/api/prompt/update_prompt/k1',
      '/api/prompt/delete_prompt/k1',
    ]);
  });
});
