import http from 'http';
import express from 'express';
import request from 'supertest';
import { Readable } from 'stream';
import { logger } from '@librechat/data-schemas';
import type { AddressInfo } from 'net';
import type { TarsDownloadableFile } from './route';
import {
  sendTarsFileStream,
  tarsMcpFileMaxBytes,
  createTarsFileHandler,
  tarsWorkflowServeOptions,
  tarsAttachmentDisposition,
} from './route';
import { signTarsFileRefs, signTarsDataFileRefs } from './sign';

const CSV = 'region,amount\nnorth,10\n';

const stored: Record<string, TarsDownloadableFile & { user: string }> = {
  'sheet-1': { file_id: 'sheet-1', filename: '銷售 Q3.csv', user: 'user-1' },
  'doc-1': { file_id: 'doc-1', filename: 'notes.pdf', user: 'user-1' },
  'book-1': { file_id: 'book-1', filename: '業績.xlsx', bytes: 2048, user: 'user-1' },
  'book-2': { file_id: 'book-2', filename: '舊報表.xls', bytes: 4096, user: 'user-1' },
};

const findFile = jest.fn(async (fileId: string, userId: string) => {
  const file = stored[fileId];
  return file && file.user === userId ? file : null;
});
const openStream = jest.fn(async () => Readable.from([CSV]));

const app = express();
app.get('/api/tars/files/:fileId', createTarsFileHandler({ findFile, openStream }));

const workflowConfig = { spreadsheets: true, spreadsheetMaxBytes: 3000 };
const workflowApp = express();
workflowApp.get(
  '/api/tars/files/:fileId',
  createTarsFileHandler({
    findFile,
    openStream,
    workflowOptions: () => tarsWorkflowServeOptions(workflowConfig),
  }),
);

const workflowPathFor = (fileId: string, now?: number) =>
  `${signTarsFileRefs([{ id: fileId, filename: 'x' }], 'user-1', 'workflow', now)[0].path}&c=call_7`;

const pathFor = (fileId: string, userId = 'user-1') =>
  signTarsDataFileRefs([{ id: fileId, filename: 'x.csv' }], userId)[0].path;

