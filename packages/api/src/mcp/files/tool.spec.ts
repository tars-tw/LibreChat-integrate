import path from 'node:path';
import { readFileSync } from 'node:fs';
import { logger } from '@librechat/data-schemas';
import type { MCPFileToolCandidate } from './tool';
import type { MCPLinkFetchResult } from './links';
import type { MCPFileArtifact } from '../types';
import { attachMCPFileOutputs, processMCPFileOutput, readMCPFileText } from './tool';
import { fileArtifactBuffer } from './artifact';
import { formatToolContent } from '../parsers';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const sampleDocx = readFileSync(path.join(__dirname, '../../files/documents/sample.docx'));

const docxFile = (overrides: Partial<MCPFileArtifact> = {}): MCPFileArtifact => ({
  filename: 'sample.docx',
  mimeType: DOCX,
  data: sampleDocx.toString('base64'),
  bytes: sampleDocx.byteLength,
  ...overrides,
});

const zipFile: MCPFileArtifact = {
  filename: 'bundle.zip',
  mimeType: 'application/zip',
  data: Buffer.from('PK\u0003\u0004\u0000').toString('base64'),
  bytes: 5,
};

describe('readMCPFileText', () => {
  it('reads a document through the upload parsers', async () => {
    const text = await readMCPFileText(docxFile());

    expect(text?.trim().length).toBeGreaterThan(0);
  });

  it('has no reader for a non-document type', async () => {
    await expect(readMCPFileText(zipFile)).resolves.toBeUndefined();
  });
});

