import { logger } from '@librechat/data-schemas';
import {
  isValidWorkflowOutputFilePath,
  createWorkflowOutputFileFetcher,
  resolveWorkflowOutputFileFetcher,
} from './outputs';

const FLOW_ID = '11111111-2222-4333-8444-555555555555';
const VALID_SIG = 'abcdefghijklmnopqrstuvwxyz0123456789_-ABCD';
const VALID_PATH = `/api/v1/tars/output-files/${FLOW_ID}/100%25%20%E5%A0%B1%E8%A1%A8%20%282%29.csv?exp=1800000000&sig=${VALID_SIG}`;

function streamResponse(
  chunks: Uint8Array[],
  { status = 200, headers = {} }: { status?: number; headers?: Record<string, string> } = {},
): { response: Response; cancelled: () => boolean } {
  let wasCancelled = false;
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(chunks[index++]);
      } else {
        controller.close();
      }
    },
    cancel() {
      wasCancelled = true;
    },
  });
  return {
    response: new Response(body, { status, headers }),
    cancelled: () => wasCancelled,
  };
}

describe('isValidWorkflowOutputFilePath', () => {
  it('accepts signed single-segment paths under /api/v1/tars/output-files/<uuid>/', () => {
    expect(isValidWorkflowOutputFilePath(VALID_PATH)).toBe(true);
    expect(
      isValidWorkflowOutputFilePath(
        `/api/v1/tars/output-files/${FLOW_ID}/report.pdf?exp=1700000000&sig=${VALID_SIG}`,
      ),
    ).toBe(true);
  });

  it.each([
    ['full URL', `http://evil.example${VALID_PATH}`],
    ['wrong prefix', `/api/v1/files/${FLOW_ID}/report.pdf?exp=1700000000&sig=${VALID_SIG}`],
    [
      'non-uuid flow id',
      `/api/v1/tars/output-files/not-a-uuid/report.pdf?exp=1700000000&sig=${VALID_SIG}`,
    ],
    [
      'dot-dot traversal',
      `/api/v1/tars/output-files/${FLOW_ID}/..%2fsecret.txt?exp=1700000000&sig=${VALID_SIG}`,
    ],
    [
      'encoded backslash',
      `/api/v1/tars/output-files/${FLOW_ID}/a%5cb.txt?exp=1700000000&sig=${VALID_SIG}`,
    ],
    ['hidden dotfile', `/api/v1/tars/output-files/${FLOW_ID}/.env?exp=1700000000&sig=${VALID_SIG}`],
    [
      'encoded dotfile',
      `/api/v1/tars/output-files/${FLOW_ID}/%2eenv?exp=1700000000&sig=${VALID_SIG}`,
    ],
    [
      'control char',
      `/api/v1/tars/output-files/${FLOW_ID}/a%00b.txt?exp=1700000000&sig=${VALID_SIG}`,
    ],
    [
      'bad percent encoding',
      `/api/v1/tars/output-files/${FLOW_ID}/%zz.txt?exp=1700000000&sig=${VALID_SIG}`,
    ],
    ['extra query parameter', `${VALID_PATH}&extra=1`],
    ['fragment', `${VALID_PATH}#frag`],
    ['zero expiry', `/api/v1/tars/output-files/${FLOW_ID}/a.txt?exp=0&sig=${VALID_SIG}`],
    ['short signature', `/api/v1/tars/output-files/${FLOW_ID}/a.txt?exp=1700000000&sig=short`],
  ])('rejects %s', (_label, candidate) => {
    expect(isValidWorkflowOutputFilePath(candidate)).toBe(false);
  });
});

