jest.mock('@librechat/data-schemas', () => ({
  logger: { warn: jest.fn(), debug: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

import http from 'http';
import express from 'express';
import request from 'supertest';
import type { AddressInfo } from 'net';
import type { NextFunction, Request, Response } from 'express';
import type { TarsDocument } from '~/tars/knowledge';
import type { TarsDownloadCheckInput } from './access';
import type { TarsSourceAgent } from './permit';
import { createTarsSourceAccessHandler, createTarsSourceFileHandler } from './route';
import { tarsSourceFileUrl, TARS_SOURCE_SCOPE_CHAT } from './link';
import { invalidateTarsSourceDocumentsCache } from './files';
import { createTarsSourcePermit } from './permit';

const HR = '1ea10af6c442450eaa4775ef6717683c';
const DOCX = 'XX公司人力資源管理辦法（臺灣）.docx';
const BODY = 'docx bytes';

const documents: TarsDocument[] = [
  { id: 'd1', filename: DOCX, status: 2, file_path: `apps/static/uploads/${HR}/manual/${DOCX}` },
  {
    id: 'd2',
    filename: 'gone.pdf',
    status: 2,
    file_path: `apps/static/uploads/${HR}/manual/gone.pdf`,
  },
  { id: 'd3', filename: 'x.db', status: 2, file_path: 'apps/static/sqlite/default.db' },
];

const agents: Record<string, TarsSourceAgent<string>> = {
  agent_on: { _id: 'on', tools: ['tars_knowledge_search'], tars_source_download: true },
  agent_off: { _id: 'off', tools: ['tars_knowledge_search'], tars_source_download: false },
  agent_no_search: { _id: 'ns', tools: ['web_search'], tars_source_download: true },
};

const findAgent = jest.fn(async (id: string) => agents[id] ?? null);
const canViewAgent = jest.fn(async () => true);
const listDocuments = jest.fn(async () => documents);
/** pwc_tars's decision, stubbed at the boundary: `allowedDocs` may be downloaded, plus the default. */
let allowedDocs = new Set<string>();
const checkDownloads = jest.fn(async (_tarsId: string, input: TarsDownloadCheckInput) =>
  input.documents.map((document) => ({
    knowledge_base_id: document.knowledgeBaseId,
    document_id: document.documentId,
    allowed: allowedDocs.has(document.documentId) || input.defaultAllowed,
    source: 'default',
  })),
);

const permit = createTarsSourcePermit({ findAgent, canViewAgent, checkDownloads });

/** pwc_tars's public `/static`, serving only the one stored original. */
const served: string[] = [];
const tars = http.createServer((req, res) => {
  served.push(decodeURIComponent(req.url ?? ''));
  if (decodeURIComponent(req.url ?? '') === `/static/uploads/${HR}/manual/${DOCX}`) {
    res.end(BODY);
    return;
  }
  res.statusCode = 404;
  res.end();
});

/** Stands in for requireJwtAuth: the signed-in user rides an `x-test-user` header. */
const signedIn = (req: Request, _res: Response, next: NextFunction) => {
  const tarsId = req.header('x-test-user');
  (req as Request & { user?: object }).user = tarsId ? { id: `lc-${tarsId}`, tarsId } : undefined;
  next();
};

const app = express();
app.use(express.json());
app.use(signedIn);
app.post('/api/tars/kb-files/access', createTarsSourceAccessHandler({ permit }));
app.get(
  '/api/tars/kb-files/:scope/:knowledgeBaseId/:documentId',
  createTarsSourceFileHandler({ permit, listDocuments }),
);

const linkFor = (scope: string, documentId = 'd1') =>
  tarsSourceFileUrl({ scope, knowledgeBaseId: HR, documentId }) ?? '';

beforeAll(async () => {
  await new Promise<void>((resolve) => tars.listen(0, '127.0.0.1', resolve));
});

afterAll(async () => {
  await new Promise<void>((resolve) => tars.close(() => resolve()));
});

beforeEach(() => {
  process.env.TARS_AUTH_URL = `http://127.0.0.1:${(tars.address() as AddressInfo).port}`;
  process.env.JWT_SECRET = 'source-route-secret';
  invalidateTarsSourceDocumentsCache();
  served.length = 0;
  allowedDocs = new Set();
  jest.clearAllMocks();
});

describe('createTarsSourceFileHandler', () => {
  it('downloads the cited original for a user pwc_tars allows', async () => {
    const res = await request(app).get(linkFor('agent_on')).set('x-test-user', 'u1').buffer(true);

    expect(res.status).toBe(200);
    expect(Buffer.from(res.body).toString('utf8')).toBe(BODY);
    expect(res.headers['content-type']).toBe('application/octet-stream');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename*=UTF-8''${encodeURIComponent(DOCX)}`,
    );
    expect(checkDownloads).toHaveBeenCalledWith('u1', {
      general: false,
      defaultAllowed: true,
      documents: [{ knowledgeBaseId: HR, documentId: 'd1' }],
    });
  });

  it('refuses a tampered or unsigned link before deciding anything', async () => {
    const forged = linkFor('agent_on').replace('/d1?', '/d2?');
    expect((await request(app).get(forged).set('x-test-user', 'u1')).status).toBe(403);
    expect(
      (await request(app).get(`/api/tars/kb-files/agent_on/${HR}/d1`).set('x-test-user', 'u1'))
        .status,
    ).toBe(403);
    expect(findAgent).not.toHaveBeenCalled();
    expect(checkDownloads).not.toHaveBeenCalled();
  });

  it('opens nothing for a forwarded link the user has no right to, or without a user', async () => {
    expect((await request(app).get(linkFor('agent_off'))).status).toBe(403);
    expect((await request(app).get(linkFor('agent_off')).set('x-test-user', 'u2')).status).toBe(
      403,
    );
    expect(listDocuments).not.toHaveBeenCalled();
    expect(served).toEqual([]);
  });

  it('lets a file setting open what the switch keeps shut', async () => {
    allowedDocs = new Set(['d1']);
    expect((await request(app).get(linkFor('agent_off')).set('x-test-user', 'u1')).status).toBe(
      200,
    );
    const chat = await request(app).get(linkFor(TARS_SOURCE_SCOPE_CHAT)).set('x-test-user', 'u1');
    expect(chat.status).toBe(200);
  });

  it('closes links once the search is removed, the agent deleted or no longer usable', async () => {
    allowedDocs = new Set(['d1']);
    for (const scope of ['agent_no_search', 'agent_deleted']) {
      expect((await request(app).get(linkFor(scope)).set('x-test-user', 'u1')).status).toBe(403);
    }
    canViewAgent.mockResolvedValueOnce(false);
    expect((await request(app).get(linkFor('agent_on')).set('x-test-user', 'u1')).status).toBe(403);
    expect(served).toEqual([]);
  });

  it('serves only a document still listed, from inside its knowledge base folder', async () => {
    const get = (documentId: string) =>
      request(app).get(linkFor('agent_on', documentId)).set('x-test-user', 'u1');
    expect((await get('d9')).status).toBe(404);
    expect((await get('d3')).status).toBe(404);
    expect(served).toEqual([]);

    expect((await get('d2')).status).toBe(404);
    expect(served).toEqual([`/static/uploads/${HR}/manual/gone.pdf`]);
  });

  it('is absent when TARS is not configured', async () => {
    delete process.env.TARS_AUTH_URL;
    expect((await request(app).get(linkFor('agent_on')).set('x-test-user', 'u1')).status).toBe(404);
  });
});

describe('createTarsSourceAccessHandler', () => {
  it('lists the links the user may download now, dropping forged ones', async () => {
    allowedDocs = new Set(['d2']);
    const links = [
      linkFor('agent_on', 'd1'),
      linkFor('agent_off', 'd1'),
      linkFor('agent_off', 'd2'),
      linkFor(TARS_SOURCE_SCOPE_CHAT, 'd1'),
      linkFor('agent_on', 'd1').replace('/d1?', '/d3?'),
      'https://elsewhere.test/x',
    ];

    const res = await request(app)
      .post('/api/tars/kb-files/access')
      .set('x-test-user', 'u1')
      .send({ links });

    expect(res.status).toBe(200);
    expect(res.body.allowed).toEqual([links[0], links[2]]);
    expect(findAgent).toHaveBeenCalledTimes(2);
  });

  it('gives an unlinked or anonymous caller nothing', async () => {
    const res = await request(app)
      .post('/api/tars/kb-files/access')
      .send({ links: [linkFor('agent_on')] });

    expect(res.body).toEqual({ allowed: [] });
    expect(checkDownloads).not.toHaveBeenCalled();
  });

  it('refuses a malformed or oversized request', async () => {
    const post = (body: object) =>
      request(app).post('/api/tars/kb-files/access').set('x-test-user', 'u1').send(body);
    expect((await post({ links: 'x' })).status).toBe(400);
    expect((await post({ links: Array(201).fill(linkFor('agent_on')) })).status).toBe(400);
  });
});
