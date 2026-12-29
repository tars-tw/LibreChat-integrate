import { logger } from '@librechat/data-schemas';
import { FileSources, isCustomFileType } from 'librechat-data-provider';
import type { TarsDownloadableFile } from './route';
import type { TarsDataFile } from './sign';
import { isTarsFileDecryptionError } from '~/tars/decryption/client';

const OCTET_STREAM = 'application/octet-stream';
const MIME_TYPE = /^[\w.+-]+\/[\w.+-]+$/;

/** An attachment could not be read; the message is written for the model. */
export class TarsAttachmentReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TarsAttachmentReadError';
  }
}

export interface TarsAttachmentContent {
  data: Buffer;
  /** The media type to send it under. */
  type: string;
}

/** Reads one of a user's stored attachments, up to `maxBytes`. */
export type TarsAttachmentReader = (
  file: TarsDataFile,
  userId: string,
  maxBytes: number,
) => Promise<TarsAttachmentContent>;

export interface TarsAttachmentReaderDeps<TFile extends TarsDownloadableFile> {
  /** The file with this id owned by this user, or null. */
  findFile: (fileId: string, userId: string) => Promise<TFile | null>;
  /** A readable stream of the file's bytes from whichever storage holds it. */
  openStream: (file: TFile) => Promise<NodeJS.ReadableStream>;
  /** Decrypts a file stored in its enterprise-encrypted form; anything else comes back as it is. */
  decrypt?: (data: Buffer, filename: string) => Promise<Buffer>;
}

const tooLarge = (filename: string): TarsAttachmentReadError =>
  new TarsAttachmentReadError(`"${filename}" is too large to send to this tool.`);

const gone = (filename: string): TarsAttachmentReadError =>
  new TarsAttachmentReadError(
    `"${filename}" is no longer stored on this system. Ask the user to attach it again.`,
  );

/** The stored size can be missing or wrong, so the stream itself is held to the limit. */
async function readUpTo(
  stream: NodeJS.ReadableStream,
  maxBytes: number,
  filename: string,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const part = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    total += part.length;
    if (total > maxBytes) {
      throw tooLarge(filename);
    }
    chunks.push(part);
  }
  return Buffer.concat(chunks, total);
}

/** An upload format an admin added is stored under a type of LibreChat's own. */
const sentType = (type: string | undefined): string =>
  type && MIME_TYPE.test(type) && !isCustomFileType(type) ? type : OCTET_STREAM;

/** Whether the model may read an error as it is; a storage error can name a path or a host. */
const isReadable = (error: unknown): boolean =>
  error instanceof TarsAttachmentReadError || isTarsFileDecryptionError(error);

/**
 * Reads attachments for a server LibreChat connects to itself, where no pwc_tars stands between to
 * download them. The owner is checked again here, as the download route does.
 */
export function createTarsAttachmentReader<TFile extends TarsDownloadableFile & { type?: string }>({
  findFile,
  openStream,
  decrypt,
}: TarsAttachmentReaderDeps<TFile>): TarsAttachmentReader {
  return async ({ id, filename }, userId, maxBytes) => {
    try {
      const file = await findFile(id, userId);
      if (!file || file.source === FileSources.text) {
        throw gone(filename);
      }
      if ((file.bytes ?? 0) > maxBytes) {
        throw tooLarge(filename);
      }
      const stored = await readUpTo(await openStream(file), maxBytes, filename);
      const data = decrypt ? await decrypt(stored, filename) : stored;
      return { data, type: sentType(file.type) };
    } catch (error) {
      if (isReadable(error)) {
        throw error;
      }
      logger.error(`[tars-files] Could not read attachment ${id} for a tool call`, error);
      throw new TarsAttachmentReadError(`"${filename}" could not be read, so nothing was sent.`);
    }
  };
}
