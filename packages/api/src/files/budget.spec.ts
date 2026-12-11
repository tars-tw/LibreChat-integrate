import { logger } from '@librechat/data-schemas';
import { FileSources } from 'librechat-data-provider';
import type { FiltersConfig } from 'librechat-data-provider';
import type { ServerRequest } from '~/types';
import {
  fitTextsToBudget,
  presliceForTokens,
  hasFileTextContext,
  isLongFilesEnabled,
  allocateTokenBudget,
  smallestContextWindow,
  resolveFileTextBudget,
  formatTruncationRange,
  formatTruncationNotice,
} from './budget';
import { assertAgentAttachmentLimits } from '~/agents/attachments';
import { extractFileContext } from './context';

/** One token per character keeps the arithmetic in these cases exact. */
const charTokens = (text: string) => text.length;

const longFiles = { enabled: true, contextRatio: 0.5 };

const requestWith = (fileConfig: Record<string, unknown>): ServerRequest =>
  ({ body: {}, config: { fileConfig } }) as unknown as ServerRequest;

const textFile = (filename: string, text: string) => ({
  filename,
  text,
  source: FileSources.text,
});

describe('resolveFileTextBudget', () => {
  it('stays off without longFiles or a known context window', () => {
    expect(
      resolveFileTextBudget({ fileConfig: {}, tokenLimit: 100, contextTokens: 1000 }),
    ).toBeUndefined();
    expect(
      resolveFileTextBudget({ fileConfig: { longFiles }, tokenLimit: 100, contextTokens: 0 }),
    ).toBeUndefined();
    expect(
      resolveFileTextBudget({ fileConfig: { longFiles }, tokenLimit: 100, contextTokens: null }),
    ).toBeUndefined();
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1000])(
    'stays off for an unusable context window (%p)',
    (contextTokens) => {
      expect(
        resolveFileTextBudget({ fileConfig: { longFiles }, tokenLimit: 100, contextTokens }),
      ).toBeUndefined();
    },
  );

  it('rounds a fractional share down and never grants less than one token', () => {
    expect(
      resolveFileTextBudget({ fileConfig: { longFiles }, tokenLimit: 0, contextTokens: 1000 / 3 }),
    ).toEqual({ totalTokens: 166, perFileTokens: 166 });
    expect(
      resolveFileTextBudget({ fileConfig: { longFiles }, tokenLimit: 0, contextTokens: 1 }),
    ).toEqual({ totalTokens: 1, perFileTokens: 1 });
  });

  it('takes contextRatio of the window and caps each file at fileTokenLimit', () => {
    expect(
      resolveFileTextBudget({ fileConfig: { longFiles }, tokenLimit: 100, contextTokens: 1000 }),
    ).toEqual({ totalTokens: 500, perFileTokens: 100 });
    expect(
      resolveFileTextBudget({
        fileConfig: { longFiles },
        tokenLimit: 100_000,
        contextTokens: 1000,
      }),
    ).toEqual({ totalTokens: 500, perFileTokens: 500 });
  });

  it('treats a zero fileTokenLimit as no per-file limit', () => {
    expect(
      resolveFileTextBudget({ fileConfig: { longFiles }, tokenLimit: 0, contextTokens: 1000 }),
    ).toEqual({ totalTokens: 500, perFileTokens: 500 });
  });

  it('defaults the ratio when only enabled is set', () => {
    expect(
      resolveFileTextBudget({
        fileConfig: { longFiles: { enabled: true } },
        tokenLimit: undefined,
        contextTokens: 1000,
      }),
    ).toEqual({ totalTokens: 500, perFileTokens: 500 });
  });

  it.each([Number.NaN, 0, -0.5, 1.5, Number.POSITIVE_INFINITY])(
    'falls back to the default ratio when contextRatio is invalid (%p)',
    (contextRatio) => {
      expect(
        resolveFileTextBudget({
          fileConfig: { longFiles: { enabled: true, contextRatio } },
          tokenLimit: Number.NaN,
          contextTokens: 1000,
        }),
      ).toEqual({ totalTokens: 500, perFileTokens: 500 });
    },
  );

  it('treats missing fileConfig as disabled', () => {
    expect(isLongFilesEnabled(undefined)).toBe(false);
    expect(isLongFilesEnabled(null)).toBe(false);
  });
});

describe('smallestContextWindow', () => {
  it('picks the smallest usable window and skips unknown or unusable ones', () => {
    expect(smallestContextWindow([1200, undefined, null, 0, Number.NaN, 700, Infinity])).toBe(700);
  });

  it('is undefined when no window is usable', () => {
    expect(smallestContextWindow([])).toBeUndefined();
    expect(smallestContextWindow([undefined, 0, -5, Number.NaN])).toBeUndefined();
  });
});

