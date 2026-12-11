import { Providers } from '@librechat/agents';
import { FileSources } from 'librechat-data-provider';
import type { FileWindowContext, WindowedFile } from './windows';
import type { ServerRequest } from '~/types';
import { resolveMessageFileWindow, scopedFileWindows } from './windows';
import { isTextFallbackCandidate } from './encode/fallback';
import { extractFileContext } from './context';

/** One token per character keeps the arithmetic in these cases exact. */
const charTokens = (text: string) => text.length;

const longFiles = { enabled: true, contextRatio: 0.5 };

const requestWith = (fileConfig: Record<string, unknown> = {}): ServerRequest =>
  ({
    body: {},
    config: {
      fileConfig: { endpoints: { vLLM: { supportsFileParts: false } }, longFiles, ...fileConfig },
    },
  }) as unknown as ServerRequest;

const textFile = (filename: string, text = 'body') => ({
  filename,
  text,
  type: 'text/plain',
  source: FileSources.text,
});

const pdfFile = (filename: string): WindowedFile => ({
  filename,
  type: 'application/pdf',
  source: FileSources.local,
});

const contextWith = (overrides: Partial<FileWindowContext> = {}): FileWindowContext => ({
  req: requestWith(),
  provider: Providers.OPENAI,
  endpoint: 'vLLM',
  readers: [{ id: 'primary', maxContextTokens: 1200 }],
  attachmentsByAgentId: new Map(),
  deliveryPathOf: () => undefined,
  ...overrides,
});

describe('resolveMessageFileWindow', () => {
  it('gives a message with only text files the whole window', () => {
    expect(resolveMessageFileWindow(contextWith(), { files: [textFile('a.txt')] })).toBe(1200);
  });

  it('takes the smallest window among the agents reading the shared history', () => {
    const context = contextWith({
      readers: [
        { id: 'primary', maxContextTokens: 1200 },
        { id: 'added', maxContextTokens: 600 },
      ],
    });
    expect(resolveMessageFileWindow(context, { files: [textFile('a.txt')] })).toBe(600);
  });

  it("halves the window when the reader's own File Context also takes a share", () => {
    const context = contextWith({
      attachmentsByAgentId: new Map([['primary', [textFile('own.txt')]]]),
    });
    expect(resolveMessageFileWindow(context, { files: [textFile('a.txt')] })).toBe(600);
  });

  it('splits three ways with documents sent as text and the agent File Context', () => {
    const context = contextWith({
      attachmentsByAgentId: { primary: [textFile('own.txt')] },
    });
    const files = [textFile('a.txt'), pdfFile('b.pdf')];
    expect(resolveMessageFileWindow(context, { files })).toBe(400);
  });

  it('does not count documents where the endpoint takes file parts', () => {
    const context = contextWith({ endpoint: 'openAI' });
    const files = [textFile('a.txt'), pdfFile('b.pdf')];
    expect(resolveMessageFileWindow(context, { files })).toBe(1200);
  });

  it("counts a message's loaded attachments over its stored refs, which carry no text", () => {
    const context = contextWith({
      attachmentsByMessageId: new Map([['loaded', [textFile('a.txt'), pdfFile('b.pdf')]]]),
    });
    const refs = [{ filename: 'a.txt', source: FileSources.text, type: 'text/plain' }];
    expect(resolveMessageFileWindow(context, { messageId: 'loaded', files: refs })).toBe(600);
    expect(
      resolveMessageFileWindow(context, { messageId: 'other', files: [pdfFile('c.pdf')] }),
    ).toBe(1200);
  });

  it('ignores files delivered nowhere, media, missing entries and empty text', () => {
    const context = contextWith({
      attachmentsByAgentId: new Map([['primary', [textFile('own.txt')]]]),
      deliveryPathOf: (file) => (file.filename === 'skipped.txt' ? 'none' : undefined),
    });
    const files = [
      textFile('skipped.txt'),
      textFile('empty.txt', ''),
      { filename: 'photo.png', type: 'image/png', source: FileSources.local },
      null,
    ];
    expect(resolveMessageFileWindow(context, { files })).toBe(1200);
  });

  it('is undefined when no reader has a usable window', () => {
    const context = contextWith({
      readers: [{ id: 'a', maxContextTokens: Number.NaN }, { id: 'b', maxContextTokens: 0 }, {}],
    });
    expect(resolveMessageFileWindow(context, { files: [textFile('a.txt')] })).toBeUndefined();
  });

  it.each([undefined, null, requestWith({ longFiles: { enabled: false } })])(
    'returns undefined without inspecting files when longFiles is inactive (%p)',
    (req) => {
      const deliveryPathOf = jest.fn();
      const context = contextWith({ req, deliveryPathOf });
      expect(resolveMessageFileWindow(context, { files: [textFile('a.txt')] })).toBeUndefined();
      expect(deliveryPathOf).not.toHaveBeenCalled();
    },
  );
});

