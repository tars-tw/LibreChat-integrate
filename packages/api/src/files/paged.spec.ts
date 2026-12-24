import { logger } from '@librechat/data-schemas';
import { calculateMaxToolResultChars } from '@librechat/agents';
import type { FiltersConfig } from 'librechat-data-provider';
import type { TarsAttachmentText, TarsTurnFiles } from '~/tars/files/turn';
import type { AttachmentSearch } from './paged';
import type { ServerRequest } from '~/types';
import {
  resolvePageChars,
  pageableFileIdsOf,
  pageAttachmentText,
  formatPageLog,
  formatSearchLog,
  parseQueryTerms,
  searchAttachmentText,
  formatAttachmentSearch,
  notePagedReadWindow,
  withReadAttachmentTextTool,
  createReadAttachmentTextTool,
  READ_ATTACHMENT_TEXT_TOOL_NAME,
  createRequestReadAttachmentTextTool,
  ReadAttachmentTextToolDefinition,
} from './paged';
import {
  fitTextsToBudget,
  resolveFileTextBudget,
  formatTruncationNotice,
  logPagedRead,
} from './budget';
import { extractFileContext } from './context';
import * as turn from '~/tars/files/turn';

const DOC: TarsAttachmentText = {
  fileId: 'file-1',
  filename: 'report.txt',
  text: 'abcdefghij'.repeat(300),
};

const ON = { longFiles: { enabled: true, pagedRead: true, pageChars: 1000 } };