describe('presliceForTokens', () => {
  it('keeps eight characters per token and leaves a shorter text whole', () => {
    expect(presliceForTokens('x'.repeat(100), 4)).toHaveLength(32);
    expect(presliceForTokens('short', 4)).toBe('short');
    expect(presliceForTokens('anything', 0)).toBe('');
    expect(presliceForTokens('anything', -2)).toBe('');
    expect(presliceForTokens('anything', Number.NaN)).toBe('');
    expect(presliceForTokens('anything', Number.POSITIVE_INFINITY)).toBe('');
  });
});

describe('hasFileTextContext', () => {
  const sources = [undefined, FileSources.text, FileSources.local, FileSources.vectordb];
  const deliveryPaths = [undefined, 'text', 'none', 'provider'];
  const texts = [undefined, '', 'body'];
  const files = sources.flatMap((source) =>
    deliveryPaths.flatMap((llmDeliveryPath) =>
      texts.map((text) => ({ filename: 'f.txt', source, llmDeliveryPath, text })),
    ),
  );

  it.each(files)(
    'picks the same files as the per-file loop of extractFileContext (%p)',
    async (file) => {
      const legacy = await extractFileContext({
        attachments: [file],
        req: requestWith({ fileTokenLimit: 1000 }),
        tokenCountFn: charTokens,
      });
      expect(hasFileTextContext(file)).toBe(legacy !== undefined);
    },
  );
});

describe('allocateTokenBudget', () => {
  it('keeps small files whole and splits what they leave among the larger ones', () => {
    expect(allocateTokenBudget([10, 1000, 1000], 210, 1000)).toEqual([10, 100, 100]);
  });

  it('never grants a file more than it needs or the per-file maximum', () => {
    expect(allocateTokenBudget([30, 40], 1000, 35)).toEqual([30, 35]);
  });

  it('grants nothing from an empty budget', () => {
    expect(allocateTokenBudget([5, 5], 0, 10)).toEqual([0, 0]);
  });

  it('keeps every file within the total when files outnumber the budget', () => {
    const limits = allocateTokenBudget([50, 50, 50], 2, 50);
    expect(limits.reduce((sum, limit) => sum + limit, 0)).toBeLessThanOrEqual(2);
  });

  it('treats a negative size as needing nothing', () => {
    expect(allocateTokenBudget([-5, 20], 10, 50)).toEqual([0, 10]);
  });

  it('clamps non-finite or negative budget bounds without poisoning other files', () => {
    expect(allocateTokenBudget([Number.NaN, 20], 10, 50)).toEqual([0, 10]);
    expect(allocateTokenBudget([Number.POSITIVE_INFINITY, 4], 10, 8)).toEqual([6, 4]);
    expect(allocateTokenBudget([10, 20], 15, -5)).toEqual([0, 0]);
    expect(allocateTokenBudget([10, 20], 15, Number.NaN)).toEqual([0, 0]);
    expect(allocateTokenBudget([10, 20], Number.NaN, 50)).toEqual([0, 0]);
    expect(allocateTokenBudget([10, 20], Number.POSITIVE_INFINITY, 50)).toEqual([0, 0]);
  });
});

describe('formatTruncationRange', () => {
  it('names the kept and dropped character ranges', () => {
    expect(formatTruncationRange(19, 100)).toBe(
      'kept chars [0, 19) of 100, dropped [19, 100) (81 chars; 19.0% kept)',
    );
  });

  it('reports an empty text without dividing by zero', () => {
    expect(formatTruncationRange(0, 0)).toBe(
      'kept chars [0, 0) of 0, dropped [0, 0) (0 chars; 0.0% kept)',
    );
  });
});