beforeEach(() => {
  process.env.TARS_AUTH_URL = 'http://tars.test';
  process.env.JWT_SECRET = 'route-test-secret';
  jest.clearAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('createTarsFileHandler', () => {
  it("streams the owner's spreadsheet for a valid reference", async () => {
    const res = await request(app).get(pathFor('sheet-1'));

    expect(res.status).toBe(200);
    expect(Buffer.from(res.body).toString('utf8')).toBe(CSV);
    expect(res.headers['content-type']).toBe('application/octet-stream');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-disposition']).toContain(encodeURIComponent('銷售 Q3.csv'));
    expect(findFile).toHaveBeenCalledWith('sheet-1', 'user-1');
  });

  it('refuses a tampered or unsigned reference before any lookup', async () => {
    const tampered = pathFor('sheet-1').replace('u=user-1', 'u=user-2');
    expect((await request(app).get(tampered)).status).toBe(403);
    expect((await request(app).get('/api/tars/files/sheet-1')).status).toBe(403);
    expect(findFile).not.toHaveBeenCalled();
  });

  it("does not serve another user's file or a non-spreadsheet", async () => {
    expect((await request(app).get(pathFor('sheet-1', 'user-2'))).status).toBe(404);
    expect((await request(app).get(pathFor('doc-1'))).status).toBe(404);
    expect(openStream).not.toHaveBeenCalled();
  });

  it('serves a document to a workflow reference, never to a spreadsheet one', async () => {
    const workflowPath = signTarsFileRefs(
      [{ id: 'doc-1', filename: 'notes.pdf' }],
      'user-1',
      'workflow',
    )[0].path;

    expect((await request(app).get(workflowPath)).status).toBe(200);
    expect((await request(app).get(workflowPath.replace('&s=workflow', ''))).status).toBe(403);
    expect((await request(app).get(`${pathFor('doc-1')}&s=workflow`)).status).toBe(403);
    expect((await request(app).get(`${pathFor('sheet-1')}&s=other`)).status).toBe(403);
  });

  it('serves Excel workbooks to a flow only when spreadsheets are enabled', async () => {
    expect((await request(workflowApp).get(workflowPathFor('book-1'))).status).toBe(200);
    expect((await request(app).get(workflowPathFor('book-1'))).status).toBe(404);
  });

  it('refuses a workbook over the size limit with 413', async () => {
    expect((await request(workflowApp).get(workflowPathFor('book-2'))).status).toBe(413);
    expect(openStream).not.toHaveBeenCalled();
  });

  it('logs each refusal with its reason and the call, and each download', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const info = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    const expired = workflowPathFor('book-1', Date.now() - 60 * 60 * 1000);

    expect((await request(workflowApp).get(expired)).status).toBe(403);
    expect((await request(workflowApp).get(workflowPathFor('book-2'))).status).toBe(413);
    expect((await request(workflowApp).get(workflowPathFor('book-1'))).status).toBe(200);

    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /call=call_7 file=book-1 user=user-1 scope=workflow refused \(403 expired\)/,
      ),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('refused (413 too_large) name=舊報表.xls bytes=4096 limit=3000'),
    );
    expect(info).toHaveBeenCalledWith(
      expect.stringMatching(/call=call_7 file=book-1 .*served name=業績\.xlsx bytes=2048 ms=\d+/),
    );
  });

  it('logs missing or zero exp as invalid_signature rather than expired', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);

    expect(
      (await request(workflowApp).get('/api/tars/files/book-1?u=user-1&sig=bad&s=workflow')).status,
    ).toBe(403);
    expect(
      (await request(workflowApp).get('/api/tars/files/book-1?u=user-1&exp=0&sig=bad&s=workflow'))
        .status,
    ).toBe(403);

    expect(warn).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('refused (403 invalid_signature)'),
    );
    expect(warn).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('refused (403 invalid_signature)'),
    );
  });

  it('keeps stored filenames with newlines on a single log line and tags stream errors with call', async () => {
    const info = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    const error = jest.spyOn(logger, 'error').mockImplementation(() => logger);
    findFile.mockResolvedValueOnce({
      file_id: 'book-1',
      filename: 'bad\r\nname.xlsx',
      bytes: 100,
      user: 'user-1',
    });

    expect((await request(workflowApp).get(workflowPathFor('book-1'))).status).toBe(200);
    const line = String(info.mock.calls[0][0]);
    expect(line).toContain('name=bad name.xlsx');
    expect(line).not.toMatch(/[\r\n]/);

    const failing = new Readable({
      read() {
        this.destroy(new Error('boom'));
      },
    });
    openStream.mockResolvedValueOnce(failing);
    expect((await request(workflowApp).get(workflowPathFor('book-1'))).status).toBe(500);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('call=call_7 file=book-1'),
      expect.any(Error),
    );
  });

  it('answers 500 and logs no download when storage cannot open the file', async () => {
    const error = jest.spyOn(logger, 'error').mockImplementation(() => logger);
    const info = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    openStream.mockRejectedValueOnce(new Error('storage offline'));

    expect((await request(workflowApp).get(workflowPathFor('book-1'))).status).toBe(500);

    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('call=call_7 file=book-1'),
      expect.any(Error),
    );
    expect(info).not.toHaveBeenCalledWith(expect.stringContaining('served'));
  });

  it('logs a call id it cannot trust as "-"', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const path = workflowPathFor('book-2').replace('c=call_7', `c=${encodeURIComponent('x y\n')}`);

    expect((await request(workflowApp).get(path)).status).toBe(413);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('call=- file=book-2'));
  });

  it('never echoes unsigned request values it cannot trust into the log', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const forged = `/api/tars/files/${encodeURIComponent('x\nFAKE served')}?u=${encodeURIComponent(
      'u\nFAKE',
    )}&s=${encodeURIComponent('s\nFAKE')}&sig=x&exp=1`;

    expect((await request(workflowApp).get(forged)).status).toBe(403);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toContain('file=- user=- scope=- refused (403 invalid_scope)');
    expect(line).not.toContain('FAKE');
  });

  it('keeps the workflow size limit off the pwc_tars data references', async () => {
    const dataPath = signTarsDataFileRefs([{ id: 'book-2', filename: 'x.xls' }], 'user-1')[0].path;

    expect((await request(workflowApp).get(dataPath)).status).toBe(200);
  });

  it('enforces spreadsheetMaxBytes at the exact boundary and leaves csv or unknown bytes allowed', async () => {
    findFile.mockResolvedValueOnce({
      file_id: 'book-1',
      filename: 'exact.xlsx',
      bytes: 3000,
      user: 'user-1',
    });
    expect((await request(workflowApp).get(workflowPathFor('book-1'))).status).toBe(200);

    findFile.mockResolvedValueOnce({
      file_id: 'book-1',
      filename: 'over.xlsx',
      bytes: 3001,
      user: 'user-1',
    });
    expect((await request(workflowApp).get(workflowPathFor('book-1'))).status).toBe(413);

    findFile.mockResolvedValueOnce({
      file_id: 'book-1',
      filename: 'unknown.xlsx',
      user: 'user-1',
    });
    expect((await request(workflowApp).get(workflowPathFor('book-1'))).status).toBe(200);

    findFile.mockResolvedValueOnce({
      file_id: 'sheet-1',
      filename: 'large.csv',
      bytes: 99999,
      user: 'user-1',
    });
    expect((await request(workflowApp).get(workflowPathFor('sheet-1'))).status).toBe(200);
  });

  it('logs a forged past exp with a bad signature as invalid_signature, and logs 404 reasons', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);

    expect(
      (await request(workflowApp).get('/api/tars/files/book-1?u=user-1&exp=1&sig=bad&s=workflow'))
        .status,
    ).toBe(403);
    expect((await request(workflowApp).get(workflowPathFor('missing'))).status).toBe(404);
    expect((await request(app).get(workflowPathFor('book-1'))).status).toBe(404);

    expect(warn).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('refused (403 invalid_signature)'),
    );
    expect(warn).toHaveBeenNthCalledWith(2, expect.stringContaining('refused (404 not_found)'));
    expect(warn).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('refused (404 type_not_allowed)'),
    );
  });

  it('serves a document to a plugin reference, and a spreadsheet to none of them', async () => {
    const sign = (id: string, filename: string) =>
      signTarsFileRefs([{ id, filename }], 'user-1', 'plugin')[0].path;

    expect((await request(app).get(sign('doc-1', 'notes.pdf'))).status).toBe(200);
    expect((await request(app).get(sign('sheet-1', 'sheet.xlsx'))).status).toBe(404);
    expect(
      (await request(app).get(sign('doc-1', 'notes.pdf').replace('s=plugin', 's=workflow'))).status,
    ).toBe(403);
  });

  it('is absent when TARS is not configured', async () => {
    delete process.env.TARS_AUTH_URL;
    expect((await request(app).get(pathFor('sheet-1'))).status).toBe(404);
  });
});