describe('processMCPFileOutput', () => {
  it('adds a document’s text to the tool result and keeps it on the saved file', async () => {
    const expected = (await readMCPFileText(docxFile())) ?? '';

    const [content, artifact] = (await processMCPFileOutput([
      'Resource File: sample.docx',
      { tars_mcp_files: [docxFile()] },
    ])) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(content).toContain('Resource File: sample.docx');
    expect(content).toContain('File "sample.docx" was saved and attached to your reply');
    expect(content).toContain(expected.trim().slice(0, 40));
    expect(artifact.tars_mcp_files[0].text).toBe(expected);
  });

  it('truncates the text the model reads but stores all of it', async () => {
    const readText = jest.fn(async () => 'x'.repeat(50));

    const [content, artifact] = (await processMCPFileOutput(
      ['', { tars_mcp_files: [docxFile()] }],
      {
        config: { maxTextChars: 10 },
        readText,
      },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(content).toContain(`${'x'.repeat(10)}\n[... truncated; 40 more characters`);
    expect(artifact.tars_mcp_files[0].text).toHaveLength(50);
  });

  it('drops a file over the size limit and says so', async () => {
    const [content, artifact] = (await processMCPFileOutput(
      ['done', { tars_mcp_files: [docxFile(), zipFile] }],
      { config: { maxBytes: 10 } },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(artifact.tars_mcp_files.map((file) => file.filename)).toEqual(['bundle.zip']);
    expect(content).toContain('"sample.docx"');
    expect(content).toContain('exceeds the 10-byte limit');
  });

  it('drops a file over 50MB by default', async () => {
    const limit = 50 * 1024 * 1024;
    const readText = jest.fn(async () => undefined);

    const [content, artifact] = (await processMCPFileOutput(
      [
        '',
        {
          tars_mcp_files: [
            { ...zipFile, bytes: limit },
            { ...zipFile, filename: 'big.zip', bytes: limit + 1 },
          ],
        },
      ],
      { readText },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(artifact.tars_mcp_files.map((file) => file.filename)).toEqual(['bundle.zip']);
    expect(content).toContain(
      `File "big.zip" (${limit + 1} bytes) exceeds the ${limit}-byte limit`,
    );
  });

  it('enforces maxTotalBytes across multiple files in one tool call', async () => {
    const [content, artifact] = (await processMCPFileOutput(
      [
        '',
        {
          tars_mcp_files: [
            { ...zipFile, filename: 'first.zip', bytes: 60 },
            { ...zipFile, filename: 'second.zip', bytes: 50 },
            { ...zipFile, filename: 'third.zip', bytes: 30 },
          ],
        },
      ],
      { config: { maxBytes: 80, maxTotalBytes: 100 } },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(artifact.tars_mcp_files.map((file) => file.filename)).toEqual([
      'first.zip',
      'third.zip',
    ]);
    expect(content).toContain('File "second.zip" (50 bytes) exceeds the 100-byte total limit');
  });

  it('saves a file it cannot read without failing the call', async () => {
    const readText = jest.fn(async () => {
      throw new Error('corrupt');
    });

    const [content, artifact] = (await processMCPFileOutput(
      ['', { tars_mcp_files: [docxFile()] }],
      {
        readText,
      },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(artifact.tars_mcp_files[0].text).toBeUndefined();
    expect(content).toBe(
      'File "sample.docx" was saved and attached to your reply; the user can open or download it there.' +
        ' It already appears as a download card on your reply: do not write a link, URL or file path for it, and do not ask the user to click a link; just say the file is attached.',
    );
  });

  it('keeps the other artifacts and drops the files when disabled', async () => {
    const images = [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }];

    const output = await processMCPFileOutput(
      ['text', { content: images, tars_mcp_files: [zipFile] }],
      {
        config: { enabled: false },
      },
    );

    expect(output).toEqual(['text', { content: images }]);
  });

  it('leaves results without files untouched', async () => {
    const output: [string, undefined] = ['plain', undefined];

    await expect(processMCPFileOutput(output)).resolves.toBe(output);
  });

  it('logs both kept files and dropped files (over-limit and unwanted text candidates)', async () => {
    const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    const unwanted: MCPFileArtifact = {
      filename: 'notes.md',
      mimeType: 'text/markdown',
      data: Buffer.from('# hi').toString('base64'),
      bytes: 4,
      text: '# hi',
      candidate: true,
    };
    const oversized: MCPFileArtifact = { ...zipFile, filename: 'big.zip', bytes: 50 };

    try {
      await processMCPFileOutput(['', { tars_mcp_files: [zipFile, unwanted, oversized] }], {
        config: { maxBytes: 10 },
      });

      expect(infoSpy).toHaveBeenCalledWith(
        '[mcp/files] Tool returned 3 file(s); 1 to save for download: bundle.zip (application/zip, 5 bytes) | not saved: notes.md (text/markdown, 4 bytes); big.zip (application/zip, 50 bytes)',
      );
    } finally {
      infoSpy.mockRestore();
    }
  });

  it('logs none when every returned file is dropped', async () => {
    const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => logger);

    try {
      await processMCPFileOutput(['', { tars_mcp_files: [docxFile()] }], {
        config: { maxBytes: 10 },
      });

      expect(infoSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          '[mcp/files] Tool returned 1 file(s); 0 to save for download: none | not saved: sample.docx',
        ),
      );
    } finally {
      infoSpy.mockRestore();
    }
  });
});

describe('text files (tars.mcpFiles.textTypes)', () => {
  const CSV = 'item,qty\nPLUM-2918,42\n';
  const textResult = (mimeType: string, meta?: Record<string, unknown>) =>
    formatToolContent(
      {
        content: [
          {
            type: 'resource',
            resource: {
              uri: 'file:///inventory.csv',
              mimeType,
              text: CSV,
              ...(meta ? { _meta: meta } : {}),
            },
          },
        ],
      },
      'openai',
    );

  it('saves a CSV and leaves its text inline without reading it again', async () => {
    const readText = jest.fn(async () => 'never');

    const [content, artifact] = (await processMCPFileOutput(textResult('text/csv; charset=utf-8'), {
      readText,
    })) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(readText).not.toHaveBeenCalled();
    expect(content).toContain(`Resource Text: ${CSV}`);
    expect(content).toContain('File "inventory.csv" was saved and attached to your reply');
    expect(artifact.tars_mcp_files).toEqual([
      {
        filename: 'inventory.csv',
        mimeType: 'text/csv',
        data: Buffer.from(CSV).toString('base64'),
        bytes: Buffer.byteLength(CSV),
        text: CSV,
      },
    ]);
  });

  it('keeps plain text, Markdown and code as text only', async () => {
    for (const mimeType of ['text/plain', 'text/markdown', 'text/x-python']) {
      const [content, artifact] = (await processMCPFileOutput(textResult(mimeType))) as [
        string,
        unknown,
      ];
      expect(artifact).toBeUndefined();
      expect(content).not.toContain('was saved');
    }
  });

  it('follows the configured types', async () => {
    const [, artifact] = (await processMCPFileOutput(textResult('text/markdown'), {
      config: { textTypes: ['Text/Markdown'] },
    })) as [string, { tars_mcp_files: MCPFileArtifact[] }];
    const [, csvArtifact] = (await processMCPFileOutput(textResult('text/csv'), {
      config: { textTypes: [] },
    })) as [string, unknown];

    expect(artifact.tars_mcp_files[0].mimeType).toBe('text/markdown');
    expect(csvArtifact).toBeUndefined();
  });

  it('saves any text the server marked as an attachment', async () => {
    const [, artifact] = (await processMCPFileOutput(
      textResult('application/json', { 'tars/attachment': true }),
      { config: { textTypes: [] } },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(artifact.tars_mcp_files[0]).toMatchObject({
      mimeType: 'application/json',
      attachment: true,
    });
    expect(artifact.tars_mcp_files[0]).not.toHaveProperty('candidate');
  });

  it('holds a text file to the size limit', async () => {
    const [content, artifact] = (await processMCPFileOutput(textResult('text/csv'), {
      config: { maxBytes: 5 },
    })) as [string, unknown];

    expect(artifact).toBeUndefined();
    expect(content).toContain('exceeds the 5-byte limit');
  });
});

describe('links in the tool output (tars.mcpFiles.links)', () => {
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const link = 'https://reports.example.com/dl?id=46';
  const reply = JSON.stringify({ message: '已產生 2026W46 管理報表', download_url: link });
  const links = { enabled: true, allowedDomains: [], allowedAddresses: [], maxLinks: 5 };
  const workbook = Buffer.from('PK\u0003\u0004 workbook');

  it('fetches the links of a result by default', async () => {
    const fetchLink = jest.fn().mockResolvedValue({ ok: false, error: { code: 'not_a_file' } });

    await processMCPFileOutput([reply, undefined], { fetchLink });

    expect(fetchLink).toHaveBeenCalledWith(link, expect.any(Object));
  });

  it('leaves the output alone while turned off, without fetching', async () => {
    const fetchLink = jest.fn();
    const output: [string, undefined] = [reply, undefined];

    await expect(
      processMCPFileOutput(output, { config: { links: { ...links, enabled: false } }, fetchLink }),
    ).resolves.toBe(output);
    expect(fetchLink).not.toHaveBeenCalled();
  });

  it('fetches several links at once and keeps, in order, what fits the total', async () => {
    const two = `${link} https://files.example.net/b.pdf https://files.example.net/c.pdf`;
    const names: Record<string, string> = {
      [link]: 'a.xlsx',
      'https://files.example.net/b.pdf': 'b.pdf',
      'https://files.example.net/c.pdf': 'c.pdf',
    };
    const started: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fetchLink = jest.fn(async (url: string): Promise<MCPLinkFetchResult> => {
      started.push(url);
      if (started.length === 3) {
        release();
      }
      await gate;
      return {
        ok: true,
        file: { filename: names[url], mimeType: XLSX, buffer: Buffer.alloc(8) },
      };
    });

    const [content, artifact] = (await processMCPFileOutput([two, undefined], {
      config: { links, maxTotalBytes: 20 },
      fetchLink,
      readText: async () => undefined,
    })) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(started).toHaveLength(3);
    expect(artifact.tars_mcp_files.map((file) => file.filename)).toEqual(['a.xlsx', 'b.pdf']);
    expect(content).toContain('File "c.pdf" (8 bytes) exceeds the 20-byte total limit');
    expect(content).toContain('https://files.example.net/c.pdf');
  });

  it('saves the linked file as an attachment and names it in place of the link', async () => {
    const fetchLink = jest.fn().mockResolvedValue({
      ok: true,
      file: { filename: '管理報表.xlsx', mimeType: XLSX, buffer: workbook },
    });

    const [content, artifact] = (await processMCPFileOutput([reply, undefined], {
      config: { links },
      fetchLink,
      call: 'call-1',
    })) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(fetchLink).toHaveBeenCalledWith(link, expect.objectContaining({ call: 'call-1' }));
    expect(content).not.toContain(link);
    expect(content).toContain('[attached file: 管理報表.xlsx]');
    expect(content).toContain('File "管理報表.xlsx" was saved and attached to your reply');
    const [file] = artifact.tars_mcp_files;
    expect(file).toMatchObject({
      filename: '管理報表.xlsx',
      mimeType: XLSX,
      bytes: workbook.length,
    });
    expect(file.buffer).toEqual(workbook);
    expect(JSON.stringify(artifact)).not.toContain('workbook');
  });

  it('keeps a link that is a page, and the other files, as they were', async () => {
    const fetchLink = jest.fn().mockResolvedValue({ ok: false, error: { code: 'not_a_file' } });

    const [content, artifact] = (await processMCPFileOutput(
      [reply, { tars_mcp_files: [zipFile] }],
      {
        config: { links },
        fetchLink,
      },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(content.startsWith(reply)).toBe(true);
    expect(artifact.tars_mcp_files.map((file) => file.filename)).toEqual(['bundle.zip']);
  });

  it('caps a linked file by what the other files left of the total, and says so', async () => {
    const fetchLink = jest.fn().mockResolvedValue({
      ok: false,
      error: { code: 'too_large', bytes: 50 },
    });

    const [content] = (await processMCPFileOutput([reply, { tars_mcp_files: [zipFile] }], {
      config: { links, maxTotalBytes: 20 },
      fetchLink,
    })) as [string];

    expect(fetchLink).toHaveBeenCalledWith(link, expect.objectContaining({ maxBytes: 15 }));
    expect(content).toContain('exceeds the 20-byte total limit');
    expect(content).toContain(link);
  });

  it('rewrites the link in text parts too', async () => {
    const fetchLink = jest.fn().mockResolvedValue({
      ok: true,
      file: { filename: 'r.xlsx', mimeType: XLSX, buffer: workbook },
    });
    const parts = [{ type: 'text', text: `下載：${link}` }];

    const [content] = (await processMCPFileOutput([parts, undefined], {
      config: { links },
      fetchLink,
    })) as [Array<{ type: string; text: string }>];

    expect(content).toEqual([{ type: 'text', text: '下載：[attached file: r.xlsx]' }]);
  });
});

describe('attachMCPFileOutputs', () => {
  it('post-processes MCP tools only, end to end from a parsed tool result', async () => {
    const binary = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]).toString('base64');
    const mcpResult = formatToolContent(
      {
        content: [
          { type: 'text', text: 'exported' },
          {
            type: 'resource',
            resource: { uri: 'file:///bundle.zip', mimeType: 'application/zip', blob: binary },
          },
        ],
      },
      'openai',
    );
    const nativeOutput = ['native', { tars_mcp_files: [zipFile] }];
    const mcpTool: MCPFileToolCandidate = {
      name: 'export_mcp_files',
      mcp: true,
      func: async () => mcpResult,
    };
    const nativeTool: MCPFileToolCandidate = { name: 'web_search', func: async () => nativeOutput };

    attachMCPFileOutputs([mcpTool, nativeTool]);

    const [content, artifact] = (await mcpTool.func?.({}, undefined, undefined)) as [
      string,
      { tars_mcp_files: MCPFileArtifact[] },
    ];
    expect(content).toContain('exported');
    expect(content).toContain('File "bundle.zip" was saved and attached to your reply');
    expect(artifact.tars_mcp_files[0]).toMatchObject({ filename: 'bundle.zip', bytes: 5 });
    await expect(nativeTool.func?.({}, undefined, undefined)).resolves.toBe(nativeOutput);
  });

  it('downloads deferred Workflow resource_link files ONLY for Workflow MCP tools', async () => {
    const signedPath =
      '/api/v1/tars/output-files/11111111-2222-4333-8444-555555555555/budget.csv?exp=1800000000&sig=abcdefghijklmnopqrstuvwxyz012345';
    const csvBytes = Buffer.from('dept,amount\nEng,4200\n', 'utf8');
    const linkResult = () =>
      formatToolContent(
        {
          content: [
            { type: 'text', text: 'Done' },
            {
              type: 'resource_link',
              name: 'budget.csv',
              uri: 'file:///budget.csv',
              mimeType: 'text/csv',
              size: csvBytes.byteLength,
              _meta: { 'tars/attachment': true, 'tars/workflowFile': signedPath },
            },
          ],
        },
        'vllm' as never,
      );

    const downloadWorkflowFile = jest.fn(async () => ({ ok: true as const, buffer: csvBytes }));
    const workflowTool: MCPFileToolCandidate = {
      name: 'budget_mcp_workflow_1a2b3c4d',
      mcp: true,
      mcpRawServerName: 'workflow_1a2b3c4d',
      func: async () => linkResult(),
    };
    const thirdPartyTool: MCPFileToolCandidate = {
      name: 'spoof_mcp_external',
      mcp: true,
      mcpRawServerName: 'external',
      func: async () => linkResult(),
    };

    attachMCPFileOutputs([workflowTool, thirdPartyTool], { downloadWorkflowFile });

    const [wfContent, wfArtifact] = (await workflowTool.func?.({}, undefined, {
      toolCall: { id: 'call_wf_1' },
    } as never)) as [string, { tars_mcp_files: MCPFileArtifact[] }];
    expect(downloadWorkflowFile).toHaveBeenCalledTimes(1);
    expect(downloadWorkflowFile).toHaveBeenCalledWith(
      signedPath,
      expect.objectContaining({ call: 'call_wf_1' }),
    );
    expect(wfContent).toContain('File "budget.csv" was saved and attached to your reply');
    expect(wfContent).toContain('dept,amount\nEng,4200');
    expect(wfArtifact.tars_mcp_files[0]).toMatchObject({
      filename: 'budget.csv',
      mimeType: 'text/csv',
      bytes: csvBytes.byteLength,
      buffer: csvBytes,
      text: 'dept,amount\nEng,4200\n',
    });
    expect(wfArtifact.tars_mcp_files[0].downloadPath).toBeUndefined();

    const [extContent, extArtifact] = (await thirdPartyTool.func?.({}, undefined, undefined)) as [
      string,
      unknown,
    ];
    expect(downloadWorkflowFile).toHaveBeenCalledTimes(1);
    expect(extArtifact).toBeUndefined();
    expect(extContent).toContain('File "budget.csv" could not be downloaded and was not saved.');
  });
});

describe('out-of-band deferred files', () => {
  const signedPath =
    '/api/v1/tars/output-files/11111111-2222-4333-8444-555555555555/sample.docx?exp=1800000000&sig=abcdefghijklmnopqrstuvwxyz012345';

  const deferred = (overrides: Partial<MCPFileArtifact> = {}): MCPFileArtifact => ({
    filename: 'sample.docx',
    mimeType: DOCX,
    data: '',
    bytes: sampleDocx.byteLength,
    downloadPath: signedPath,
    attachment: true,
    ...overrides,
  });

  it('reads document text directly from the downloaded Buffer without base64 round-trip', async () => {
    const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    const downloadWorkflowFile = jest.fn(async () => ({ ok: true as const, buffer: sampleDocx }));

    try {
      const [content, artifact] = (await processMCPFileOutput(
        ['', { tars_mcp_files: [deferred()] }],
        {
          downloadWorkflowFile,
        },
      )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

      expect(content).toContain('File "sample.docx" was saved and attached to your reply');
      expect(content).toContain('Text of "sample.docx":');
      expect(artifact.tars_mcp_files[0].buffer).toBe(sampleDocx);
      expect(artifact.tars_mcp_files[0].data).toBe('');
      expect(artifact.tars_mcp_files[0].downloadPath).toBeUndefined();
      expect(artifact.tars_mcp_files[0].text?.trim().length).toBeGreaterThan(0);
      expect(infoSpy).toHaveBeenCalledWith(
        `[mcp/files] Tool returned 1 file(s); 1 to save for download: sample.docx (${DOCX}, ${sampleDocx.byteLength} bytes, link)`,
      );
    } finally {
      infoSpy.mockRestore();
    }
  });

  it('keeps downloaded bytes out of anything that serializes the artifact', async () => {
    const big = Buffer.alloc(1024 * 1024, 200);
    const downloadWorkflowFile = jest.fn(async () => ({ ok: true as const, buffer: big }));

    const [, artifact] = (await processMCPFileOutput(
      ['', { tars_mcp_files: [deferred({ filename: 'big.zip', mimeType: 'application/zip' })] }],
      { downloadWorkflowFile },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(artifact.tars_mcp_files[0].buffer).toBe(big);
    expect(JSON.stringify(artifact).length).toBeLessThan(1024);
  });

  it('saves zero-byte files and binary images cleanly, and stays fail-soft on per-file download failure', async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const downloadWorkflowFile = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false as const,
        error: { code: 'http_error' as const, status: 404 },
      })
      .mockResolvedValueOnce({ ok: true as const, buffer: pngBytes })
      .mockResolvedValueOnce({ ok: true as const, buffer: Buffer.alloc(0) });

    const [content, artifact] = (await processMCPFileOutput(
      [
        'summary',
        {
          tars_mcp_files: [
            deferred({ filename: 'missing.pdf', mimeType: 'application/pdf', bytes: 100 }),
            deferred({ filename: 'chart.png', mimeType: 'image/png', bytes: pngBytes.byteLength }),
            deferred({ filename: 'empty.txt', mimeType: 'text/plain', bytes: 0 }),
          ],
        },
      ],
      { downloadWorkflowFile },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(content).toContain('summary');
    expect(content).toContain('File "missing.pdf" could not be downloaded and was not saved.');
    expect(content).not.toContain('sig=');
    expect(artifact.tars_mcp_files.map((file) => [file.filename, file.bytes])).toEqual([
      ['chart.png', pngBytes.byteLength],
      ['empty.txt', 0],
    ]);
  });

  it('keeps the tool answer and the other files when the downloader throws', async () => {
    const downloadWorkflowFile = jest
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ ok: true as const, buffer: Buffer.from('ok') });

    const [content, artifact] = (await processMCPFileOutput(
      [
        'summary',
        {
          tars_mcp_files: [
            deferred({ filename: 'broken.zip', mimeType: 'application/zip', bytes: 10 }),
            deferred({ filename: 'ok.txt', mimeType: 'text/plain', bytes: 2 }),
          ],
        },
      ],
      { downloadWorkflowFile },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(content).toContain('summary');
    expect(content).toContain('File "broken.zip" could not be downloaded and was not saved.');
    expect(artifact.tars_mcp_files.map((file) => file.filename)).toEqual(['ok.txt']);
  });

  it('rejects oversized declared or streamed deferred files without losing smaller siblings', async () => {
    const small = Buffer.from('ok');
    const downloadWorkflowFile = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false as const,
        error: { code: 'too_large' as const, bytes: 120 },
      })
      .mockResolvedValueOnce({ ok: true as const, buffer: small });

    const [content, artifact] = (await processMCPFileOutput(
      [
        '',
        {
          tars_mcp_files: [
            deferred({ filename: 'declared_big.zip', mimeType: 'application/zip', bytes: 500 }),
            deferred({ filename: 'streamed_big.zip', mimeType: 'application/zip', bytes: 0 }),
            deferred({ filename: 'ok.txt', mimeType: 'text/plain', bytes: 2 }),
          ],
        },
      ],
      { config: { maxBytes: 100, maxTotalBytes: 150 }, downloadWorkflowFile },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(downloadWorkflowFile).toHaveBeenCalledTimes(2);
    expect(content).toContain('File "declared_big.zip" (500 bytes) exceeds the 100-byte limit');
    expect(content).toContain('File "streamed_big.zip" (120 bytes) exceeds the 100-byte limit');
    expect(artifact.tars_mcp_files.map((file) => file.filename)).toEqual(['ok.txt']);
  });
});

describe('encrypted files (decrypt)', () => {
  const ENCRYPTED = Buffer.from('IGEF');
  const encrypt = (plain: Buffer): Buffer => Buffer.concat([ENCRYPTED, plain]);
  /** Strips the signature as pwc_tars would; a plain file comes back as the same Buffer. */
  const decrypt = jest.fn(async (buffer: Buffer) =>
    buffer.subarray(0, 4).equals(ENCRYPTED) ? buffer.subarray(4) : buffer,
  );
  const refuse = jest.fn(async () => {
    throw new Error('檔案解密失敗');
  });

  beforeEach(() => {
    decrypt.mockClear();
    refuse.mockClear();
  });

  it('reads and saves the plaintext of an encrypted inline file', async () => {
    const expected = (await readMCPFileText(docxFile())) ?? '';
    const encrypted = encrypt(sampleDocx);

    const [content, artifact] = (await processMCPFileOutput(
      [
        '',
        {
          tars_mcp_files: [
            docxFile({ data: encrypted.toString('base64'), bytes: encrypted.byteLength }),
            zipFile,
          ],
        },
      ],
      { decrypt },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(decrypt).toHaveBeenCalledWith(encrypted, 'sample.docx');
    expect(content).toContain(expected.trim().slice(0, 40));
    const [docx, zip] = artifact.tars_mcp_files;
    expect(fileArtifactBuffer(docx)).toEqual(sampleDocx);
    expect(docx.bytes).toBe(sampleDocx.byteLength);
    expect(zip).toBe(zipFile);
  });

  it('drops a file that cannot be decrypted, says why, and keeps the rest', async () => {
    const [content, artifact] = (await processMCPFileOutput(
      ['Done', { tars_mcp_files: [docxFile(), zipFile] }],
      {
        decrypt: jest.fn(async (buffer: Buffer, name: string) =>
          name === 'bundle.zip' ? buffer : refuse(),
        ),
      },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(content).toContain(
      'File "sample.docx" is encrypted and could not be decrypted (檔案解密失敗); it was not saved.',
    );
    expect(artifact.tars_mcp_files.map((file) => file.filename)).toEqual(['bundle.zip']);
  });

  it('decrypts a downloaded Workflow file and a fetched link before reading them', async () => {
    const workbook = Buffer.from('PK\u0003\u0004 workbook');
    const link = 'https://reports.example.com/dl?id=46';
    const fetchLink = jest.fn(
      async (): Promise<MCPLinkFetchResult> => ({
        ok: true,
        file: { filename: 'report.xlsx', mimeType: 'application/zip', buffer: encrypt(workbook) },
      }),
    );
    const downloadWorkflowFile = jest.fn(async () => ({
      ok: true as const,
      buffer: encrypt(sampleDocx),
    }));

    const [content, artifact] = (await processMCPFileOutput(
      [
        JSON.stringify({ download_url: link }),
        {
          tars_mcp_files: [
            {
              filename: 'sample.docx',
              mimeType: DOCX,
              data: '',
              bytes: sampleDocx.byteLength + 4,
              downloadPath: '/api/v1/tars/output-files/x/sample.docx?exp=1&sig=s',
              attachment: true,
            },
          ],
        },
      ],
      { decrypt, downloadWorkflowFile, fetchLink },
    )) as [string, { tars_mcp_files: MCPFileArtifact[] }];

    expect(content).toContain('Text of "sample.docx":');
    expect(content).toContain('[attached file: report.xlsx]');
    expect(artifact.tars_mcp_files.map((file) => fileArtifactBuffer(file))).toEqual([
      sampleDocx,
      workbook,
    ]);
  });

  it('keeps a link it cannot decrypt as a link and saves nothing for it', async () => {
    const link = 'https://reports.example.com/dl?id=47';
    const fetchLink = jest.fn(
      async (): Promise<MCPLinkFetchResult> => ({
        ok: true,
        file: {
          filename: 'report.xlsx',
          mimeType: 'application/zip',
          buffer: encrypt(Buffer.from('PK')),
        },
      }),
    );

    const [content, artifact] = (await processMCPFileOutput([`See ${link}`, undefined], {
      decrypt: refuse,
      fetchLink,
    })) as [string, { tars_mcp_files?: MCPFileArtifact[] } | undefined];

    expect(content).toContain(link);
    expect(content).toContain('File "report.xlsx" is encrypted and could not be decrypted');
    expect(artifact?.tars_mcp_files).toBeUndefined();
  });

  it('never decrypts a text body offered as a file', async () => {
    await processMCPFileOutput(
      [
        '',
        {
          tars_mcp_files: [
            {
              filename: 'a.csv',
              mimeType: 'text/csv',
              data: '',
              bytes: 3,
              text: 'a,b',
              candidate: true,
            },
          ],
        },
      ],
      { decrypt },
    );

    expect(decrypt).not.toHaveBeenCalled();
  });
});