describe('fitTextsToBudget', () => {
  it('logs the truncated range of each cut file and nothing for a whole one', async () => {
    const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    try {
      await fitTextsToBudget(
        [
          { filename: 'short.txt', text: 'abc' },
          { filename: 'long.txt', text: 'x'.repeat(100) },
        ],
        { totalTokens: 23, perFileTokens: 50 },
        charTokens,
      );

      expect(infoSpy.mock.calls.map(([msg]) => String(msg))).toEqual([
        `[fitTextsToBudget] Truncated "long.txt": ${formatTruncationRange(19, 100)}; token share 20 of 23`,
      ]);
    } finally {
      infoSpy.mockRestore();
    }
  });

  it('logs a cut file by file_id, not its name, under a file content policy', async () => {
    const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    const filters = {
      files: { pii: { fields: ['extracted_text'], uninspectable: 'block' } },
    } as FiltersConfig;
    try {
      const context = await extractFileContext({
        attachments: [{ ...textFile('PRIVATE-report.txt', 'p'.repeat(100)), file_id: 'file-7' }],
        req: {
          body: {},
          config: { filters, fileConfig: { longFiles } },
        } as unknown as ServerRequest,
        tokenCountFn: charTokens,
        contextTokens: 40,
      });

      const logs = infoSpy.mock.calls.map(([msg]) => String(msg));
      expect(context).toContain('[Truncated:');
      expect(logs).toEqual([
        expect.stringContaining('[fitTextsToBudget] Truncated file_id=file-7:'),
      ]);
      expect(logs.join('\n')).not.toContain('PRIVATE');
    } finally {
      infoSpy.mockRestore();
    }
  });

  it('cuts the longer file to its share and says so in its text', async () => {
    const fitted = await fitTextsToBudget(
      [
        { filename: 'short.txt', text: 'abc' },
        { filename: 'long.txt', text: 'x'.repeat(100) },
      ],
      { totalTokens: 23, perFileTokens: 50 },
      charTokens,
    );

    expect(fitted[0]).toEqual({ filename: 'short.txt', text: 'abc', truncated: false });
    expect(fitted[1].truncated).toBe(true);
    expect(fitted[1].text.startsWith('x'.repeat(19))).toBe(true);
    expect(fitted[1].text).toContain(formatTruncationNotice('long.txt', 19, 100).trim());
  });

  it('marks a file cut before tokenizing even when the kept part fits', async () => {
    const [fitted] = await fitTextsToBudget(
      [{ filename: 'huge.txt', text: 'y'.repeat(1000) }],
      { totalTokens: 10, perFileTokens: 10 },
      () => 1,
    );

    expect(fitted.truncated).toBe(true);
    expect(fitted.text.startsWith('y'.repeat(80))).toBe(true);
    expect(fitted.text).toContain('only the first 80 of 1000 characters');
  });

  it('names a file without a filename and leaves only the notice when its share is zero', async () => {
    const fitted = await fitTextsToBudget(
      [
        { filename: null, text: 'z'.repeat(50) },
        { filename: 'b.txt', text: 'z'.repeat(50) },
      ],
      { totalTokens: 1, perFileTokens: 1 },
      charTokens,
    );

    expect(fitted[0].filename).toBe('document');
    expect(fitted.every(({ truncated }) => truncated)).toBe(true);
    expect(fitted.some(({ text }) => text.startsWith('\n\n[Truncated:'))).toBe(true);
  });
});

describe('extractFileContext with fileConfig.longFiles', () => {
  it('fits the message files into the share of the context window', async () => {
    const context = await extractFileContext({
      attachments: [textFile('a.txt', 'a'.repeat(400)), textFile('b.txt', 'b'.repeat(400))],
      req: requestWith({ fileTokenLimit: 1000, longFiles }),
      tokenCountFn: charTokens,
      contextTokens: 400,
    });

    expect(context).toBeDefined();
    expect(context).toContain('# "a.txt"');
    expect(context).toContain('# "b.txt"');
    expect(context).toContain('only the first');
    expect(context!.length).toBeLessThan(800);
  });

  it('produces the same text as the per-file limit when nothing is cut', async () => {
    const attachments = [textFile('a.txt', 'alpha'), textFile('b.txt', 'beta')];
    const budgeted = await extractFileContext({
      attachments,
      req: requestWith({ fileTokenLimit: 1000, longFiles }),
      tokenCountFn: charTokens,
      contextTokens: 10_000,
    });
    const legacy = await extractFileContext({
      attachments,
      req: requestWith({ fileTokenLimit: 1000 }),
      tokenCountFn: charTokens,
    });

    expect(budgeted).toBe(legacy);
  });

  it('keeps the per-file limit alone when the context window is unknown', async () => {
    const context = await extractFileContext({
      attachments: [textFile('a.txt', 'a'.repeat(50))],
      req: requestWith({ fileTokenLimit: 1000, longFiles }),
      tokenCountFn: charTokens,
    });

    expect(context).toContain('a'.repeat(50));
    expect(context).not.toContain('Truncated');
  });

  it('leaves out files routed away from the prompt', async () => {
    const context = await extractFileContext({
      attachments: [{ ...textFile('sheet.csv', 'a,b'), llmDeliveryPath: 'none' }],
      req: requestWith({ fileTokenLimit: 1000, longFiles }),
      tokenCountFn: charTokens,
      contextTokens: 1000,
    });

    expect(context).toBeUndefined();
  });
});

describe('assertAgentAttachmentLimits with fileConfig.longFiles', () => {
  const files = [
    { file_id: 'a', text: 'a'.repeat(30), bytes: 30 },
    { file_id: 'b', text: 'b'.repeat(30), bytes: 30 },
  ];

  it('refuses a turn over fileContextCharLimit while longFiles is off', () => {
    expect(() =>
      assertAgentAttachmentLimits({ attachments: files, fileConfig: { fileContextCharLimit: 10 } }),
    ).toThrow(expect.objectContaining({ limitType: 'extracted_text' }));
  });

  it('admits the turn when longFiles fits the text to the model instead', () => {
    expect(() =>
      assertAgentAttachmentLimits({
        attachments: files,
        fileConfig: { fileContextCharLimit: 10, longFiles },
      }),
    ).not.toThrow();
  });

  it('still refuses a turn over the byte limit', () => {
    expect(() =>
      assertAgentAttachmentLimits({
        attachments: files,
        fileConfig: { fileContextSizeLimit: 0.00001, longFiles },
      }),
    ).toThrow(expect.objectContaining({ limitType: 'bytes' }));
  });
});
