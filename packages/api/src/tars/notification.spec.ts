jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import jwt from 'jsonwebtoken';
import { TarsRequestError, tarsErrorReply } from './client';
import {
  TARS_NOTIFICATION_ROUTES,
  TARS_NOTIFICATION_SLOW_TIMEOUT_MS,
  relayTarsNotification,
  relayTarsScheduleNotification,
  relayTarsScheduleNotificationOptions,
} from './notification';
import type { JwtPayload } from 'jsonwebtoken';
import type { TarsNotificationRoute } from './notification';

const BASE_URL = 'http://tars.test';
const SECRET = 'notification-secret';

const reply = (status: number, body: unknown): Response =>
  ({ status, ok: status >= 200 && status < 300, json: async () => body }) as Response;

const routeOf = (method: TarsNotificationRoute['method'], path: string): TarsNotificationRoute => {
  const route = TARS_NOTIFICATION_ROUTES.find((r) => r.method === method && r.path === path);
  if (!route) {
    throw new Error(`no route ${method} ${path}`);
  }
  return route;
};

let fetchSpy: jest.SpyInstance;

beforeEach(() => {
  process.env.TARS_AUTH_URL = BASE_URL;
  process.env.TARS_JWT_SECRET = SECRET;
  fetchSpy = jest
    .spyOn(global, 'fetch')
    .mockResolvedValue(reply(200, { success: true, data: { ok: 1 }, message: '已新增' }));
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.TARS_AUTH_URL;
  delete process.env.TARS_JWT_SECRET;
});

const lastCall = (): { url: string; init: RequestInit } => {
  const calls = fetchSpy.mock.calls;
  const [url, init] = calls[calls.length - 1] as [string, RequestInit];
  return { url, init };
};

describe('relayTarsNotification', () => {
  it('calls pwc_tars as the acting admin and returns its data and message', async () => {
    const result = await relayTarsNotification(routeOf('post', '/rules'), {
      tarsId: 'admin-1',
      body: { name: 'HR' },
    });

    expect(result).toEqual({ data: { ok: 1 }, message: '已新增' });
    const { url, init } = lastCall();
    expect(url).toBe(`${BASE_URL}/api/notification/rules`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ name: 'HR' });
    const token = String((init.headers as Record<string, string>).Authorization).replace(
      'Bearer ',
      '',
    );
    const payload = jwt.verify(token, SECRET, { algorithms: ['HS256'] }) as JwtPayload;
    expect(payload.user_id).toBe('admin-1');
  });

  it('encodes path parameters so an id cannot reach another endpoint', async () => {
    await relayTarsNotification(routeOf('delete', '/channels/teams/:id'), {
      tarsId: 'admin-1',
      params: { id: '../rules/x' },
    });

    const { url, init } = lastCall();
    expect(url).toBe(`${BASE_URL}/api/notification/channels/teams/..%2Frules%2Fx`);
    expect(init.method).toBe('DELETE');
    expect(init.body).toBeUndefined();
  });

  it('forwards only the list filters pwc_tars reads', async () => {
    await relayTarsNotification(routeOf('get', '/logs'), {
      tarsId: 'admin-1',
      query: { status: 'failed', is_test: 'false', page: '2', user_id: 'someone', keyword: '' },
    });

    const url = new URL(lastCall().url);
    expect(url.pathname).toBe('/api/notification/logs');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      status: 'failed',
      is_test: 'false',
      page: '2',
    });
  });

  it('gives the remote tests a longer wait than ordinary calls', () => {
    const slow = TARS_NOTIFICATION_ROUTES.filter((route) => route.slow).map((route) => route.path);
    expect(slow).toEqual([
      '/channels/email/test',
      '/channels/teams/:id/test',
      '/templates/:id/test',
    ]);
    expect(TARS_NOTIFICATION_SLOW_TIMEOUT_MS).toBeGreaterThan(120_000);
  });

  it('relays pwc_tars validation errors with their own wording', async () => {
    fetchSpy.mockResolvedValue(
      reply(409, { success: false, message: '還有 1 條通知規則使用這個 Teams 目的地（HR）' }),
    );

    const error = await relayTarsNotification(routeOf('delete', '/channels/teams/:id'), {
      tarsId: 'admin-1',
      params: { id: 't-1' },
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(TarsRequestError);
    expect(tarsErrorReply(error, 'fallback')).toEqual({
      status: 409,
      error: '還有 1 條通知規則使用這個 Teams 目的地（HR）',
    });
  });

  it("saves an event's own template, keeping the event code inside the path", async () => {
    const content = { subject: '主旨', title: '標題', facts: [] };
    await relayTarsNotification(routeOf('put', '/events/:code/template'), {
      tarsId: 'admin-1',
      params: { code: 'kb_schedule.finished' },
      body: { content },
    });

    const { url, init } = lastCall();
    expect(url).toBe(`${BASE_URL}/api/notification/events/kb_schedule.finished/template`);
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ content });
  });

  it('relays the field a template check names, so the editor can mark it', async () => {
    fetchSpy.mockResolvedValue(
      reply(400, { success: false, message: '請填寫標題', field: 'facts.2.value' }),
    );

    const error = await relayTarsNotification(routeOf('post', '/events/:code/template/preview'), {
      tarsId: 'admin-1',
      params: { code: 'ad_sync.finished' },
      body: { content: {} },
    }).catch((caught: unknown) => caught);

    expect(tarsErrorReply(error, 'fallback')).toEqual({
      status: 400,
      error: '請填寫標題',
      field: 'facts.2.value',
    });
  });
});