describe('scopedFileWindows', () => {
  type AgentEndpoint = { endpoint: string; contextTokens?: number };

  it("shares a reader's window with the message and leaves other agents' whole", () => {
    const primary: AgentEndpoint = { endpoint: 'vLLM', contextTokens: 1200 };
    const child: AgentEndpoint = { endpoint: 'vLLM', contextTokens: 900 };
    const bare: AgentEndpoint = { endpoint: 'vLLM', contextTokens: 300 };
    const unknown: AgentEndpoint = { endpoint: 'vLLM', contextTokens: undefined };
    const context = contextWith({
      attachmentsByAgentId: new Map([
        ['primary', [textFile('own.txt')]],
        ['child', [textFile('child.txt')]],
        ['unknown', [textFile('unknown.txt')]],
      ]),
    });

    const windows = scopedFileWindows(
      context,
      { files: [textFile('a.txt'), pdfFile('b.pdf')] },
      new Map([
        ['primary', primary],
        ['child', child],
        ['bare', bare],
        ['unknown', unknown],
      ]),
    );

    expect(windows.get('primary')).toEqual({ endpoint: 'vLLM', contextTokens: 400 });
    expect(windows.get('child')).toEqual({ endpoint: 'vLLM', contextTokens: 900 });
    expect(windows.get('bare')).toBe(bare);
    expect(windows.get('unknown')).toBe(unknown);
  });

  it('keeps the whole window when the message carries no attachment text', () => {
    const context = contextWith({
      attachmentsByAgentId: new Map([['primary', [textFile('own.txt')]]]),
    });
    const windows = scopedFileWindows(
      context,
      { files: [] },
      new Map([['primary', { contextTokens: 1200 }]]),
    );
    expect(windows.get('primary')?.contextTokens).toBe(1200);
  });

  it.each([undefined, null, requestWith({ longFiles: { enabled: false } })])(
    'leaves endpoints unchanged without inspecting files when longFiles is inactive (%p)',
    (req) => {
      const primary: AgentEndpoint = { endpoint: 'vLLM', contextTokens: 1200 };
      const deliveryPathOf = jest.fn();
      const context = contextWith({
        req,
        deliveryPathOf,
        attachmentsByAgentId: new Map([['primary', [textFile('own.txt')]]]),
      });
      const windows = scopedFileWindows(
        context,
        { files: [textFile('a.txt')] },
        new Map([['primary', primary]]),
      );
      expect(windows.get('primary')).toBe(primary);
      expect(deliveryPathOf).not.toHaveBeenCalled();
    },
  );
});

