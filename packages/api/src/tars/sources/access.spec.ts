import jwt from 'jsonwebtoken';
import type { JwtPayload } from 'jsonwebtoken';
import { checkTarsDownloads, fetchTarsDownloadSettings, saveTarsDownloadSettings } from './access';
import { TarsRequestError } from '~/tars/client';

const BASE_URL = 'http://tars.test';
const SECRET = 'download-secret-download-secret-1234';

const buildResponse = (status: number, body: unknown): Response =>
  ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  }) as Response;

const envelope = (data?: unknown) => ({ success: true, data });

/** pwc_tars checks the caller manages the knowledge base, so both calls are signed as the user. */
const requestOf = (fetchMock: jest.SpyInstance) => {
  const [input, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  const url = new URL(String(input));
  const headers = init.headers as Record<string, string>;
  return {
    path: url.pathname,
    query: Object.fromEntries(url.searchParams.entries()),
    method: init.method ?? 'GET',
    body: init.body ? JSON.parse(String(init.body)) : undefined,
    actingUser: (
      jwt.verify(headers.Authorization.slice('Bearer '.length), SECRET, {
        algorithms: ['HS256'],
      }) as JwtPayload
    ).user_id,
  };
};

describe('knowledge base download settings', () => {
  const saved = { secret: process.env.TARS_JWT_SECRET, url: process.env.TARS_AUTH_URL };

  beforeEach(() => {
    process.env.TARS_JWT_SECRET = SECRET;
    process.env.TARS_AUTH_URL = BASE_URL;
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(() => {
    for (const [key, value] of [
      ['TARS_JWT_SECRET', saved.secret],
      ['TARS_AUTH_URL', saved.url],
    ] as const) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it('reads every setting of the knowledge base as the acting user', async () => {
    const settings = [
      {
        target_type: 'document',
        target_id: 'doc1',
        mode: 'specific',
        principals: [
          { principal_type: 'user', principal_id: 'u2', name: 'amy', email: null, is_active: true },
        ],
        updated_at: '2026-12-01T00:00:00Z',
        updated_by: 'u1',
      },
    ];
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, envelope({ knowledge_base_id: 'kb1', settings })));

    await expect(fetchTarsDownloadSettings('u1', 'kb1')).resolves.toEqual(settings);
    expect(requestOf(fetchMock)).toEqual({
      path: '/api/km_download/settings',
      query: { knowledge_base_id: 'kb1' },
      method: 'GET',
      body: undefined,
      actingUser: 'u1',
    });
  });

  it('reads nothing from a bare reply', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { success: true }));

    await expect(fetchTarsDownloadSettings('u1', 'kb1')).resolves.toEqual([]);
  });

  it('saves several targets in pwc_tars field names as the acting user', async () => {
    const result = {
      knowledge_base_id: 'kb1',
      target_type: 'document',
      target_ids: ['doc1', 'doc2'],
      mode: 'specific',
      user_count: 1,
      group_count: 0,
    };
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, envelope(result)));
    const principals = [{ principal_type: 'user' as const, principal_id: 'u2' }];

    await expect(
      saveTarsDownloadSettings('u1', 'kb1', {
        targetType: 'document',
        targetIds: ['doc1', 'doc2'],
        mode: 'specific',
        principals,
      }),
    ).resolves.toEqual(result);
    expect(requestOf(fetchMock)).toEqual({
      path: '/api/km_download/settings/save',
      query: {},
      method: 'POST',
      body: {
        knowledge_base_id: 'kb1',
        target_type: 'document',
        target_ids: ['doc1', 'doc2'],
        mode: 'specific',
        principals,
      },
      actingUser: 'u1',
    });
  });

  it('sends empty lists for the knowledge-base level', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, envelope({})));

    await saveTarsDownloadSettings('u1', 'kb1', { targetType: 'knowledge_base', mode: 'all' });
    expect(requestOf(fetchMock).body).toEqual({
      knowledge_base_id: 'kb1',
      target_type: 'knowledge_base',
      target_ids: [],
      mode: 'all',
      principals: [],
    });
  });

  it('relays a refusal from pwc_tars', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(403, { success: false, message: '沒有權限設定這個知識庫' }));

    await expect(
      saveTarsDownloadSettings('u1', 'kb1', { targetType: 'knowledge_base', mode: 'deny' }),
    ).rejects.toBeInstanceOf(TarsRequestError);
  });

  it('asks pwc_tars about the signed-in user without signing as anyone', async () => {
    const decisions = [
      { knowledge_base_id: 'kb1', document_id: 'd1', allowed: true, source: 'document' },
    ];
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, envelope({ documents: decisions })));

    await expect(
      checkTarsDownloads('u1', {
        general: true,
        defaultAllowed: false,
        documents: [{ knowledgeBaseId: 'kb1', documentId: 'd1' }],
      }),
    ).resolves.toEqual(decisions);
    const [input, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(String(input)).pathname).toBe('/api/km_download/check');
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(JSON.parse(String(init.body))).toEqual({
      user_id: 'u1',
      general: true,
      default_allowed: false,
      documents: [{ knowledge_base_id: 'kb1', document_id: 'd1' }],
    });
  });

  it('asks nothing for no files', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');

    await expect(
      checkTarsDownloads('u1', { general: false, defaultAllowed: true, documents: [] }),
    ).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