describe('createWorkflowOutputFileFetcher', () => {
  it('downloads from the pinned origin with system x-api-key, manual redirect, and call correlation', async () => {
    const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    const { response } = streamResponse([Buffer.from('a,b\n'), Buffer.from('1,2\n')], {
      headers: { 'content-length': '8' },
    });
    const fetchImpl = jest.fn(async () => response) as unknown as typeof fetch;
    const download = createWorkflowOutputFileFetcher({
      origin: 'http://langflow:7860/',
      apiKey: 'sys-key-123',
      fetchImpl,
    });

    try {
      const result = await download(VALID_PATH, {
        maxBytes: 1024,
        timeoutMs: 5000,
        call: 'call_42',
      });

      expect(result).toEqual({ ok: true, buffer: Buffer.from('a,b\n1,2\n') });
      expect(fetchImpl).toHaveBeenCalledWith(
        `http://langflow:7860${VALID_PATH}&c=call_42`,
        expect.objectContaining({
          method: 'GET',
          headers: { 'x-api-key': 'sys-key-123' },
          redirect: 'manual',
        }),
      );
      expect(infoSpy).toHaveBeenCalledWith(
        expect.stringMatching(
          new RegExp(
            `^\\[langflow/outputs\\] call=call_42 flow=${FLOW_ID} file=100% 報表 \\(2\\)\\.csv downloaded bytes=8 ms=\\d+$`,
          ),
        ),
      );
      const logged = infoSpy.mock.calls.map((args) => String(args[0])).join('\n');
      expect(logged).not.toContain(VALID_SIG);
      expect(logged).not.toContain('sys-key-123');
    } finally {
      infoSpy.mockRestore();
    }
  });

  it('refuses invalid paths without calling fetch', async () => {
    const fetchImpl = jest.fn() as unknown as typeof fetch;
    const download = createWorkflowOutputFileFetcher({
      origin: 'http://langflow:7860',
      apiKey: 'sys-key',
      fetchImpl,
    });

    const result = await download('https://evil.example/file.bin', {
      maxBytes: 1024,
      timeoutMs: 5000,
    });

    expect(result).toEqual({ ok: false, error: { code: 'invalid_path' } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('refuses redirects and cancels the response body', async () => {
    const { response, cancelled } = streamResponse([Buffer.from('redirect')], {
      status: 302,
      headers: { location: 'http://169.254.169.254/latest/meta-data/' },
    });
    const fetchImpl = jest.fn(async () => response) as unknown as typeof fetch;
    const download = createWorkflowOutputFileFetcher({
      origin: 'http://langflow:7860',
      apiKey: 'sys-key',
      fetchImpl,
    });

    const result = await download(VALID_PATH, { maxBytes: 1024, timeoutMs: 5000 });

    expect(result).toEqual({ ok: false, error: { code: 'redirect', status: 302 } });
    expect(cancelled()).toBe(true);
  });

  it('returns http_error for non-2xx responses', async () => {
    const { response, cancelled } = streamResponse([Buffer.from('denied')], { status: 403 });
    const fetchImpl = jest.fn(async () => response) as unknown as typeof fetch;
    const download = createWorkflowOutputFileFetcher({
      origin: 'http://langflow:7860',
      apiKey: 'sys-key',
      fetchImpl,
    });

    const result = await download(VALID_PATH, { maxBytes: 1024, timeoutMs: 5000 });

    expect(result).toEqual({ ok: false, error: { code: 'http_error', status: 403 } });
    expect(cancelled()).toBe(true);
  });

  it('rejects oversized Content-Length before streaming the body', async () => {
    const { response, cancelled } = streamResponse([Buffer.from('1234567890')], {
      headers: { 'content-length': '99999' },
    });
    const fetchImpl = jest.fn(async () => response) as unknown as typeof fetch;
    const download = createWorkflowOutputFileFetcher({
      origin: 'http://langflow:7860',
      apiKey: 'sys-key',
      fetchImpl,
    });

    const result = await download(VALID_PATH, { maxBytes: 100, timeoutMs: 5000 });

    expect(result).toEqual({ ok: false, error: { code: 'too_large', bytes: 99999 } });
    expect(cancelled()).toBe(true);
  });

  it('aborts streaming mid-download when actual bytes exceed maxBytes without Content-Length', async () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const { response, cancelled } = streamResponse([
      Buffer.alloc(60, 1),
      Buffer.alloc(60, 2),
      Buffer.alloc(60, 3),
    ]);
    const fetchImpl = jest.fn(async () => response) as unknown as typeof fetch;
    const download = createWorkflowOutputFileFetcher({
      origin: 'http://langflow:7860',
      apiKey: 'sys-key',
      fetchImpl,
    });

    try {
      const result = await download(VALID_PATH, {
        maxBytes: 100,
        timeoutMs: 5000,
        call: 'call_big',
      });

      expect(result).toEqual({ ok: false, error: { code: 'too_large', bytes: 120 } });
      expect(cancelled()).toBe(true);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringMatching(
          new RegExp(
            `^\\[langflow/outputs\\] call=call_big flow=${FLOW_ID} file=100% 報表 \\(2\\)\\.csv refused \\(too_large\\) bytes=120 limit=100 ms=\\d+$`,
          ),
        ),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('maps network errors and caller aborts to typed errors', async () => {
    const fetchImpl = jest.fn(async (_url: string, init?: RequestInit) => {
      if (init?.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    const download = createWorkflowOutputFileFetcher({
      origin: 'http://langflow:7860',
      apiKey: 'sys-key',
      fetchImpl,
    });

    const netErr = await download(VALID_PATH, { maxBytes: 100, timeoutMs: 5000 });
    expect(netErr).toEqual({ ok: false, error: { code: 'network' } });

    const controller = new AbortController();
    controller.abort();
    const aborted = await download(VALID_PATH, {
      maxBytes: 100,
      timeoutMs: 5000,
      signal: controller.signal,
    });
    expect(aborted).toEqual({ ok: false, error: { code: 'aborted' } });
  });
});

describe('createWorkflowOutputFileFetcher — slow and broken downloads', () => {
  const fetcher = (fetchImpl: typeof fetch) =>
    createWorkflowOutputFileFetcher({ origin: 'http://langflow:7860', apiKey: 'key', fetchImpl });

  it('times out while waiting for the response', async () => {
    const fetchImpl = ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })) as unknown as typeof fetch;

    await expect(fetcher(fetchImpl)(VALID_PATH, { maxBytes: 100, timeoutMs: 20 })).resolves.toEqual(
      { ok: false, error: { code: 'timeout' } },
    );
  });

  it('times out when the body stalls after the headers', async () => {
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(Buffer.from('partial'));
          init?.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));
        },
      });
      return new Response(body);
    }) as unknown as typeof fetch;

    await expect(fetcher(fetchImpl)(VALID_PATH, { maxBytes: 100, timeoutMs: 20 })).resolves.toEqual(
      { ok: false, error: { code: 'timeout' } },
    );
  });

  it('never returns a partial file when the connection drops mid-download', async () => {
    let sent = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent) {
          controller.error(new Error('socket hang up'));
          return;
        }
        sent = true;
        controller.enqueue(Buffer.from('partial'));
      },
    });
    const fetchImpl = (async () => new Response(body)) as unknown as typeof fetch;

    await expect(
      fetcher(fetchImpl)(VALID_PATH, { maxBytes: 100, timeoutMs: 5000 }),
    ).resolves.toEqual({ ok: false, error: { code: 'network' } });
  });
});

describe('resolveWorkflowOutputFileFetcher', () => {
  it('returns undefined when origin or apiKey is missing and a fetcher when both are set', () => {
    expect(resolveWorkflowOutputFileFetcher(null, 'key')).toBeUndefined();
    expect(resolveWorkflowOutputFileFetcher('http://langflow:7860', undefined)).toBeUndefined();
    expect(resolveWorkflowOutputFileFetcher('   ', 'key')).toBeUndefined();
    expect(resolveWorkflowOutputFileFetcher('http://langflow:7860', 'sys-key')).toBeDefined();
  });
});
