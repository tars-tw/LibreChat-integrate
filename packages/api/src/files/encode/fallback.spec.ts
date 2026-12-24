import path from 'path';
import * as fs from 'fs';
import { Types } from 'mongoose';
import { Providers } from '@librechat/agents';
import { logger } from '@librechat/data-schemas';
import type { IMongoFile } from '@librechat/data-schemas';
import type { ServerRequest } from '~/types';
import { buildMinimalPdfBuffer, mockPdfjs } from '~/files/documents/pdf.fixture';
import { DocumentValidationError, encodeAndFormatDocuments } from './document';
import { ContentFilterError } from '~/middleware/contentFilter';
import { UninspectableFileError } from '~/protection/files';
import { usesDocumentTextFallback } from './fallback';
import * as turnFiles from '~/tars/files/turn';

jest.mock('~/files/validation', () => ({
  ...jest.requireActual('~/files/validation'),
  validatePdf: jest.fn(),
  validateBedrockDocument: jest.fn(),
}));

jest.mock('pdfjs-dist/legacy/build/pdf.mjs', () => mockPdfjs());

jest.mock('./utils', () => ({
  ...jest.requireActual('./utils'),
  getFileStream: jest.fn(),
  getConfiguredFileSizeLimit: jest.fn(),
}));

import { AttachmentObjectNotFoundError, getFileStream, getConfiguredFileSizeLimit } from './utils';
import { validatePdf } from '~/files/validation';

const mockedValidatePdf = validatePdf as jest.MockedFunction<typeof validatePdf>;
const mockedGetFileStream = getFileStream as jest.MockedFunction<typeof getFileStream>;
const mockedGetConfiguredFileSizeLimit = getConfiguredFileSizeLimit as jest.MockedFunction<
  typeof getConfiguredFileSizeLimit
>;

