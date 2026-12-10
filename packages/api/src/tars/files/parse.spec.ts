jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import { tarsConfigSchema } from 'librechat-data-provider';
import type { TTarsDocumentParsingConfig } from 'librechat-data-provider';
import type { TarsDocumentParseBody, TarsDocumentParseData, TarsPdfReaderDeps } from './parse';
import type { ServerRequest } from '~/types';
import { createTarsPdfReader, tarsPdfReaderOf, clearTarsDocumentParseCache } from './parse';

const DEFAULTS: TTarsDocumentParsingConfig = tarsConfigSchema.parse({}).documentParsing;
const PDF = Buffer.from('%PDF-1.7 a scanned invoice');

const answer = (overrides: Partial<TarsDocumentParseData> = {}): TarsDocumentParseData => ({
  text: '發票號碼：WW82662299\n',
  pages: [{ page: 1, route: 'vision', chars: 20 }],
  model_name: 'Qwen3.6-35B-A3B',
  tokens: { prompt: 1500, completion: 60 },
  ...overrides,
});

function setup(overrides: Partial<TarsPdfReaderDeps> = {}) {
  const sent: TarsDocumentParseBody[] = [];
  const parse = jest.fn(async (body: TarsDocumentParseBody) => {
    sent.push(body);
    return answer();
  });
  const onUsage = jest.fn();
  const read = createTarsPdfReader({
    config: { ...DEFAULTS, enabled: true },
    resolveModel: async () => 'Qwen3.6-35B-A3B',
    parse,
    onUsage,
    ...overrides,
  });
  return { read, sent, parse, onUsage };
}

describe('createTarsPdfReader', () => {
  beforeEach(() => clearTarsDocumentParseCache());

  it('sends the PDF, the model and the page limit, and reports the tokens the reading spent', async () => {
    const { read, sent, onUsage } = setup();

    expect(await read(PDF, 'invoice.pdf')).toBe('發票號碼：WW82662299\n');
    expect(sent).toEqual([
      {
        file_base64: PDF.toString('base64'),
        filename: 'invoice.pdf',
        model_name: 'Qwen3.6-35B-A3B',
        max_vision_pages: DEFAULTS.maxVisionPages,
      },
    ]);
    expect(onUsage).toHaveBeenCalledWith('Qwen3.6-35B-A3B', {
      input_tokens: 1500,
      output_tokens: 60,
    });
  });

  it('leaves the model and the page limit to pwc_tars when neither is set', async () => {
    const { read, sent } = setup({
      config: { ...DEFAULTS, enabled: true, maxVisionPages: 0 },
      resolveModel: async () => undefined,
    });

    await read(PDF, 'invoice.pdf');

    expect(sent[0]).toEqual({ file_base64: PDF.toString('base64'), filename: 'invoice.pdf' });
  });

  it('answers nothing, so the text layer is read here, when pwc_tars fails or finds no text', async () => {
    const failing = setup({
      parse: jest.fn(async () => {
        throw new Error('pwc_tars is down');
      }),
    });
    const empty = setup({ parse: jest.fn(async () => answer({ text: ' \n', tokens: {} })) });

    expect(await failing.read(PDF, 'invoice.pdf')).toBeUndefined();
    expect(await empty.read(PDF, 'invoice.pdf')).toBeUndefined();
    expect(empty.onUsage).not.toHaveBeenCalled();
  });

  it('reuses a reading of the same file and model, so a document read each turn is sent once', async () => {
    const { read, parse, onUsage } = setup();

    await read(PDF, 'invoice.pdf');
    expect(await read(PDF, 'renamed.pdf')).toBe('發票號碼：WW82662299\n');
    await read(Buffer.from('%PDF-1.7 another file'), 'other.pdf');

    expect(parse).toHaveBeenCalledTimes(2);
    expect(onUsage).toHaveBeenCalledTimes(2);
  });

  it('reads again when the cache is off', async () => {
    const { read, parse } = setup({ config: { ...DEFAULTS, enabled: true, cacheTtlMs: 0 } });

    await read(PDF, 'invoice.pdf');
    await read(PDF, 'invoice.pdf');

    expect(parse).toHaveBeenCalledTimes(2);
  });
});

describe('tarsPdfReaderOf', () => {
  const requestWith = (documentParsing: unknown) =>
    ({
      config: { config: { tars: { documentParsing } } },
      body: { model: 'Qwen3.6-35B-A3B' },
      user: { id: 'u1', tarsId: '42' },
    }) as unknown as ServerRequest;

  afterEach(() => {
    delete process.env.TARS_AUTH_URL;
  });

  it('reads nothing elsewhere while `tars.documentParsing` is off or pwc_tars is not configured', () => {
    process.env.TARS_AUTH_URL = 'http://tars.test';
    expect(tarsPdfReaderOf(undefined)).toBeUndefined();
    expect(tarsPdfReaderOf(requestWith(undefined))).toBeUndefined();
    expect(tarsPdfReaderOf(requestWith({ enabled: false }))).toBeUndefined();

    delete process.env.TARS_AUTH_URL;
    expect(tarsPdfReaderOf(requestWith({ enabled: true }))).toBeUndefined();
  });

  it('reads PDFs through pwc_tars once it is on', () => {
    process.env.TARS_AUTH_URL = 'http://tars.test';

    expect(tarsPdfReaderOf(requestWith({ enabled: true }))).toEqual(expect.any(Function));
  });
});
