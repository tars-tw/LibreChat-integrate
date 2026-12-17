import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { MCPLinkSettings } from './links';
import { createMCPLinkFetcher, findMCPFileLinks } from './links';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const workbook = Buffer.from('PK\u0003\u0004 workbook bytes');

const settings = (overrides: Partial<MCPLinkSettings> = {}): MCPLinkSettings => ({
  enabled: true,
  allowedDomains: [],
  allowedAddresses: [],
  maxLinks: 5,
  ...overrides,
});

describe('findMCPFileLinks', () => {
  it('finds nothing while turned off', () => {
    const text = 'Download: https://reports.example.com/r.xlsx';
    expect(findMCPFileLinks([text], settings({ enabled: false }))).toEqual([]);
    expect(findMCPFileLinks([text], undefined)).toEqual([]);
  });

  it('takes every http(s) link from prose, markdown and JSON, each once', () => {
    const texts = [
      '已產生 [下載 Excel 檔案](https://reports.example.com/dl?id=7&t=a).',
      JSON.stringify({
        download_url: 'https://reports.example.com/dl?id=7&t=a',
        other: 'http://files.example.net/x.xlsx',
        local: 'ftp://files.example.net/y.xlsx',
      }),
    ];
    expect(findMCPFileLinks(texts, settings())).toEqual([
      'https://reports.example.com/dl?id=7&t=a',
      'http://files.example.net/x.xlsx',
    ]);
  });

  it('keeps to the listed hosts when allowedDomains names any', () => {
    const texts = [
      'https://reports.example.com/dl?id=7 https://evil.example.net/x.xlsx, see https://reports.example.com/help.',
    ];
    expect(findMCPFileLinks(texts, settings({ allowedDomains: ['reports.example.com'] }))).toEqual([
      'https://reports.example.com/dl?id=7',
      'https://reports.example.com/help',
    ]);
  });

  it('matches wildcard hosts and stops at maxLinks', () => {
    const text = [1, 2, 3].map((n) => `https://a${n}.example.com/f${n}.pdf`).join(' ');
    expect(
      findMCPFileLinks([text], settings({ allowedDomains: ['*.example.com'], maxLinks: 2 })),
    ).toEqual(['https://a1.example.com/f1.pdf', 'https://a2.example.com/f2.pdf']);
  });
});

describe('createMCPLinkFetcher (against a real local server)', () => {
  let server: http.Server;
  let base: string;
  let local: MCPLinkSettings;
  const requests: http.IncomingHttpHeaders[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      requests.push(req.headers);
      const url = req.url ?? '';
      if (url === '/report') {
        res.writeHead(200, {
          'content-type': XLSX,
          'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent('管理報表 W46.xlsx')}`,
        });
        res.end(workbook);
      } else if (url === '/plain.pdf') {
        res.writeHead(200, { 'content-type': 'application/pdf' });
        res.end('%PDF-1.4');
      } else if (url === '/page') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<html>login</html>');
      } else if (url === '/api') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"ok":true}');
      } else if (url === '/export.json') {
        res.writeHead(200, {
          'content-type': 'application/json',
          'content-disposition': 'attachment; filename="export.json"',
        });
        res.end('{"rows":[]}');
      } else if (url === '/hop') {
        res.writeHead(302, { location: '/report' });
        res.end();
      } else if (url === '/away') {
        res.writeHead(302, { location: 'https://evil.example.net/steal' });
        res.end();
      } else if (url === '/loop') {
        res.writeHead(302, { location: '/loop' });
        res.end();
      } else if (url === '/chart.png') {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end('png');
      } else if (url === '/scan.png') {
        res.writeHead(200, { 'content-type': 'image/png', 'content-disposition': 'attachment' });
        res.end('png');
      } else if (url === '/big') {
        res.writeHead(200, { 'content-type': 'application/zip' });
        res.end(Buffer.alloc(2048));
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    base = `http://127.0.0.1:${port}`;
    local = settings({ allowedAddresses: [`127.0.0.1:${port}`] });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const fetchLink = (url: string, overrides: Partial<MCPLinkSettings> = {}, maxBytes = 1024) =>
    createMCPLinkFetcher({ ...local, ...overrides })(url, { maxBytes, timeoutMs: 5000 });

  it('downloads a file under the name the server gives it, sending none of the user’s headers', async () => {
    requests.length = 0;
    const result = await fetchLink(`${base}/report`);
    expect(result).toEqual({
      ok: true,
      file: { filename: '管理報表 W46.xlsx', mimeType: XLSX, buffer: workbook },
    });
    expect(requests[0].cookie).toBeUndefined();
    expect(requests[0].authorization).toBeUndefined();
  });

  it('names a file without Content-Disposition after the URL', async () => {
    const result = await fetchLink(`${base}/plain.pdf`);
    expect(result.ok && result.file.filename).toBe('plain.pdf');
  });

  it('leaves a web page or an API reply as a link, but takes JSON sent as an attachment', async () => {
    expect(await fetchLink(`${base}/page`)).toEqual({ ok: false, error: { code: 'not_a_file' } });
    expect(await fetchLink(`${base}/api`)).toEqual({ ok: false, error: { code: 'not_a_file' } });
    const exported = await fetchLink(`${base}/export.json`);
    expect(exported.ok && exported.file.filename).toBe('export.json');
  });

  it('leaves a picture the reply can show as a link, unless it is sent as an attachment', async () => {
    expect(await fetchLink(`${base}/chart.png`)).toEqual({
      ok: false,
      error: { code: 'not_a_file' },
    });
    const scan = await fetchLink(`${base}/scan.png`);
    expect(scan.ok && scan.file.filename).toBe('scan.png');
  });

  it('follows redirects, and refuses one that leaves the listed hosts', async () => {
    const followed = await fetchLink(`${base}/hop`);
    expect(followed.ok && followed.file.filename).toBe('管理報表 W46.xlsx');
    expect(await fetchLink(`${base}/away`, { allowedDomains: ['127.0.0.1'] })).toEqual({
      ok: false,
      error: { code: 'not_allowed' },
    });
    expect(await fetchLink(`${base}/loop`)).toEqual({ ok: false, error: { code: 'redirect' } });
  });

  it('refuses a private address the operator did not exempt, whatever the host list', async () => {
    expect(await fetchLink(`${base}/report`, { allowedAddresses: [] })).toEqual({
      ok: false,
      error: { code: 'not_allowed' },
    });
    expect(await fetchLink(`${base}/report`, { allowedDomains: ['reports.example.com'] })).toEqual({
      ok: false,
      error: { code: 'not_allowed' },
    });
  });

  it('stops at the byte cap and reports an HTTP error', async () => {
    expect(await fetchLink(`${base}/big`, {}, 1024)).toEqual({
      ok: false,
      error: { code: 'too_large', bytes: 2048 },
    });
    expect(await fetchLink(`${base}/missing`)).toEqual({
      ok: false,
      error: { code: 'http_error', status: 404 },
    });
  });
});