describe("an MCP tool's file field", () => {
  const mcpPathFor = (fileId: string) =>
    signTarsFileRefs([{ id: fileId, filename: 'x' }], 'user-1', 'mcp')[0].path;
  const files: Record<string, TarsDownloadableFile> = {
    's4p-1': { file_id: 's4p-1', filename: 'cable.s4p', bytes: 100 },
    'big-1': { file_id: 'big-1', filename: 'big.pdf', bytes: 101 },
    'text-1': { file_id: 'text-1', filename: 'old.pdf', bytes: 10, source: 'text' },
  };
  const mcpApp = express();
  mcpApp.get(
    '/api/tars/files/:fileId',
    createTarsFileHandler({
      findFile: async (fileId) => files[fileId] ?? null,
      openStream,
      mcpMaxBytes: () => 100,
    }),
  );

  it('takes any type up to the configured size', async () => {
    expect((await request(mcpApp).get(mcpPathFor('s4p-1'))).status).toBe(200);
    expect((await request(mcpApp).get(mcpPathFor('big-1'))).status).toBe(413);
  });

  it('refuses an old upload whose original was never stored', async () => {
    expect((await request(mcpApp).get(mcpPathFor('text-1'))).status).toBe(404);
    expect(openStream).not.toHaveBeenCalled();
  });

  it('keeps its reference apart from the spreadsheet and workflow ones', async () => {
    const path = mcpPathFor('s4p-1');

    expect((await request(mcpApp).get(path.replace('&s=mcp', ''))).status).toBe(403);
    expect((await request(mcpApp).get(path.replace('&s=mcp', '&s=workflow'))).status).toBe(403);
  });

  it('reads the limit from tars.mcpFileInputs, 100MB by default', () => {
    expect(tarsMcpFileMaxBytes(undefined)).toBe(100 * 1024 * 1024);
    expect(tarsMcpFileMaxBytes({ maxBytes: 5 })).toBe(5);
  });
});