describe('relayTarsScheduleNotification', () => {
  it("reads a schedule's rule as the acting user", async () => {
    const result = await relayTarsScheduleNotification('get', {
      tarsId: 'manager-1',
      scheduleId: 's-1',
    });

    expect(result).toEqual({ data: { ok: 1 }, message: '已新增' });
    const { url, init } = lastCall();
    expect(url).toBe(`${BASE_URL}/api/notification/schedules/s-1`);
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    const token = String((init.headers as Record<string, string>).Authorization).replace(
      'Bearer ',
      '',
    );
    expect((jwt.verify(token, SECRET, { algorithms: ['HS256'] }) as JwtPayload).user_id).toBe(
      'manager-1',
    );
  });

  it('saves with the body pwc_tars validates and keeps the id inside the path', async () => {
    await relayTarsScheduleNotification('put', {
      tarsId: 'manager-1',
      scheduleId: '../rules/x',
      body: { is_enabled: false },
    });

    const { url, init } = lastCall();
    expect(url).toBe(`${BASE_URL}/api/notification/schedules/..%2Frules%2Fx`);
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ is_enabled: false });
  });

  it("relays a refusal with pwc_tars's wording", async () => {
    fetchSpy.mockResolvedValue(
      reply(403, { success: false, message: '沒有權限設定這個排程的通知' }),
    );

    const error = await relayTarsScheduleNotification('get', {
      tarsId: 'staff-1',
      scheduleId: 's-1',
    }).catch((caught: unknown) => caught);

    expect(tarsErrorReply(error, 'fallback')).toEqual({
      status: 403,
      error: '沒有權限設定這個排程的通知',
    });
  });
});

describe('relayTarsScheduleNotificationOptions', () => {
  it('reads the settings for a schedule not created yet by its knowledge base', async () => {
    const result = await relayTarsScheduleNotificationOptions({
      tarsId: 'manager-1',
      knowledgeBaseId: 'kb 1&x=2',
    });

    expect(result).toEqual({ data: { ok: 1 }, message: '已新增' });
    const { url, init } = lastCall();
    const sent = new URL(url);
    expect(`${sent.origin}${sent.pathname}`).toBe(`${BASE_URL}/api/notification/schedules/options`);
    expect(Object.fromEntries(sent.searchParams)).toEqual({ knowledge_base_id: 'kb 1&x=2' });
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    const token = String((init.headers as Record<string, string>).Authorization).replace(
      'Bearer ',
      '',
    );
    expect((jwt.verify(token, SECRET, { algorithms: ['HS256'] }) as JwtPayload).user_id).toBe(
      'manager-1',
    );
  });

  it("relays a refusal with pwc_tars's wording", async () => {
    fetchSpy.mockResolvedValue(
      reply(403, { success: false, message: '沒有權限設定這個知識庫的排程通知' }),
    );

    const error = await relayTarsScheduleNotificationOptions({
      tarsId: 'staff-1',
      knowledgeBaseId: 'kb-1',
    }).catch((caught: unknown) => caught);

    expect(tarsErrorReply(error, 'fallback')).toEqual({
      status: 403,
      error: '沒有權限設定這個知識庫的排程通知',
    });
  });
});