describe('encodeAndFormatDocuments - supportsFileParts: false text fallback', () => {
  const mockStrategyFunctions = jest.fn();

  const createFile = (overrides: Partial<IMongoFile> = {}): IMongoFile =>
    ({
      _id: new Types.ObjectId(),
      user: new Types.ObjectId(),
      file_id: new Types.ObjectId().toString(),
      filename: 'report.pdf',
      type: 'application/pdf',
      bytes: 2048,
      object: 'file',
      usage: 0,
      source: 'local',
      filepath: '/uploads/report.pdf',
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    }) as unknown as IMongoFile;

  const createVllmRequest = (
    extraFileConfig: Record<string, unknown> = {},
    extraConfig: Record<string, unknown> = {},
    body: Record<string, unknown> = {},
  ): ServerRequest =>
    ({
      body,
      config: {
        fileConfig: {
          endpoints: {
            vLLM: {
              supportsFileParts: false,
            },
          },
          ...extraFileConfig,
        },
        ...extraConfig,
      },
    }) as unknown as ServerRequest;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedGetConfiguredFileSizeLimit.mockReturnValue(undefined);
    mockedValidatePdf.mockResolvedValue({ isValid: true });
  });

  it('extracts PDF text into a text part instead of emitting a file part for vLLM', async () => {
    const req = createVllmRequest();
    const file = createFile();
    const pdfContent = buildMinimalPdfBuffer('Quarterly revenue grew 18 percent').toString(
      'base64',
    );
    mockedGetFileStream.mockResolvedValue({ file, content: pdfContent, metadata: file });

    const result = await encodeAndFormatDocuments(
      req,
      [file],
      { provider: Providers.OPENAI, endpoint: 'vLLM', model: 'gemma-4-31B' },
      mockStrategyFunctions,
    );

    expect(result.documents).toHaveLength(1);
    expect(result.documents[0]).toEqual({
      type: 'text',
      text: expect.stringContaining('File: "report.pdf"\n\nQuarterly revenue grew 18 percent'),
    });
    expect(result.files).toHaveLength(1);
    /* OpenAI's 10MB file-part limit governs bytes the provider receives; vLLM receives text. */
    expect(mockedValidatePdf).not.toHaveBeenCalled();
  });

  it('fails the turn when a stored document exceeds the configured size limit', async () => {
    const req = createVllmRequest();
    const file = createFile();
    mockedGetConfiguredFileSizeLimit.mockReturnValue(16);
    mockedGetFileStream.mockResolvedValue({
      file,
      content: buildMinimalPdfBuffer('Too large for the configured limit').toString('base64'),
      metadata: file,
    });

    await expect(
      encodeAndFormatDocuments(
        req,
        [file],
        { provider: Providers.OPENAI, endpoint: 'vLLM' },
        mockStrategyFunctions,
      ),
    ).rejects.toThrow(/exceeds the configured limit/);
  });

  it('rethrows a missing stored object and skips any other storage failure', async () => {
    const req = createVllmRequest();
    const missing = createFile({ filename: 'missing.pdf' });
    const unreadable = createFile({ filename: 'unreadable.pdf' });
    const healthy = createFile({ filename: 'healthy.pdf' });
    const notFound = new AttachmentObjectNotFoundError(missing.file_id);

    mockedGetFileStream.mockRejectedValueOnce(notFound);
    await expect(
      encodeAndFormatDocuments(
        req,
        [missing],
        { provider: Providers.OPENAI, endpoint: 'vLLM' },
        mockStrategyFunctions,
      ),
    ).rejects.toBe(notFound);

    mockedGetFileStream.mockRejectedValueOnce(new Error('storage timeout')).mockResolvedValueOnce({
      file: healthy,
      content: buildMinimalPdfBuffer('Healthy sibling').toString('base64'),
      metadata: healthy,
    });
    const result = await encodeAndFormatDocuments(
      req,
      [unreadable, healthy],
      { provider: Providers.OPENAI, endpoint: 'vLLM' },
      mockStrategyFunctions,
    );
    expect(result.documents).toEqual([
      { type: 'text', text: expect.stringContaining('Healthy sibling') },
    ]);
  });

  it('reports a missing stored object to a tolerant caller and still sends the rest', async () => {
    const missing = createFile({ filename: 'missing.pdf' });
    const healthy = createFile({ filename: 'healthy.pdf' });
    const onMissingFile = jest.fn();
    mockedGetFileStream
      .mockRejectedValueOnce(new AttachmentObjectNotFoundError(missing.file_id))
      .mockResolvedValueOnce({
        file: healthy,
        content: buildMinimalPdfBuffer('Healthy sibling').toString('base64'),
        metadata: healthy,
      });

    const result = await encodeAndFormatDocuments(
      createVllmRequest(),
      [missing, healthy],
      { provider: Providers.OPENAI, endpoint: 'vLLM', onMissingFile },
      mockStrategyFunctions,
    );

    expect(onMissingFile).toHaveBeenCalledWith(missing);
    expect(result.files.map((file) => file.filename)).toEqual(['healthy.pdf']);
  });

  it('reads content the request itself carried without opening storage', async () => {
    const file = createFile();
    const inlineContent = new Map([
      [file, buildMinimalPdfBuffer('Sent inline').toString('base64')],
    ]);

    const result = await encodeAndFormatDocuments(
      createVllmRequest(),
      [file],
      { provider: Providers.OPENAI, endpoint: 'vLLM', inlineContent, requireAll: true },
      mockStrategyFunctions,
    );

    expect(mockedGetFileStream).not.toHaveBeenCalled();
    expect(result.documents).toEqual([
      { type: 'text', text: expect.stringContaining('Sent inline') },
    ]);
  });

  it('refuses the request under requireAll when a document has no text to send', async () => {
    const encode = (file: IMongoFile, content?: string) =>
      encodeAndFormatDocuments(
        createVllmRequest(),
        [file],
        {
          provider: Providers.OPENAI,
          endpoint: 'vLLM',
          requireAll: true,
          inlineContent: content == null ? undefined : new Map([[file, content]]),
        },
        mockStrategyFunctions,
      );

    const archive = createFile({ filename: 'bundle.zip', type: 'application/zip' });
    await expect(encode(archive)).rejects.toBeInstanceOf(DocumentValidationError);

    const blank = createFile({ filename: 'blank.txt', type: 'text/plain' });
    await expect(encode(blank, Buffer.from('  ').toString('base64'))).rejects.toBeInstanceOf(
      DocumentValidationError,
    );
  });

  it('also falls back to text instead of input_file when useResponsesApi is true', async () => {
    const req = createVllmRequest();
    const file = createFile();
    const pdfContent = buildMinimalPdfBuffer('Responses API fallback').toString('base64');
    mockedGetFileStream.mockResolvedValue({ file, content: pdfContent, metadata: file });

    const result = await encodeAndFormatDocuments(
      req,
      [file],
      { provider: Providers.OPENAI, endpoint: 'vLLM', useResponsesApi: true },
      mockStrategyFunctions,
    );

    expect(result.documents).toEqual([
      {
        type: 'text',
        text: expect.stringContaining('Responses API fallback'),
      },
    ]);
  });

  it('extracts text from DOCX and natively textual files when supportsFileParts is false', async () => {
    const req = createVllmRequest();
    const docxBytes = await fs.promises.readFile(path.join(__dirname, '../documents/sample.docx'));
    const docxFile = createFile({
      filename: 'sample.docx',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      filepath: '/uploads/sample.docx',
    });
    const jsonFile = createFile({
      filename: 'config.json',
      type: 'application/json',
      filepath: '/uploads/config.json',
    });

    mockedGetFileStream
      .mockResolvedValueOnce({
        file: docxFile,
        content: docxBytes.toString('base64'),
        metadata: docxFile,
      })
      .mockResolvedValueOnce({
        file: jsonFile,
        content: Buffer.from('{"ok":true}').toString('base64'),
        metadata: jsonFile,
      });

    const result = await encodeAndFormatDocuments(
      req,
      [docxFile, jsonFile],
      { provider: Providers.OPENAI, endpoint: 'vLLM' },
      mockStrategyFunctions,
    );

    expect(result.documents).toEqual([
      {
        type: 'text',
        text: expect.stringContaining('File: "sample.docx"\n\nThis is a sample DOCX file.'),
      },
      {
        type: 'text',
        text: 'File: "config.json"\n\n{"ok":true}',
      },
    ]);
    expect(result.files).toHaveLength(2);
  });

  it('reuses pre-extracted plain text without streaming bytes from storage', async () => {
    const req = createVllmRequest();
    const file = createFile({
      text: 'Cached PDF text from prior extraction',
      textFormat: 'text',
    });

    const result = await encodeAndFormatDocuments(
      req,
      [file],
      { provider: Providers.OPENAI, endpoint: 'vLLM' },
      mockStrategyFunctions,
    );

    expect(mockedGetFileStream).not.toHaveBeenCalled();
    expect(result.documents).toEqual([
      {
        type: 'text',
        text: 'File: "report.pdf"\n\nCached PDF text from prior extraction',
      },
    ]);
    expect(result.files).toHaveLength(1);
  });

  it('returns false from usesDocumentTextFallback when req is missing', () => {
    expect(usesDocumentTextFallback(undefined, { provider: Providers.OPENAI })).toBe(false);
    expect(usesDocumentTextFallback(null, { provider: Providers.OPENAI })).toBe(false);
  });

  it('splits the context-window budget across documents under fileConfig.longFiles', async () => {
    const req = createVllmRequest({ longFiles: { enabled: true, contextRatio: 0.5 } });
    const longText = Array.from({ length: 400 }, (_, idx) => `word${idx}`).join(' ');
    const files = ['a.pdf', 'b.pdf'].map((filename) =>
      createFile({ filename, text: longText, textFormat: 'text' }),
    );

    const result = await encodeAndFormatDocuments(
      req,
      files,
      { provider: Providers.OPENAI, endpoint: 'vLLM', contextTokens: 200 },
      mockStrategyFunctions,
    );

    expect(result.documents).toHaveLength(2);
    for (const block of result.documents as Array<{ type: string; text: string }>) {
      expect(block.text.length).toBeLessThan(longText.length);
      expect(block.text).toContain('is too long for the model');
    }
  });

  it('cuts by the budget instead of fileContextCharLimit under fileConfig.longFiles', async () => {
    const text = '0123456789abcdefghijklmnopqrstuvwxyz';
    const req = createVllmRequest(
      { fileContextCharLimit: 20, longFiles: { enabled: true, contextRatio: 0.5 } },
      {},
      { fileTokenLimit: 1000 },
    );
    const file = createFile({ filename: 'long.pdf', text, textFormat: 'text' });

    const fitted = await encodeAndFormatDocuments(
      req,
      [file],
      { provider: Providers.OPENAI, endpoint: 'vLLM', contextTokens: 10_000 },
      mockStrategyFunctions,
    );
    const unknownWindow = await encodeAndFormatDocuments(
      req,
      [file],
      { provider: Providers.OPENAI, endpoint: 'vLLM' },
      mockStrategyFunctions,
    );

    expect(fitted.documents).toEqual([{ type: 'text', text: `File: "long.pdf"\n\n${text}` }]);
    expect(unknownWindow.documents).toEqual([
      { type: 'text', text: 'File: "long.pdf"\n\n0123456789abcdefghij' },
    ]);
  });

  it('names read_attachment_text only for a cut of the stored text the turn can read', async () => {
    const getTurnFiles = jest.spyOn(turnFiles, 'getTarsTurnFiles');
    const info = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    try {
      const req = createVllmRequest({ longFiles: { enabled: true, pagedRead: true } });
      const longText = Array.from({ length: 400 }, (_, idx) => `word${idx}`).join(' ');
      const readable = createFile({ filename: 'mine.pdf', text: longText, textFormat: 'text' });
      const outside = createFile({ filename: 'other.pdf', text: longText, textFormat: 'text' });
      const parsed = createFile({ filename: 'parsed.pdf' });
      mockedGetFileStream.mockResolvedValueOnce({
        file: parsed,
        content: buildMinimalPdfBuffer(longText).toString('base64'),
        metadata: parsed,
      });
      getTurnFiles.mockReturnValue({
        readableFileIds: new Set([readable.file_id, parsed.file_id]),
      } as unknown as turnFiles.TarsTurnFiles);

      const result = await encodeAndFormatDocuments(
        req,
        [readable, outside, parsed],
        { provider: Providers.OPENAI, endpoint: 'vLLM', contextTokens: 600 },
        mockStrategyFunctions,
      );

      const [mine, other, fromBytes] = result.documents as Array<{ text: string }>;
      const kept = Number(/only the first (\d+) of/.exec(mine.text)?.[1]);
      expect(mine.text).toContain(
        `call read_attachment_text with file_id="${readable.file_id}" and offset=${kept}.`,
      );
      expect(other.text).toContain('is too long for the model');
      expect(other.text).not.toContain('read_attachment_text');
      expect(fromBytes.text).toContain('is too long for the model');
      expect(fromBytes.text).not.toContain('read_attachment_text');
      const cuts = info.mock.calls
        .map(([line]) => String(line))
        .filter((line) => line.startsWith('[paged read]'));
      expect(cuts[0]).toContain(
        `needed: file_id=${readable.file_id} from offset ${kept} of ${longText.length}`,
      );
      expect(cuts[1]).toContain(`unavailable: file_id=${outside.file_id}`);
      expect(cuts[2]).toContain(`unavailable: file_id=${parsed.file_id}`);
    } finally {
      info.mockRestore();
      getTurnFiles.mockRestore();
    }
  });

  it('cuts a document before a surrogate pair rather than through it', async () => {
    const req = createVllmRequest({ longFiles: { enabled: true, pagedRead: true } });
    for (const lead of ['', 'a']) {
      const file = createFile({
        filename: 'rare.pdf',
        text: `${lead}${'𠮷'.repeat(4000)}`,
        textFormat: 'text',
      });
      const result = await encodeAndFormatDocuments(
        req,
        [file],
        { provider: Providers.OPENAI, endpoint: 'vLLM', contextTokens: 600 },
        mockStrategyFunctions,
      );
      const [{ text }] = result.documents as Array<{ text: string }>;
      expect(text).toContain('is too long for the model');
      expect(text.isWellFormed()).toBe(true);
    }
  });

  it('logs the truncated range of a document cut to fit', async () => {
    const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    try {
      const req = createVllmRequest({ longFiles: { enabled: true, contextRatio: 0.5 } });
      const longText = Array.from({ length: 400 }, (_, idx) => `word${idx}`).join(' ');
      const file = createFile({ filename: 'long.pdf', text: longText, textFormat: 'text' });

      const result = await encodeAndFormatDocuments(
        req,
        [file],
        { provider: Providers.OPENAI, endpoint: 'vLLM', contextTokens: 200 },
        mockStrategyFunctions,
      );

      const [block] = result.documents as Array<{ text: string }>;
      const keptChars = Number(/only the first (\d+) of/.exec(block.text)?.[1]);
      const logs = infoSpy.mock.calls.map(([msg]) => String(msg));
      expect(keptChars).toBeGreaterThan(0);
      expect(logs).toContainEqual(
        expect.stringContaining(`(${keptChars}/${longText.length} chars)`),
      );
      expect(logs).toContainEqual(
        expect.stringMatching(
          new RegExp(
            `Truncated .*: kept chars \\[0, ${keptChars}\\) of ${longText.length}, dropped \\[${keptChars}, ${longText.length}\\).*; token limit 100$`,
          ),
        ),
      );
    } finally {
      infoSpy.mockRestore();
    }
  });

  it('does not reuse HTML preview textFormat and extracts from the stored document buffer instead', async () => {
    const req = createVllmRequest();
    const docxBytes = await fs.promises.readFile(path.join(__dirname, '../documents/sample.docx'));
    const file = createFile({
      filename: 'sample.docx',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      text: '<html><body>preview only</body></html>',
      textFormat: 'html',
    });
    mockedGetFileStream.mockResolvedValue({
      file,
      content: docxBytes.toString('base64'),
      metadata: file,
    });

    const result = await encodeAndFormatDocuments(
      req,
      [file],
      { provider: Providers.OPENAI, endpoint: 'vLLM' },
      mockStrategyFunctions,
    );

    expect(mockedGetFileStream).toHaveBeenCalledTimes(1);
    expect(result.documents[0]).toEqual({
      type: 'text',
      text: expect.stringContaining('This is a sample DOCX file.'),
    });
    expect(JSON.stringify(result.documents[0])).not.toContain('preview only');
  });

  it('skips non-extractable binary attachments without contacting storage', async () => {
    const req = createVllmRequest();
    const zipFile = createFile({ filename: 'bundle.zip', type: 'application/zip' });

    const result = await encodeAndFormatDocuments(
      req,
      [zipFile],
      { provider: Providers.OPENAI, endpoint: 'vLLM' },
      mockStrategyFunctions,
    );

    expect(mockedGetFileStream).not.toHaveBeenCalled();
    expect(result.documents).toEqual([]);
    expect(result.files).toEqual([]);
  });

  it('skips a document with no stored object or only whitespace text without failing the turn', async () => {
    const req = createVllmRequest();
    const unstored = createFile({ filename: 'unstored.pdf', filepath: undefined });
    const blank = createFile({ filename: 'blank.txt', type: 'text/plain' });
    mockedGetFileStream.mockResolvedValueOnce(null).mockResolvedValueOnce({
      file: blank,
      content: Buffer.from(' \n\t ').toString('base64'),
      metadata: blank,
    });

    const result = await encodeAndFormatDocuments(
      req,
      [unstored, blank],
      { provider: Providers.OPENAI, endpoint: 'vLLM' },
      mockStrategyFunctions,
    );

    expect(mockedGetFileStream).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ documents: [], files: [] });
  });

  it('skips scanned PDFs with no extractable text instead of emitting a file block', async () => {
    const req = createVllmRequest();
    const file = createFile({ filename: 'scan.pdf' });
    const emptyPdf = buildMinimalPdfBuffer('').toString('base64');
    mockedGetFileStream.mockResolvedValue({ file, content: emptyPdf, metadata: file });

    const result = await encodeAndFormatDocuments(
      req,
      [file],
      { provider: Providers.OPENAI, endpoint: 'vLLM' },
      mockStrategyFunctions,
    );

    expect(result.documents).toEqual([]);
    expect(result.files).toEqual([]);
  });

  it('truncates extracted fallback text to fileContextCharLimit and fileTokenLimit', async () => {
    const charReq = createVllmRequest({ fileContextCharLimit: 20 }, {}, { fileTokenLimit: 1000 });
    const file = createFile({
      filename: 'long.txt',
      type: 'text/plain',
    });
    const content = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz').toString('base64');
    mockedGetFileStream.mockResolvedValueOnce({ file, content, metadata: file });

    const charResult = await encodeAndFormatDocuments(
      charReq,
      [file],
      { provider: Providers.OPENAI, endpoint: 'vLLM' },
      mockStrategyFunctions,
    );

    expect(charResult.documents).toEqual([
      {
        type: 'text',
        text: 'File: "long.txt"\n\n0123456789abcdefghij',
      },
    ]);

    const longSentence = Array.from({ length: 80 }, (_, idx) => `word${idx}`).join(' ');
    const tokenReq = createVllmRequest({}, {}, { fileTokenLimit: 10 });
    mockedGetFileStream.mockResolvedValueOnce({
      file,
      content: Buffer.from(longSentence).toString('base64'),
      metadata: file,
    });

    const tokenResult = await encodeAndFormatDocuments(
      tokenReq,
      [file],
      { provider: Providers.OPENAI, endpoint: 'vLLM' },
      mockStrategyFunctions,
    );

    expect(tokenResult.documents).toHaveLength(1);
    const tokenBlock = tokenResult.documents[0] as { type: string; text: string };
    expect(tokenBlock.type).toBe('text');
    expect(tokenBlock.text.startsWith('File: "long.txt"\n\nword0')).toBe(true);
    expect(tokenBlock.text.length).toBeLessThan(longSentence.length);
  });

  it('skips corrupt documents during fallback extraction without failing sibling attachments', async () => {
    const req = createVllmRequest();
    const corruptDocx = createFile({
      filename: 'broken.docx',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      filepath: '/uploads/broken.docx',
    });
    const validPdf = createFile({ filename: 'good.pdf' });

    mockedGetFileStream
      .mockResolvedValueOnce({
        file: corruptDocx,
        content: Buffer.from('not-a-valid-zip-archive').toString('base64'),
        metadata: corruptDocx,
      })
      .mockResolvedValueOnce({
        file: validPdf,
        content: buildMinimalPdfBuffer('Sibling PDF succeeded').toString('base64'),
        metadata: validPdf,
      });

    const result = await encodeAndFormatDocuments(
      req,
      [corruptDocx, validPdf],
      { provider: Providers.OPENAI, endpoint: 'vLLM' },
      mockStrategyFunctions,
    );

    expect(result.documents).toEqual([
      {
        type: 'text',
        text: expect.stringContaining('File: "good.pdf"\n\nSibling PDF succeeded'),
      },
    ]);
    expect(result.files).toHaveLength(1);
    expect(result.files[0].filename).toBe('good.pdf');
  });

  it('enforces content protection policies on newly extracted, pre-extracted, and fail-closed unextractable PDFs', async () => {
    const filters = {
      files: {
        pii: {
          fields: ['extracted_text'],
          uninspectable: 'block',
          starterPatterns: [],
          customPatterns: [
            {
              id: 'secret-token',
              label: 'Secret token',
              regex: 'TOP-SECRET-KEY',
              action: 'block',
            },
          ],
        },
      },
    };
    const req = createVllmRequest({}, { filters });
    const sensitiveFile = createFile({ filename: 'secret.pdf' });
    mockedGetFileStream.mockResolvedValueOnce({
      file: sensitiveFile,
      content: buildMinimalPdfBuffer('Contains TOP-SECRET-KEY inside').toString('base64'),
      metadata: sensitiveFile,
    });

    await expect(
      encodeAndFormatDocuments(
        req,
        [sensitiveFile],
        { provider: Providers.OPENAI, endpoint: 'vLLM' },
        mockStrategyFunctions,
      ),
    ).rejects.toThrow(ContentFilterError);

    const preExtractedSecret = createFile({
      filename: 'cached-secret.pdf',
      text: 'Cached TOP-SECRET-KEY payload',
      textFormat: 'text',
    });
    await expect(
      encodeAndFormatDocuments(
        req,
        [preExtractedSecret],
        { provider: Providers.OPENAI, endpoint: 'vLLM' },
        mockStrategyFunctions,
      ),
    ).rejects.toThrow(ContentFilterError);

    const scanFile = createFile({ filename: 'scan.pdf' });
    mockedGetFileStream.mockResolvedValueOnce({
      file: scanFile,
      content: buildMinimalPdfBuffer('').toString('base64'),
      metadata: scanFile,
    });

    await expect(
      encodeAndFormatDocuments(
        req,
        [scanFile],
        { provider: Providers.OPENAI, endpoint: 'vLLM' },
        mockStrategyFunctions,
      ),
    ).rejects.toThrow(UninspectableFileError);
  });

  it('applies text fallback case-insensitively for mixed-case OpenAI providers even with useResponsesApi', async () => {
    const req = createVllmRequest();
    const file = createFile();
    mockedGetFileStream.mockResolvedValueOnce({
      file,
      content: buildMinimalPdfBuffer('Case insensitive OpenAI fallback').toString('base64'),
      metadata: file,
    });

    const result = await encodeAndFormatDocuments(
      req,
      [file],
      { provider: 'OpenAI' as Providers, endpoint: 'vLLM', useResponsesApi: true },
      mockStrategyFunctions,
    );

    expect(result.documents).toEqual([
      {
        type: 'text',
        text: expect.stringContaining('Case insensitive OpenAI fallback'),
      },
    ]);
  });

  it('logs original filename for traceability by default and redacts it under content protection', async () => {
    const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    try {
      const normalReq = createVllmRequest();
      const normalFile = createFile({
        file_id: 'file-trace-1',
        filename: 'quarterly-report-2026.pdf',
      });
      mockedGetFileStream.mockResolvedValueOnce({
        file: normalFile,
        content: buildMinimalPdfBuffer('Public quarterly summary').toString('base64'),
        metadata: normalFile,
      });

      await encodeAndFormatDocuments(
        normalReq,
        [normalFile],
        { provider: Providers.OPENAI, endpoint: 'vLLM' },
        mockStrategyFunctions,
      );

      const normalLogs = infoSpy.mock.calls.map(([msg]) => String(msg));
      expect(normalLogs).toEqual([
        expect.stringContaining('Sent "quarterly-report-2026.pdf" as text'),
      ]);

      infoSpy.mockClear();

      const filters = {
        files: {
          pii: {
            fields: ['extracted_text'],
            starterPatterns: [],
            customPatterns: [
              {
                id: 'secret-token',
                label: 'Secret token',
                regex: 'NEVER-MATCHES',
                action: 'block',
              },
            ],
          },
        },
      };
      const protectedReq = createVllmRequest({}, { filters });
      const protectedFile = createFile({
        file_id: 'file-safe-log-1',
        filename: 'confidential-salary-2026.pdf',
      });
      mockedGetFileStream.mockResolvedValueOnce({
        file: protectedFile,
        content: buildMinimalPdfBuffer('Benign financial overview').toString('base64'),
        metadata: protectedFile,
      });

      await encodeAndFormatDocuments(
        protectedReq,
        [protectedFile],
        { provider: Providers.OPENAI, endpoint: 'vLLM' },
        mockStrategyFunctions,
      );

      const protectedLogs = infoSpy.mock.calls.map(([msg]) => String(msg));
      expect(protectedLogs).toEqual([
        expect.stringContaining('Sent file_id=file-safe-log-1 as text'),
      ]);
      expect(protectedLogs.join('\n')).not.toContain('confidential-salary-2026.pdf');
    } finally {
      infoSpy.mockRestore();
    }
  });

  it('leaves Anthropic, Google, standard OpenAI and unconfigured deployments untouched', async () => {
    const req = createVllmRequest();
    const pdfFile = createFile();
    const pdfContent = buildMinimalPdfBuffer('Native PDF').toString('base64');

    mockedGetFileStream.mockResolvedValue({
      file: pdfFile,
      content: pdfContent,
      metadata: pdfFile,
    });

    const unconfiguredResult = await encodeAndFormatDocuments(
      { body: {}, config: {} } as unknown as ServerRequest,
      [pdfFile],
      { provider: Providers.OPENAI, endpoint: 'vLLM' },
      mockStrategyFunctions,
    );
    expect(unconfiguredResult.documents[0]).toMatchObject({ type: 'file' });

    const openAiResult = await encodeAndFormatDocuments(
      req,
      [pdfFile],
      { provider: Providers.OPENAI, endpoint: 'openAI' },
      mockStrategyFunctions,
    );
    expect(openAiResult.documents[0]).toMatchObject({
      type: 'file',
      file: { filename: 'report.pdf' },
    });

    const globalOffReq = createVllmRequest({ supportsFileParts: false });
    const googleResult = await encodeAndFormatDocuments(
      globalOffReq,
      [pdfFile],
      { provider: Providers.GOOGLE, endpoint: 'google' },
      mockStrategyFunctions,
    );
    expect(googleResult.documents[0]).toMatchObject({
      type: 'media',
      mimeType: 'application/pdf',
    });

    const anthropicResult = await encodeAndFormatDocuments(
      globalOffReq,
      [pdfFile],
      { provider: Providers.ANTHROPIC, endpoint: 'anthropic' },
      mockStrategyFunctions,
    );
    expect(anthropicResult.documents[0]).toMatchObject({ type: 'document' });
  });
});
