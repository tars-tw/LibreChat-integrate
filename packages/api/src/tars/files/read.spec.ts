jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import { Readable } from 'stream';
import type { TarsAttachmentReaderDeps } from './read';
import type { TarsDownloadableFile } from './route';
import { TarsFileDecryptionError } from '~/tars/decryption/client';
import { createTarsAttachmentReader } from './read';

type StoredFile = TarsDownloadableFile & { type?: string };

const FILE: StoredFile = {
  file_id: 'pdf-1',
  filename: 'report.pdf',
  type: 'application/pdf',
  source: 'local',
};
const NAMED = { id: 'pdf-1', filename: 'report.pdf' };

function reader(overrides: Partial<TarsAttachmentReaderDeps<StoredFile>> = {}) {
  const findFile = jest.fn(async (id: string, user: string) =>
    id === 'pdf-1' && user === 'user-1' ? FILE : null,
  );
  const openStream = jest.fn(async () => Readable.from([Buffer.from('%PDF'), Buffer.from('-1.4')]));
  return createTarsAttachmentReader({ findFile, openStream, ...overrides });
}

const withFile = (file: Partial<StoredFile>) => ({
  findFile: async () => ({ ...FILE, ...file }),
});

describe('createTarsAttachmentReader', () => {
  it("reads the owner's file and nobody else's", async () => {
    const read = reader();

    await expect(read(NAMED, 'user-1', 100)).resolves.toEqual({
      data: Buffer.from('%PDF-1.4'),
      type: 'application/pdf',
    });
    await expect(read(NAMED, 'user-2', 100)).rejects.toThrow('no longer stored');
  });

  it('has nothing to send of an upload that kept only its text', async () => {
    await expect(reader(withFile({ source: 'text' }))(NAMED, 'user-1', 100)).rejects.toThrow(
      'no longer stored',
    );
  });

  it('stops at the limit, whatever size was recorded', async () => {
    const stream = Readable.from([Buffer.alloc(6), Buffer.alloc(6), Buffer.alloc(6)]);
    const openStream = jest.fn(async () => stream);

    await expect(
      reader({ ...withFile({ bytes: 3 }), openStream })(NAMED, 'user-1', 10),
    ).rejects.toThrow('too large');
    expect(stream.destroyed).toBe(true);

    openStream.mockClear();
    await expect(
      reader({ ...withFile({ bytes: 11 }), openStream })(NAMED, 'user-1', 10),
    ).rejects.toThrow('too large');
    expect(openStream).not.toHaveBeenCalled();
  });

  it('sends a file stored encrypted in its readable form, or says why it cannot', async () => {
    const decrypt = jest.fn(async () => Buffer.from('plain'));

    const { data } = await reader({ decrypt })(NAMED, 'user-1', 100);

    expect(data.toString()).toBe('plain');
    expect(decrypt).toHaveBeenCalledWith(Buffer.from('%PDF-1.4'), 'report.pdf');
    const refuse = async () => {
      throw new TarsFileDecryptionError('請先設定個人權杖');
    };
    await expect(reader({ decrypt: refuse })(NAMED, 'user-1', 100)).rejects.toThrow('個人權杖');
  });

  it('never shows the model where a file is stored', async () => {
    const openStream = async () => {
      throw new Error('ENOENT: /app/uploads/user-1/pdf-1__report.pdf');
    };

    await expect(reader({ openStream })(NAMED, 'user-1', 100)).rejects.toThrow(
      /^"report\.pdf" could not be read, so nothing was sent\.$/,
    );
  });

  it.each([
    [undefined, 'application/octet-stream'],
    ['application/vnd.librechat.custom.s2p', 'application/octet-stream'],
    ['text/plain, x', 'application/octet-stream'],
    ['image/png', 'image/png'],
  ])('sends the stored type %s as %s', async (type, sent) => {
    expect((await reader(withFile({ type }))(NAMED, 'user-1', 100)).type).toBe(sent);
  });
});
