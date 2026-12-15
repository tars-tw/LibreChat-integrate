import { logger } from '@librechat/data-schemas';
import { FileContext } from 'librechat-data-provider';
import type { MCPFileArtifact } from '../types';
import type { MCPToolFileRecord } from './save';
import { withFileBuffer } from './artifact';
import { saveMCPToolFiles } from './save';

const file = (filename: string, text?: string): MCPFileArtifact => ({
  filename,
  mimeType: 'application/pdf',
  data: Buffer.from(`%PDF ${filename}`).toString('base64'),
  bytes: 5 + filename.length,
  ...(text ? { text } : {}),
});

const target = { messageId: 'msg-1', conversationId: 'convo-1', toolCallId: 'call-1' };

describe('saveMCPToolFiles', () => {
  it('stores each file under a fresh id and attaches it to the reply', async () => {
    const persist = jest.fn(async (buffer: Buffer, record: MCPToolFileRecord) => ({
      ...record,
      filepath: `/uploads/${record.file_id}`,
      written: buffer.toString(),
    }));

    const saved = await Promise.all(
      saveMCPToolFiles([file('a.pdf', 'page one'), file('../b.pdf')], persist, target),
    );

    expect(persist).toHaveBeenCalledTimes(2);
    const [first, second] = saved;
    expect(first).toMatchObject({
      ...target,
      filename: 'a.pdf',
      type: 'application/pdf',
      context: FileContext.mcp_tool,
      text: 'page one',
      written: '%PDF a.pdf',
    });
    expect(second?.filename).toBe('b.pdf');
    expect(second).not.toHaveProperty('text');
    expect(first?.file_id).not.toBe(second?.file_id);
  });

  it('resolves a failed save to null without holding up the others', async () => {
    const persist = jest
      .fn<Promise<MCPToolFileRecord>, [Buffer, MCPToolFileRecord]>()
      .mockRejectedValueOnce(new Error('disk full'))
      .mockImplementationOnce(async (_buffer, record) => record);

    const saved = await Promise.all(
      saveMCPToolFiles([file('a.pdf'), file('b.pdf')], persist, target),
    );

    expect(saved[0]).toBeNull();
    expect(saved[1]?.filename).toBe('b.pdf');
  });

  it('never saves a text candidate or an unfetched download link', async () => {
    const persist = jest.fn(async (_buffer: Buffer, record: MCPToolFileRecord) => record);

    const saved = await Promise.all(
      saveMCPToolFiles(
        [
          { ...file('notes.md'), candidate: true },
          {
            filename: 'unfetched.pdf',
            mimeType: 'application/pdf',
            data: '',
            bytes: 100,
            downloadPath:
              '/api/v1/tars/output-files/11111111-2222-4333-8444-555555555555/a.pdf?exp=1&sig=1234567890123456',
          },
          file('a.pdf'),
        ],
        persist,
        target,
      ),
    );

    expect(persist).toHaveBeenCalledTimes(1);
    expect(saved.map((entry) => entry?.filename)).toEqual(['a.pdf']);
  });

  it('saves buffer-backed artifacts directly without base64 decoding, including empty files', async () => {
    const raw = Buffer.from([0x01, 0x02, 0x03, 0x04]);
    const persist = jest.fn(async (buffer: Buffer, record: MCPToolFileRecord) => ({
      ...record,
      written: buffer,
    }));

    const saved = await Promise.all(
      saveMCPToolFiles(
        [
          {
            filename: 'raw.bin',
            mimeType: 'application/octet-stream',
            data: '',
            buffer: raw,
            bytes: 4,
          },
          {
            filename: 'empty.txt',
            mimeType: 'text/plain',
            data: '',
            buffer: Buffer.alloc(0),
            bytes: 0,
          },
        ],
        persist,
        target,
      ),
    );

    expect(persist).toHaveBeenCalledTimes(2);
    expect(saved[0]?.written).toBe(raw);
    expect(saved[0]?.bytes).toBe(4);
    expect(saved[1]?.written).toEqual(Buffer.alloc(0));
    expect(saved[1]?.bytes).toBe(0);
  });

  it('does not save a copied artifact that lost its downloaded bytes as an empty file', async () => {
    const persist = jest.fn(async (_buffer: Buffer, record: MCPToolFileRecord) => record);
    const downloaded = withFileBuffer(
      { filename: 'big.zip', mimeType: 'application/zip' },
      Buffer.from('bytes'),
    );

    const saved = await Promise.all(
      saveMCPToolFiles([downloaded, { ...downloaded }], persist, target),
    );

    expect(persist).toHaveBeenCalledTimes(1);
    expect(saved[0]).toMatchObject({ filename: 'big.zip', bytes: 5 });
    expect(saved[1]).toBeNull();
  });

  it('has nothing to save without files', () => {
    expect(saveMCPToolFiles(undefined, jest.fn(), target)).toEqual([]);
  });

  it('warns and resolves to null when storage returns nothing, and logs saved file details', async () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    const persist = jest
      .fn<Promise<MCPToolFileRecord | null>, [Buffer, MCPToolFileRecord]>()
      .mockResolvedValueOnce(null)
      .mockImplementationOnce(async (_buffer, record) => record);

    try {
      const saved = await Promise.all(
        saveMCPToolFiles([file('dropped.pdf'), file('kept.pdf')], persist, target),
      );

      expect(saved[0]).toBeNull();
      expect(saved[1]?.filename).toBe('kept.pdf');
      expect(warnSpy).toHaveBeenCalledWith(
        '[mcp/files] Storage did not save "dropped.pdf"; no attachment for it',
      );
      expect(infoSpy).toHaveBeenCalledWith(
        expect.stringMatching(
          /^\[mcp\/files\] Saved "kept\.pdf" for download: file_id=.+ type=application\/pdf bytes=13 conversation=convo-1 message=msg-1 toolCall=call-1$/,
        ),
      );
    } finally {
      warnSpy.mockRestore();
      infoSpy.mockRestore();
    }
  });
});