describe('tarsWorkflowServeOptions', () => {
  it('fills what librechat.yaml leaves out with the schema defaults', () => {
    const defaults = { spreadsheets: true, spreadsheetMaxBytes: 15 * 1024 * 1024 };

    expect(tarsWorkflowServeOptions(undefined)).toEqual(defaults);
    expect(tarsWorkflowServeOptions(null)).toEqual(defaults);
    expect(tarsWorkflowServeOptions({ spreadsheets: false, maxFiles: 3 })).toEqual({
      ...defaults,
      spreadsheets: false,
    });
  });

  it('keeps the size limit and spreadsheets default when keys are present but undefined', () => {
    const empty = { spreadsheets: false, spreadsheetMaxBytes: undefined };

    expect(tarsWorkflowServeOptions(empty)).toEqual({
      spreadsheets: false,
      spreadsheetMaxBytes: 15 * 1024 * 1024,
    });
    expect(tarsWorkflowServeOptions({ spreadsheets: undefined })).toEqual({
      spreadsheets: true,
      spreadsheetMaxBytes: 15 * 1024 * 1024,
    });
  });
});

describe('sendTarsFileStream', () => {
  it('closes the storage stream when the download is cancelled mid-way', async () => {
    const stream = new Readable({ read() {} });
    stream.push('first chunk');
    const server = http.createServer((_req, res) => {
      sendTarsFileStream(res as never, stream, 'big.bin', '[test]');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const closed = new Promise<boolean>((resolve) => {
      stream.on('close', () => resolve(true));
      setTimeout(() => resolve(false), 2_000).unref();
    });

    const client = http.get({ host: '127.0.0.1', port, path: '/' }, (res) => {
      res.once('data', () => client.destroy());
    });
    client.on('error', () => undefined);
    const wasClosed = await closed;
    stream.destroy();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));

    expect(wasClosed).toBe(true);
  });
});

describe('tarsAttachmentDisposition', () => {
  it('names the download by its file, or by a placeholder when the name cannot be sent', () => {
    expect(tarsAttachmentDisposition('銷售 Q3.csv')).toBe(
      `attachment; filename*=UTF-8''${encodeURIComponent('銷售 Q3.csv')}`,
    );
    expect(tarsAttachmentDisposition('broken\uD800.csv')).toBe(
      "attachment; filename*=UTF-8''download",
    );
    expect(tarsAttachmentDisposition(undefined)).toBe("attachment; filename*=UTF-8''download");
    expect(tarsAttachmentDisposition(42)).toBe("attachment; filename*=UTF-8''download");
  });
});