describe('window split invariant', () => {
  const messages: Array<[string, WindowedFile[]]> = [
    ['no files', []],
    ['text', [textFile('a.txt')]],
    ['document', [pdfFile('b.pdf')]],
    ['text and document', [textFile('a.txt'), pdfFile('b.pdf')]],
  ];
  const ownTextCases: Array<[boolean, boolean]> = [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ];

  it.each(messages)("keeps every reader's unprunable parts within its window (%s)", (_, files) => {
    for (const [primaryOwn, addedOwn] of ownTextCases) {
      const readers = [
        { id: 'primary', maxContextTokens: 1200 },
        { id: 'added', maxContextTokens: 700 },
      ];
      const attachmentsByAgentId = new Map<string, WindowedFile[]>([
        ['primary', primaryOwn ? [textFile('p.txt')] : []],
        ['added', addedOwn ? [textFile('q.txt')] : []],
      ]);
      const context = contextWith({ readers, attachmentsByAgentId });
      const messageWindow = resolveMessageFileWindow(context, { files }) ?? 0;
      const scoped = scopedFileWindows(
        context,
        { files },
        new Map(
          readers.map(({ id, maxContextTokens }) => [id, { contextTokens: maxContextTokens }]),
        ),
      );
      const messageParts =
        Number(files.some((file) => file.source === FileSources.text)) +
        Number(files.some((file) => file.type === 'application/pdf'));

      for (const { id, maxContextTokens } of readers) {
        const own = attachmentsByAgentId.get(id)?.length ? (scoped.get(id)?.contextTokens ?? 0) : 0;
        expect(messageParts * messageWindow + own).toBeLessThanOrEqual(maxContextTokens + 1e-9);
      }
    }
  });

  it('fits the message and the agent File Context together into one budget', async () => {
    const req = requestWith({ fileTokenLimit: 10_000 });
    const own = textFile('own.txt', 'o'.repeat(1000));
    const message = { messageId: 'current', files: [textFile('a.txt', 'a'.repeat(1000))] };
    const context = contextWith({
      req,
      readers: [{ id: 'primary', maxContextTokens: 400 }],
      attachmentsByAgentId: new Map([['primary', [own]]]),
    });

    const messageText = await extractFileContext({
      attachments: message.files,
      req,
      tokenCountFn: charTokens,
      contextTokens: resolveMessageFileWindow(context, message),
    });
    const ownText = await extractFileContext({
      attachments: [own],
      req,
      tokenCountFn: charTokens,
      contextTokens: scopedFileWindows(
        context,
        message,
        new Map([['primary', { contextTokens: 400 }]]),
      ).get('primary')?.contextTokens,
    });

    const keptOf = (text?: string) => Number(/only the first (\d+) of/.exec(text ?? '')?.[1]);
    expect(messageText).toContain('[Truncated: "a.txt"');
    expect(ownText).toContain('[Truncated: "own.txt"');
    expect(keptOf(messageText)).toBeLessThanOrEqual(100);
    expect(keptOf(ownText)).toBeLessThanOrEqual(100);
    expect(keptOf(messageText) + keptOf(ownText)).toBeLessThanOrEqual(200);
  });
});

describe('isTextFallbackCandidate', () => {
  it('takes a readable document the turn sends to the provider', () => {
    expect(isTextFallbackCandidate(pdfFile('b.pdf'), 'provider')).toBe(true);
    expect(isTextFallbackCandidate(pdfFile('b.pdf'), undefined)).toBe(true);
  });

  it('leaves out text delivery, files delivered nowhere, media and unreadable types', () => {
    expect(isTextFallbackCandidate(pdfFile('b.pdf'), 'text')).toBe(false);
    expect(isTextFallbackCandidate(pdfFile('b.pdf'), 'none')).toBe(false);
    expect(isTextFallbackCandidate(textFile('a.txt'), undefined)).toBe(false);
    expect(
      isTextFallbackCandidate({ type: 'video/mp4', source: FileSources.local }, undefined),
    ).toBe(false);
    expect(
      isTextFallbackCandidate(
        { type: 'application/octet-stream', source: FileSources.local },
        undefined,
      ),
    ).toBe(false);
  });
});