describe('pageAttachmentText', () => {
  it('returns one page and where the next one starts', () => {
    const page = pageAttachmentText(DOC, 1000, 1000);
    expect(page).toContain(DOC.text.slice(1000, 2000));
    expect(page).toContain('[chars 1000-2000 of 3000; next offset = 2000]');
  });

  it('never splits a surrogate pair, and still reaches every character in order', () => {
    const text = `a${'𠮷'.repeat(40)}😀b`;
    for (const length of [1, 2, 3, 7]) {
      let offset = 0;
      let read = '';
      while (offset < text.length) {
        const page = pageAttachmentText({ ...DOC, text }, offset, length);
        expect(page.isWellFormed()).toBe(true);
        const [, start, end] = /\[chars (\d+)-(\d+) of/.exec(page)!.map(Number);
        expect(start).toBe(offset);
        expect(end).toBeGreaterThan(start);
        read += text.slice(start, end);
        offset = end;
      }
      expect(read).toBe(text);
    }
  });

  it('steps back to the whole character for an offset inside one, in the log too', () => {
    const rare = { ...DOC, text: '𠮷'.repeat(10) };
    expect(pageAttachmentText(rare, 3, 4)).toContain('[chars 2-6 of 20; next offset = 6]');
    expect(formatPageLog(rare, 3, 4)).toContain('read chars [2, 6) of 20; next offset 6');
  });

  it('marks the last page and an offset past the end', () => {
    expect(pageAttachmentText(DOC, 2500, 1000)).toContain('[chars 2500-3000 of 3000; end of file]');
    expect(pageAttachmentText(DOC, 3000, 1000)).toContain('offset 3000 is past its end');
  });
});

describe('withReadAttachmentTextTool', () => {
  it('equips the tool only with paging on and a readable attachment', () => {
    expect(withReadAttachmentTextTool(['web_search'], ON, 1)).toEqual([
      'web_search',
      READ_ATTACHMENT_TEXT_TOOL_NAME,
    ]);
    expect(withReadAttachmentTextTool(['web_search'], ON, 0)).toEqual(['web_search']);
    expect(
      withReadAttachmentTextTool([], { longFiles: { enabled: true, pagedRead: false } }, 1),
    ).toEqual([]);
    expect(
      withReadAttachmentTextTool([], { longFiles: { enabled: false, pagedRead: true } }, 1),
    ).toEqual([]);
  });

  it('falls back to the default page size', () => {
    expect(resolvePageChars({ longFiles: {} })).toBe(20_000);
    expect(resolvePageChars(ON)).toBe(1000);
  });

  it('narrows a page to a quarter of the agent window, never below 1000 characters', () => {
    expect(resolvePageChars({ longFiles: {} }, 32_000)).toBe(8000);
    expect(resolvePageChars({ longFiles: {} }, 200_000)).toBe(20_000);
    expect(resolvePageChars({ longFiles: {} }, 2000)).toBe(1000);
    expect(resolvePageChars({ longFiles: {} }, 0)).toBe(20_000);
    expect(resolvePageChars({ longFiles: {} }, Number.NaN)).toBe(20_000);
  });

  it('keeps a page to half of a configured maxToolResultChars', () => {
    expect(resolvePageChars({ longFiles: {} }, 200_000, 10_000)).toBe(5000);
    expect(resolvePageChars({ longFiles: {} }, undefined, 1200)).toBe(600);
    expect(resolvePageChars({ longFiles: {} }, 200_000, 1)).toBe(1);
    expect(resolvePageChars({ longFiles: {} }, 32_000, 400_000)).toBe(8000);
    expect(resolvePageChars({ longFiles: {} }, 200_000, 0)).toBe(20_000);
  });

  it('accepts a query as long as its description says, and refuses a longer one', async () => {
    const { description } = ReadAttachmentTextToolDefinition.schema.properties.query;
    const limit = Number(/at most (\d+) characters/.exec(description)?.[1]);
    const readTool = createReadAttachmentTextTool({ readAttachmentText: async () => DOC });
    await expect(
      readTool.invoke({ file_id: 'file-1', query: 'z'.repeat(limit) }),
    ).resolves.toContain('No match');
    await expect(
      readTool.invoke({ file_id: 'file-1', query: 'z'.repeat(limit + 1) }),
    ).rejects.toThrow();
  });

  /** Fails when an SDK bump lowers its cap below what a page takes. */
  it("fits a whole reply under the SDK's own tool result cap", async () => {
    const text = `needle${'x'.repeat(2994)}`.repeat(100);
    for (const contextTokens of [8000, 32_000, 200_000]) {
      const readTool = createReadAttachmentTextTool({
        readAttachmentText: async () => ({ ...DOC, text }),
        fileConfig: { longFiles: { enabled: true, pagedRead: true } },
        contextTokens,
      });
      const cap = calculateMaxToolResultChars(contextTokens);
      const page: string = await readTool.invoke({ file_id: 'file-1' });
      const search: string = await readTool.invoke({
        file_id: 'file-1',
        query: 'needle',
        context: 100_000,
      });
      expect(page.length).toBeLessThanOrEqual(cap);
      expect(search.length).toBeLessThanOrEqual(cap);
    }
  });
});

describe('createReadAttachmentTextTool', () => {
  it('reads through the turn reader and caps a call at one page', async () => {
    const reader = jest.fn(async (fileId: string) => (fileId === DOC.fileId ? DOC : null));
    const readTool = createReadAttachmentTextTool({ readAttachmentText: reader, fileConfig: ON });

    const page = await readTool.invoke({ file_id: 'file-1', offset: 500, length: 5000 });
    expect(page).toContain('[chars 500-1500 of 3000; next offset = 1500]');
    expect(reader).toHaveBeenCalledWith('file-1');
  });

  it('logs every read at info: the range, what is left, the end, and a read past it', async () => {
    const info = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    try {
      const readTool = createReadAttachmentTextTool({
        readAttachmentText: async () => DOC,
        fileConfig: ON,
      });
      await readTool.invoke({ file_id: 'file-1', offset: 500 });
      await readTool.invoke({ file_id: 'file-1', offset: 2500 });
      await readTool.invoke({ file_id: 'file-1', offset: 9000 });
      const prefix = '[read_attachment_text] file_id=file-1';
      expect(info.mock.calls.map(([line]) => line)).toEqual([
        `${prefix} read chars [500, 1500) of 3000; next offset 1500`,
        `${prefix} read chars [2500, 3000) of 3000; end of file`,
        `${prefix} offset 9000 is past the end (3000 chars)`,
      ]);
    } finally {
      info.mockRestore();
    }
  });

  it('logs a read of a file outside the turn', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    try {
      const readTool = createReadAttachmentTextTool({ readAttachmentText: async () => null });
      await readTool.invoke({ file_id: 'other', offset: 7 });
      expect(warn).toHaveBeenCalledWith(
        '[read_attachment_text] No readable text for file_id="other" offset=7',
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('answers without text for a file outside the turn', async () => {
    const readTool = createReadAttachmentTextTool({
      readAttachmentText: async () => null,
      fileConfig: ON,
    });
    await expect(readTool.invoke({ file_id: 'other', offset: 0 })).resolves.toContain(
      'No readable text for file_id "other"',
    );
  });

  it('answers instead of throwing when the reader fails', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    try {
      const readTool = createReadAttachmentTextTool({
        readAttachmentText: async () => {
          throw new Error('mongo down');
        },
        fileConfig: ON,
      });
      await expect(readTool.invoke({ file_id: 'file-1', offset: 0 })).resolves.toContain(
        'Could not read file_id "file-1"',
      );
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('file_id="file-1" offset=0'),
        expect.anything(),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('answers without a reader, as on a request with no resolved turn files', async () => {
    const readTool = createReadAttachmentTextTool({ fileConfig: ON });
    await expect(readTool.invoke({ file_id: 'file-1', offset: 0 })).resolves.toContain(
      'No readable text',
    );
  });

  it('refuses a page the file content policy blocks, and only that page', async () => {
    const secret: TarsAttachmentText = {
      ...DOC,
      text: `${'a'.repeat(1500)}TOP-SECRET-KEY${'b'.repeat(500)}`,
    };
    const filters = {
      files: {
        pii: {
          fields: ['extracted_text'],
          uninspectable: 'block',
          starterPatterns: [],
          customPatterns: [
            { id: 'secret', label: 'Secret', regex: 'TOP-SECRET-KEY', action: 'block' },
          ],
        },
      },
    } as unknown as FiltersConfig;
    const readTool = createReadAttachmentTextTool({
      readAttachmentText: async () => secret,
      fileConfig: ON,
      filters,
    });
    await expect(readTool.invoke({ file_id: 'file-1', offset: 0 })).resolves.toContain(
      '[chars 0-1000 of 2014; next offset = 1000]',
    );
    await expect(readTool.invoke({ file_id: 'file-1', offset: 1000 })).rejects.toThrow();
  });

  it('refuses a negative offset and a zero length at the schema', async () => {
    const readTool = createReadAttachmentTextTool({ readAttachmentText: async () => DOC });
    await expect(readTool.invoke({ file_id: 'file-1', offset: -1 })).rejects.toThrow();
    await expect(readTool.invoke({ file_id: 'file-1', offset: 0, length: 0 })).rejects.toThrow();
  });
});

describe('createRequestReadAttachmentTextTool', () => {
  afterEach(() => jest.restoreAllMocks());

  it("reads through the request's turn files and sizes pages to the agent's window", async () => {
    const req = { config: { fileConfig: { longFiles: { enabled: true, pagedRead: true } } } };
    jest.spyOn(turn, 'getTarsTurnFiles').mockReturnValue({
      readAttachmentText: async (id: string) => (id === DOC.fileId ? DOC : null),
    } as unknown as TarsTurnFiles);
    notePagedReadWindow(req, 'agent-1', 4000);

    const narrowed = createRequestReadAttachmentTextTool(req as ServerRequest, 'agent-1');
    const other = createRequestReadAttachmentTextTool(req as ServerRequest, 'agent-2');

    await expect(narrowed.invoke({ file_id: 'file-1', offset: 0 })).resolves.toContain(
      '[chars 0-1000 of 3000; next offset = 1000]',
    );
    await expect(other.invoke({ file_id: 'file-1', offset: 0 })).resolves.toContain(
      '[chars 0-3000 of 3000; end of file]',
    );
  });

  it("holds pages to the agent's configured maxToolResultChars", async () => {
    const req = { config: { fileConfig: { longFiles: { enabled: true, pagedRead: true } } } };
    jest.spyOn(turn, 'getTarsTurnFiles').mockReturnValue({
      readAttachmentText: async () => DOC,
    } as unknown as TarsTurnFiles);
    notePagedReadWindow(req, 'agent-1', 200_000, 2000);
    const readTool = createRequestReadAttachmentTextTool(req as ServerRequest, 'agent-1');
    const page: string = await readTool.invoke({ file_id: 'file-1' });
    expect(page).toContain('[chars 0-1000 of 3000; next offset = 1000]');
    expect(page.length).toBeLessThanOrEqual(2000);
  });

  it('ignores a window that cannot size a page', async () => {
    const req = { config: { fileConfig: ON } };
    jest.spyOn(turn, 'getTarsTurnFiles').mockReturnValue({
      readAttachmentText: async () => DOC,
    } as unknown as TarsTurnFiles);
    notePagedReadWindow(req, 'agent-1', 0);
    notePagedReadWindow(null, 'agent-1', 4000);
    notePagedReadWindow(req, '', 4000);
    const readTool = createRequestReadAttachmentTextTool(
      req as unknown as ServerRequest,
      'agent-1',
    );
    await expect(readTool.invoke({ file_id: 'file-1' })).resolves.toContain('[chars 0-1000 of');
    expect(() => createRequestReadAttachmentTextTool(undefined, 'agent-1')).not.toThrow();
  });
});

describe('searchAttachmentText', () => {
  const filler = 'x'.repeat(1000);
  const text = `${filler}Expiry Date: 2031${filler}屆滿日為四月${filler}expiry\n  date again${filler}`;

  it('splits a query on | and drops blanks and repeats', () => {
    expect(parseQueryTerms(' 到期日 | 屆滿日 || 到期日 ')).toEqual(['到期日', '屆滿日']);
    expect(parseQueryTerms(' | ')).toEqual([]);
    expect(parseQueryTerms(undefined)).toEqual([]);
  });

  it('finds any term, ignoring case and line breaks, at its real position', () => {
    const found = searchAttachmentText(text, ['expiry date', '屆滿日'], 0, 5000);
    expect(found.total).toBe(3);
    expect(found.nextOffset).toBeUndefined();
    const positions = found.excerpts.flatMap((excerpt) => excerpt.positions);
    expect(positions.map((at) => text.slice(at, at + 3))).toEqual(['Exp', '屆滿日', 'exp']);
    expect(text.slice(found.excerpts[0].start, found.excerpts[0].end)).toContain('2031');
  });

  it('keeps positions right after a character whose lower case is longer', () => {
    const shifted = `${'İ'.repeat(50)}target`;
    expect(searchAttachmentText(shifted, ['TARGET'], 0, 1000).excerpts[0].positions).toEqual([50]);
  });

  it('treats regular expression syntax as text', () => {
    expect(searchAttachmentText('a.c abc (a+)+', ['a.c'], 0, 1000).total).toBe(1);
    expect(searchAttachmentText('a.c abc (a+)+', ['(a+)+', '['], 0, 1000).total).toBe(1);
  });

  it('joins matches that share an excerpt', () => {
    const found = searchAttachmentText('key and key', ['key'], 0, 1000);
    expect(found).toMatchObject({ total: 2, shown: 2, excerpts: [{ positions: [0, 8] }] });
  });

  it('finds a term written in the other Chinese script, at its real position', () => {
    const traditional = '台灣的銀杏租約與軟體授權';
    const at = (text: string, term: string) =>
      searchAttachmentText(text, [term], 0, 1000).excerpts[0]?.positions;
    expect(at(traditional, '银杏')).toEqual([3]);
    expect(at(traditional, '台湾')).toEqual([0]);
    expect(at(traditional, '软件')).toEqual([8]);
    expect(at('台湾的银杏租约与软件授权', '銀杏租約')).toEqual([3]);
    expect(at('台湾的银杏租约与软件授权', '軟體')).toEqual([8]);
  });

  /** Spellings the converter alone does not link; each line is one word. */
  it.each([
    ['账号', '帳號'],
    ['账户', '帳戶'],
    ['身份证', '身分證'],
    ['计划书', '計畫書'],
    ['发布', '發布'],
    ['复核', '覆核'],
    ['备注', '備注'],
    ['秘书', '祕書'],
    ['汇总', '匯總'],
    ['部分', '部份'],
    ['柜台', '櫃檯'],
    ['周转金', '週轉金'],
    ['会议记录', '會議紀錄'],
    ['联络人', '連絡人'],
    ['委托书', '委託書'],
  ])('matches %s and %s either way', (simplified, taiwan) => {
    const at = (text: string, term: string) =>
      searchAttachmentText(`前文，${text}。`, [term], 0, 1000).excerpts[0]?.positions;
    expect(at(taiwan, simplified)).toEqual([3]);
    expect(at(simplified, taiwan)).toEqual([3]);
  });

  /** Two spellings that Taiwanese documents both use, which no script conversion links. */
  it.each([
    ['會議記錄', '會議紀錄'],
    ['聯絡人', '連絡人'],
    ['周轉金', '週轉金'],
    ['占用', '佔用'],
    ['委托', '委託'],
    ['啟用', '啓用'],
    ['裡面', '裏面'],
    ['污染', '汙染'],
    ['群組', '羣組'],
  ])('matches %s and %s either way within Traditional Chinese', (one, other) => {
    expect(searchAttachmentText(one, [other], 0, 1000).total).toBe(1);
    expect(searchAttachmentText(other, [one], 0, 1000).total).toBe(1);
  });

  it.each([
    ['第 3 條', '第3條'],
    ['115 年 4 月', '115年4月'],
    ['IGEF 加密', 'IGEF加密'],
    ['付款 條件', '付款條件'],
    ['𠮷 3 號', '𠮷3號'],
  ])('matches %s and %s either way, whichever has the spaces', (spaced, joined) => {
    expect(searchAttachmentText(joined, [spaced], 0, 1000).total).toBe(1);
    expect(searchAttachmentText(spaced, [joined], 0, 1000).total).toBe(1);
  });

  it('still needs the space between Latin words', () => {
    expect(searchAttachmentText('expirydate', ['expiry date'], 0, 1000).total).toBe(0);
  });

  it('takes the longest term that fits where several start together', () => {
    const [excerpt] = searchAttachmentText(
      'expiry date',
      ['expiry', 'expiry date'],
      0,
      1000,
      0,
    ).excerpts;
    expect(excerpt).toEqual({ start: 0, end: 11, positions: [0] });
  });

  it('keeps words apart that only share a character with a listed spelling', () => {
    expect(searchAttachmentText('十份報告', ['十分'], 0, 1000).total).toBe(0);
    expect(searchAttachmentText('圖畫', ['图划'], 0, 1000).total).toBe(0);
  });

  it('finds Chinese text wrapped over a line, as extracted PDF text is', () => {
    const wrapped = '契約屆滿\n日為第 3\n條所定，身\n分證與\r\n  帳號';
    const found = (term: string) => searchAttachmentText(wrapped, [term], 0, 1000);
    expect(found('屆滿日').excerpts[0].positions).toEqual([2]);
    expect(found('第3條').total).toBe(1);
    expect(found('身份证').total).toBe(1);
    expect(found('與帳號').total).toBe(1);
  });

  it('does not join Chinese text across a wider gap, nor Latin letters across any', () => {
    expect(searchAttachmentText('屆滿\n\n\n\n\n日', ['屆滿日'], 0, 1000).total).toBe(0);
    expect(searchAttachmentText('exp\niry', ['expiry'], 0, 1000).total).toBe(0);
  });

  it('never splits a surrogate pair at either end of an excerpt', () => {
    const rare = `${'𠮷'.repeat(300)}租約${'😀'.repeat(300)}租約${'𠮷'.repeat(300)}`;
    for (let context = 195; context < 205; context++) {
      for (const cap of [500, 501, 5000]) {
        const { excerpts } = searchAttachmentText(rare, ['租約'], 0, cap, context);
        for (const { start, end } of excerpts) {
          expect(rare.slice(start, end).isWellFormed()).toBe(true);
          expect(rare.slice(start, end)).toContain('租約');
        }
      }
    }
  });

  it('never splits a surrogate pair where the cap ends a merged excerpt', () => {
    const rare = `${`租約${'𠮷'.repeat(50)}`.repeat(3)}${'𠮷'.repeat(300)}`;
    for (let cap = 395; cap < 406; cap++) {
      const { excerpts } = searchAttachmentText(rare, ['租約'], 0, cap, 200);
      expect(excerpts).toHaveLength(1);
      expect(excerpts[0].positions).toEqual([0, 102, 204]);
      expect(rare.slice(excerpts[0].start, excerpts[0].end).isWellFormed()).toBe(true);
    }
  });

  it('stays fast on a long file and a query at its length limit', () => {
    const long = '本契約書之甲方與乙方同意依下列條款辦理 the quick brown fox \n'.repeat(25_000);
    const query = Array.from({ length: 100 }, (_, i) => `帳號計畫${i}`).join('|');
    const began = Date.now();
    expect(searchAttachmentText(long, parseQueryTerms(query), 0, 20_000).total).toBe(0);
    searchAttachmentText('帳'.repeat(1_000_000), [`${'帳'.repeat(499)}號`], 0, 20_000);
    searchAttachmentText('帳'.repeat(1_000_000), [`${'帳 '.repeat(249)}號`], 0, 20_000);
    expect(Date.now() - began).toBeLessThan(2000);
  });

  it('matches a passage too long for flexible matching as it is written', () => {
    const passage = '甲方應於屆滿日前通知乙方'.repeat(10);
    expect(searchAttachmentText(`前文${passage}`, [passage], 0, 1000).total).toBe(1);
  });

  it('counts a match once however many ways its term can be written', () => {
    expect(searchAttachmentText('銀杏', ['银杏', '銀杏'], 0, 1000).total).toBe(1);
  });

  it('takes as much text on each side as asked', () => {
    const at = 3000;
    const long = `${'x'.repeat(at)}needle${'y'.repeat(3000)}`;
    const range = (context?: number) => {
      const [{ start, end }] = searchAttachmentText(long, ['needle'], 0, 5000, context).excerpts;
      return [at - start, end - at - 'needle'.length];
    };
    expect(range()).toEqual([200, 200]);
    expect(range(0)).toEqual([0, 0]);
    expect(range(1500)).toEqual([1500, 1500]);
  });

  it('holds any context to the size cap, the match still inside', () => {
    const long = `${'x'.repeat(9000)}needle${'y'.repeat(9000)}`;
    const found = searchAttachmentText(long, ['needle'], 0, 1000, 1_000_000);
    const [{ start, end }] = found.excerpts;
    expect(end - start).toBe(1000);
    expect(long.slice(start, end)).toContain('needle');
    expect(found.context).toBe(500);
  });

  it('gives a match that joins an excerpt its own text after it', () => {
    const near = `key${'x'.repeat(100)}key${'y'.repeat(1000)}`;
    const [excerpt] = searchAttachmentText(near, ['key'], 0, 1000).excerpts;
    expect(excerpt).toEqual({ start: 0, end: 306, positions: [0, 103] });
  });

  it('leaves a crossing match for the next search when the cap is reached', () => {
    const tight = `key${'x'.repeat(198)}straddle${'y'.repeat(500)}`;
    const found = searchAttachmentText(tight, ['key', 'straddle'], 0, 204, 201);
    expect(found).toMatchObject({ total: 2, shown: 1, nextOffset: 201 });
  });

  it('never cuts a match that crosses the end of an excerpt', () => {
    const crossing = `key${'x'.repeat(198)}straddle${'y'.repeat(500)}`;
    const [excerpt] = searchAttachmentText(crossing, ['key', 'straddle'], 0, 1000).excerpts;
    expect(excerpt.positions).toEqual([0, 201]);
    expect(crossing.slice(excerpt.start, excerpt.end)).toContain('straddle');
  });

  it('keeps a one-letter search small', async () => {
    const text = 'a'.repeat(50_000);
    const search = searchAttachmentText(text, ['a'], 0, 1000);
    expect(search.total).toBe(50_000);
    const reply = formatAttachmentSearch({ ...DOC, text }, ['a'], 0, search);
    expect(reply.length).toBeLessThan(2000);
    expect(reply).toContain('more; chars 0-');
  });

  it('stops at the size cap and continues from the first match left out', () => {
    const many = `needle${filler}`.repeat(30);
    const first = searchAttachmentText(many, ['needle'], 0, 1000);
    const size = first.excerpts.reduce((sum, { start, end }) => sum + end - start, 0);
    expect(size).toBeLessThanOrEqual(1000);
    expect(first.total).toBe(30);
    expect(first.nextOffset).toBe(first.shown * 1006);
    const next = searchAttachmentText(many, ['needle'], first.nextOffset!, 1000);
    expect(next.excerpts[0].positions).toEqual([first.nextOffset]);
    expect(next.total).toBe(30 - first.shown);
    expect(searchAttachmentText(many, ['needle'], 0, 1_000_000).excerpts).toHaveLength(10);
  });
});

describe('searchAttachmentText over several slices', () => {
  /** `SEARCH_SLICE_CHARS`: the text searched between two looks at the clock. */
  const SLICE = 16_384;
  const positionsOf = (search: AttachmentSearch) =>
    search.excerpts.flatMap((excerpt) => excerpt.positions);

  it.each([
    ['a plain word', '到期日', '到期日'],
    ['a word wrapped over a line', '到期日', '到\n  期\n  日'],
    ['a term with wide spaces', 'expiry date', `expiry${' '.repeat(50)}date`],
    ['a passage with wide spaces', 'a b '.repeat(60).trim(), 'a b '.repeat(60).trim()],
    ['a character of two code units', '𠮷野家', '𠮷野家'],
  ])('finds %s wherever a slice ends inside it', (_name, term, written) => {
    for (let before = 0; before <= written.length; before += 1) {
      const at = SLICE - before;
      const text = `${'x'.repeat(at)}${written}${'x'.repeat(100)}`;
      const found = searchAttachmentText(text, [term], 0, 5000);
      expect(found).toMatchObject({ total: 1, searchedTo: text.length });
      expect(positionsOf(found)).toEqual([at]);
    }
  });

  it('stops when time runs out and goes on without missing or repeating a match', () => {
    const text = `${'x'.repeat(701)}到期日`.repeat(150);
    const every = Array.from({ length: 150 }, (_, i) => i * 704 + 701);
    const seen: number[] = [];
    let offset = 0;
    let calls = 0;
    for (let more = true; more; calls += 1) {
      const found = searchAttachmentText(text, ['到期日'], offset, 1_000_000, 0, 0);
      seen.push(...positionsOf(found));
      more = found.nextOffset != null;
      offset = found.nextOffset ?? offset;
    }
    expect(seen).toEqual(every);
    expect(calls).toBeGreaterThan(text.length / SLICE);
  });

  it('goes on from the first match left out when the size cap came before the time limit', () => {
    const text = `needle${'x'.repeat(994)}`.repeat(50);
    const found = searchAttachmentText(text, ['needle'], 0, 1000, 200, 0);
    expect(found).toMatchObject({ searchedTo: SLICE, total: 17, nextOffset: found.shown * 1000 });
    expect(formatAttachmentSearch({ ...DOC, text }, ['needle'], 0, found)).toContain(
      `[${found.shown} of 17 matches shown; ran out of time at 16384 of 50000; search on with offset = ${found.nextOffset}]`,
    );
  });

  it('takes no part of a match that crosses a slice border for the next match', () => {
    const text = 'a'.repeat(3 * SLICE);
    expect(searchAttachmentText(text, ['aaa'], 0, 1000).total).toBe(SLICE);
  });

  it('takes the longest term that fits just past a slice too', () => {
    const longest = Array.from({ length: 20 }, () => 'key').join('-');
    const text = `${'x'.repeat(SLICE + 100)}${longest}`;
    expect(searchAttachmentText(text, ['key', longest], 0, 1000).total).toBe(1);
  });

  it('counts a search that ends with the file as complete, however long it took', () => {
    const found = searchAttachmentText('a needle', ['needle'], 0, 1000, 200, 0);
    expect(found).toMatchObject({ total: 1, searchedTo: 8 });
    expect(found.nextOffset).toBeUndefined();
  });

  it('is complete for an offset past the end of the file', () => {
    const found = searchAttachmentText('a needle', ['needle'], 100, 1000, 200, 0);
    expect(found).toMatchObject({ total: 0, searchedTo: 8 });
    expect(found.nextOffset).toBeUndefined();
  });

  it('holds the slowest text and terms close to the time limit', () => {
    const terms = [...'甲乙丙丁戊'].map((last) => `${'台'.repeat(97)}${last}`);
    const began = performance.now();
    const found = searchAttachmentText('台'.repeat(5_000_000), terms, 0, 20_000, 200, 100);
    expect(performance.now() - began).toBeLessThan(2000);
    expect(found.searchedTo).toBeLessThan(5_000_000);
    expect(found.nextOffset).toBe(found.searchedTo);
  });
});

describe('read_attachment_text with a query', () => {
  const contract: TarsAttachmentText = {
    ...DOC,
    text: `${'x'.repeat(5000)}屆滿日：2031 年 4 月 17 日${'y'.repeat(5000)}`,
  };
  const readTool = createReadAttachmentTextTool({
    readAttachmentText: async () => contract,
    fileConfig: ON,
  });

  it('returns the match, its position and its context, without an offset', async () => {
    const info = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    try {
      const found = await readTool.invoke({ file_id: 'file-1', query: '到期日 | 屆滿日' });
      expect(found).toContain('[match at 5000; chars 4800-');
      expect(found).toContain('屆滿日：2031 年 4 月 17 日');
      expect(found).toContain('[all 1 matches shown]\n[Excerpts only: ');
      const [line] = info.mock.calls[0];
      expect(line).toBe(
        `[read_attachment_text] file_id=file-1 searched [0, ${contract.text.length}): 1 matches, 1 shown from 5000 ±200`,
      );
      expect(line).not.toContain('屆滿日');
    } finally {
      info.mockRestore();
    }
  });

  it('passes the context the model asked for', async () => {
    const found = await readTool.invoke({ file_id: 'file-1', query: '屆滿日', context: 20 });
    expect(found).toContain('[match at 5000; chars 4980-5023]');
  });

  it('says so when nothing matches, and reads a page for a blank query', async () => {
    await expect(readTool.invoke({ file_id: 'file-1', query: '保證金' })).resolves.toContain(
      'No match for "保證金"',
    );
    await expect(
      readTool.invoke({ file_id: 'file-1', offset: 5000, query: ' ' }),
    ).resolves.toContain('[chars 5000-6000 of');
  });

  it.each([
    ['the configured limit', { searchTimeoutMs: 100 }, true],
    ['a longer configured limit', { searchTimeoutMs: 1000 }, false],
    ['the default of five seconds', {}, false],
    ['the default for a limit that is no time', { searchTimeoutMs: 0 }, false],
  ])('searches for as long as %s allows', async (_name, longFiles, runsOut) => {
    const info = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    let clock = 0;
    const now = jest.spyOn(performance, 'now').mockImplementation(() => (clock += 150));
    try {
      const long = { ...DOC, text: `屆滿日${'x'.repeat(39_997)}` };
      const timed = createReadAttachmentTextTool({
        readAttachmentText: async () => long,
        fileConfig: { longFiles: { ...ON.longFiles, ...longFiles } },
      });
      const found = await timed.invoke({ file_id: 'file-1', query: '屆滿日' });
      const missed = await timed.invoke({ file_id: 'file-1', query: '保證金' });
      const [[foundLine], [missedLine]] = info.mock.calls;
      if (!runsOut) {
        expect(found).toContain('[all 1 matches shown]');
        expect(missed).toContain('to its end at 40000');
        expect(foundLine).toContain('searched [0, 40000): 1 matches');
        return;
      }
      expect(found).toContain(
        '[1 of 1 matches shown; ran out of time at 16384 of 40000; search on with offset = 16384]',
      );
      expect(missed).toContain(
        'No match for "保證金" in "report.txt" from offset 0 to 16384 of 40000, where the search ran out of time; search on with offset = 16384.',
      );
      expect(foundLine).toContain('searched [0, 16384) timeout: 1 matches');
      expect(missedLine).toContain('searched [0, 16384) timeout: 0 matches');
    } finally {
      now.mockRestore();
      info.mockRestore();
    }
  });

  it('holds an excerpt to the file content policy', async () => {
    const filters = {
      files: {
        pii: {
          fields: ['extracted_text'],
          uninspectable: 'block',
          starterPatterns: [],
          customPatterns: [{ id: 'd', label: 'Date', regex: '2031 年', action: 'block' }],
        },
      },
    } as unknown as FiltersConfig;
    const guarded = createReadAttachmentTextTool({
      readAttachmentText: async () => contract,
      fileConfig: ON,
      filters,
    });
    await expect(guarded.invoke({ file_id: 'file-1', query: '屆滿日' })).rejects.toThrow();
  });
});

describe('paging log lines', () => {
  /** `DEBUG_MESSAGE_LENGTH`'s default in data-schemas' log formatter, which clips the rest. */
  const LOG_LINE_LIMIT = 150;

  it('fit the debug log with a UUID and seven-digit offsets', () => {
    const info = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    try {
      const fileId = '5f8ad6d0-7e53-419b-a15d-cc15564cf50f';
      const attachment = { fileId, filename: 'long.md', text: 'x'.repeat(9_999_999) };
      const range = { fileId, keptChars: 1_240_711, totalChars: 9_999_999 };
      logPagedRead({ ...range, readable: true });
      logPagedRead({ ...range, readable: false });
      logger.info(`[read_attachment_text] ${formatPageLog(attachment, 1_250_458, 20_000)}`);
      logger.info(`[read_attachment_text] ${formatPageLog(attachment, 99_999_999, 20_000)}`);
      const search = {
        total: 99_999,
        shown: 10,
        searchedTo: 9_999_999,
        context: 100_000,
        excerpts: [{ start: 0, end: 1, positions: [9_250_458] }],
      };
      const cut = { ...search, searchedTo: 9_250_459 };
      logger.info(`[read_attachment_text] ${formatSearchLog(attachment, 1_250_458, search)}`);
      logger.info(`[read_attachment_text] ${formatSearchLog(attachment, 1_250_458, cut)}`);
      for (const [line] of info.mock.calls) {
        expect(String(line).length).toBeLessThanOrEqual(LOG_LINE_LIMIT);
      }
    } finally {
      info.mockRestore();
    }
  });
});

describe('truncation notice under pagedRead', () => {
  afterEach(() => jest.restoreAllMocks());

  const cut = (pageableFileIds?: ReadonlySet<string>) =>
    fitTextsToBudget(
      [{ file_id: 'file-1', filename: 'report.txt', text: DOC.text }],
      {
        ...resolveFileTextBudget({ fileConfig: ON, tokenLimit: 10, contextTokens: 20 })!,
        pageableFileIds,
      },
      async (text) => text.length,
    );

  it('names the file_id and the offset to continue from for a readable file', async () => {
    const [fitted] = await cut(new Set(['file-1']));
    expect(fitted.truncated).toBe(true);
    const kept = fitted.text.indexOf('\n\n[Truncated:');
    expect(DOC.text.startsWith(fitted.text.slice(0, kept))).toBe(true);
    expect(fitted.text).toContain(
      `call read_attachment_text with file_id="file-1" and offset=${kept}.`,
    );
  });

  it('cuts before a surrogate pair rather than through it', async () => {
    const text = `a${'𠮷'.repeat(500)}`;
    for (let tokens = 5; tokens < 25; tokens++) {
      const [fitted] = await fitTextsToBudget(
        [{ file_id: 'file-1', filename: 'rare.txt', text }],
        { totalTokens: tokens, perFileTokens: tokens, pageableFileIds: new Set(['file-1']) },
        async (value) => value.length,
      );
      const kept = fitted.text.indexOf('\n\n[Truncated:');
      expect(fitted.text.isWellFormed()).toBe(true);
      expect(fitted.text).toContain(`offset=${kept}.`);
    }
  });

  it('leaves the tool out for a file the tool cannot read', async () => {
    const [fitted] = await cut(new Set(['other']));
    expect(fitted.truncated).toBe(true);
    expect(fitted.text).not.toContain('read_attachment_text');
    expect((await cut())[0].text).not.toContain('read_attachment_text');
  });

  it('leaves the notice as it was without paging', () => {
    expect(formatTruncationNotice('a.txt', 1, 2)).not.toContain('read_attachment_text');
  });

  it('takes the readable set from the turn files only while paging is on', () => {
    const readable = new Set(['file-1']);
    jest
      .spyOn(turn, 'getTarsTurnFiles')
      .mockReturnValue({ readableFileIds: readable } as unknown as TarsTurnFiles);
    expect(pageableFileIdsOf({}, ON)).toBe(readable);
    expect(pageableFileIdsOf({}, { longFiles: { enabled: true } })).toBeUndefined();
    expect(pageableFileIdsOf(null, ON)).toBeUndefined();
  });

  it("names the tool in the text-context path for the turn's own attachment only", async () => {
    const info = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    jest
      .spyOn(turn, 'getTarsTurnFiles')
      .mockReturnValue({ readableFileIds: new Set(['file-1']) } as unknown as TarsTurnFiles);
    const req = {
      body: {},
      config: { fileConfig: { ...ON, fileTokenLimit: 10 } },
    } as unknown as ServerRequest;
    const context = await extractFileContext({
      attachments: [
        { file_id: 'file-1', filename: 'mine.txt', text: DOC.text, llmDeliveryPath: 'text' },
        { file_id: 'agent-doc', filename: 'agent.txt', text: DOC.text, llmDeliveryPath: 'text' },
      ],
      req,
      tokenCountFn: (text) => text.length,
      contextTokens: 40,
    });
    expect(context).toContain('file_id="file-1"');
    expect(context).not.toContain('file_id="agent-doc"');
    const logs = info.mock.calls.map(([line]) => String(line));
    expect(logs.filter((line) => line.startsWith('[paged read]'))).toEqual([
      expect.stringMatching(/needed: file_id=file-1 from offset \d+ of 3000$/),
      expect.stringMatching(/unavailable: file_id=agent-doc cut at \d+ of 3000$/),
    ]);
  });
});
