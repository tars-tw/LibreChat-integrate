import { randomUUID } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import { FileContext, FileSources, tarsConfigSchema } from 'librechat-data-provider';
import type {
  TTarsConfig,
  TTarsMessageTrace,
  TTarsReplayFile,
  TTarsReplayFilesConfig,
  TTarsReplayFileSource,
} from 'librechat-data-provider';
import type { IMongoFile } from '@librechat/data-schemas';
import type { TarsReplayThread } from './thread';
import { createRecordExists, withStoredUploadCleanup } from '~/files/orphan';
import { resolveDownloadPath, stripCacheBust } from '~/storage/path';
import { getStorageMetadata } from '~/storage/metadata';
import { sanitizeFilename } from '~/utils/files';
import { fileIdsOf } from './thread';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULTS: TTarsReplayFilesConfig = tarsConfigSchema.parse({}).replayFiles;

export const tarsReplayFilesConfig = (tars?: Partial<TTarsConfig> | null): TTarsReplayFilesConfig =>
  tars?.replayFiles ?? DEFAULTS;

/** The stored fields a copy is made from. */
export type TarsReplayStoredFile = Pick<
  IMongoFile,
  | 'file_id'
  | 'filename'
  | 'filepath'
  | 'storageKey'
  | 'bytes'
  | 'type'
  | 'source'
  | 'width'
  | 'height'
  | 'textFormat'
  | 'status'
  | 'llmDeliveryPath'
  | 'metadata'
> & { user?: unknown };

/** Where LibreChat itself keeps the bytes, so they can be read back; `text` keeps none. */
const READABLE_SOURCES: ReadonlySet<string> = new Set([
  FileSources.text,
  FileSources.local,
  FileSources.s3,
  FileSources.cloudfront,
  FileSources.azure_blob,
  FileSources.firebase,
]);

const sourceOf = (file: TarsReplayStoredFile): string => file.source || FileSources.local;

/** The files to copy, where each belongs, and the names of those that cannot come along. */
export interface TarsReplayFilePlan {
  files: Map<string, TarsReplayStoredFile>;
  question: string[];
  /** The earlier messages' files, by message id. */
  earlier: Map<string, string[]>;
  missing: { question: string[]; earlier: string[] };
}

type Named = { id: string | null; filename: string };

/** Every file the audited turn could read, by its trace, in the order it names them. */
function tracedFiles(trace: TTarsMessageTrace): { question: Named[]; all: Named[] } {
  const question: Named[] = [];
  const all: Named[] = [];
  for (const { payload } of trace.trace) {
    for (const file of payload?.payload?.upload_files ?? []) {
      question.push({ id: file?.file_id ?? null, filename: file?.filename ?? '' });
    }
    for (const file of payload?.documents ?? []) {
      all.push({ id: file?.file_id ?? null, filename: file?.filename ?? '' });
    }
  }
  return { question, all: [...question, ...all] };
}

/**
 * Chooses what to copy. The trace is the authority: a file it does not name is never copied, even
 * when a message of the conversation holds it. While LibreChat still holds the conversation, its
 * owner must own the file too; after that the trace alone decides, as for the panel's downloads.
 * The question's own files come first, so they are the last to be dropped for size.
 */
export async function planTarsReplayFiles({
  trace,
  thread,
  findFiles,
  maxTotalBytes,
}: {
  trace: TTarsMessageTrace;
  thread: TarsReplayThread | null;
  findFiles: (fileIds: string[]) => Promise<TarsReplayStoredFile[] | null>;
  maxTotalBytes: number;
}): Promise<TarsReplayFilePlan> {
  const traced = tracedFiles(trace);
  const names = new Map<string, string>();
  for (const { id, filename } of traced.all) {
    if (id && !names.get(id)) {
      names.set(id, filename || id);
    }
  }
  const question = new Set(
    [...traced.question.map(({ id }) => id), ...(thread?.question.fileIds ?? [])].filter(
      (id): id is string => id != null && names.has(id),
    ),
  );
  const earlier = new Map<string, string[]>();
  const placed = new Set<string>();
  for (const { messageId, files } of thread?.earlier ?? []) {
    const ids = fileIdsOf(files).filter((id) => names.has(id));
    ids.forEach((id) => placed.add(id));
    if (ids.length > 0) {
      earlier.set(messageId, ids);
    }
  }

  const stored = new Map(
    (names.size > 0 ? ((await findFiles([...names.keys()])) ?? []) : []).map((file) => [
      file.file_id,
      file,
    ]),
  );
  const files = new Map<string, TarsReplayStoredFile>();
  const missing = { question: new Set<string>(), earlier: new Set<string>() };
  let room = maxTotalBytes;
  for (const id of new Set([...question, ...names.keys()])) {
    const file = stored.get(id);
    const fits =
      file != null &&
      READABLE_SOURCES.has(sourceOf(file)) &&
      (thread == null || String(file.user) === thread.owner) &&
      (question.has(id) || placed.has(id)) &&
      (file.bytes ?? 0) <= room;
    if (fits) {
      files.set(id, file);
      room -= file.bytes ?? 0;
      continue;
    }
    missing[question.has(id) ? 'question' : 'earlier'].add(names.get(id) ?? id);
  }
  /** A file named without an id was never LibreChat's to copy. */
  for (const { id, filename } of traced.all) {
    if (!id && filename) {
      missing.earlier.add(filename);
    }
  }
  const held = (ids: Iterable<string>) => [...ids].filter((id) => files.has(id));
  return {
    files,
    question: held(question),
    earlier: new Map([...earlier].map(([messageId, ids]) => [messageId, held(ids)])),
    missing: { question: [...missing.question], earlier: [...missing.earlier] },
  };
}

export function countTarsReplayFiles({
  files,
  question,
  missing,
}: TarsReplayFilePlan): TTarsReplayFileSource {
  return {
    question: question.length,
    earlier: files.size - question.length,
    missing,
  };
}

type StorageRequest = { user?: { id?: string; tenantId?: string } };
type CleanupOptions = Parameters<typeof withStoredUploadCleanup>[0];

export interface TarsReplayFileDeps<TRequest extends StorageRequest> {
  findFiles: (fileIds: string[]) => Promise<TarsReplayStoredFile[] | null>;
  /** The text kept beside a file, which listings leave out. */
  readText: (fileId: string) => Promise<string | null | undefined>;
  getStorage: (source: string) => {
    getDownloadStream?:
      | ((req: TRequest, filepath: string) => Promise<NodeJS.ReadableStream>)
      | null;
    saveBuffer?:
      | ((params: {
          userId: string;
          fileName: string;
          buffer: Buffer;
          basePath: string;
          tenantId?: string;
        }) => Promise<string>)
      | null;
    deleteFile?: ReturnType<CleanupOptions['resolveDeleteFile']>;
  };
  /** The storage new files of this kind go to. */
  chooseSource: (req: TRequest, isImage: boolean) => string;
  findFileById: Parameters<typeof createRecordExists>[0];
  createFile: (data: Partial<IMongoFile>, disableTTL: boolean) => Promise<IMongoFile | null>;
  /** The deployment's own retention deadline, when it has one. */
  getRetentionExpiry: (req: TRequest) => Promise<{ expiredAt?: Date | null }>;
}

/** Reads no more than a replay may copy in all, whatever size the record claims. */
async function readBytes(stream: NodeJS.ReadableStream, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer);
    size += bytes.length;
    if (size > limit) {
      throw new Error('The stored file is larger than a replay may copy');
    }
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

const extensionOf = (filepath: string): string =>
  /\.[a-z0-9]{1,8}$/i.exec(stripCacheBust(filepath))?.[0] ?? '';

/** How a message and the composer refer to a file. */
const toReplayFile = (file: IMongoFile): TTarsReplayFile => ({
  file_id: file.file_id,
  filename: file.filename,
  filepath: file.filepath,
  type: file.type,
  bytes: file.bytes,
  ...(file.width != null && { width: file.width }),
  ...(file.height != null && { height: file.height }),
  ...(file.source && { source: file.source as FileSources }),
  ...(file.llmDeliveryPath && {
    llmDeliveryPath: file.llmDeliveryPath as TTarsReplayFile['llmDeliveryPath'],
  }),
});

async function copyFile<TRequest extends StorageRequest>(
  req: TRequest,
  file: TarsReplayStoredFile,
  { expiredAt, maxBytes }: { expiredAt: Date; maxBytes: number },
  deps: TarsReplayFileDeps<TRequest>,
): Promise<TTarsReplayFile> {
  const userId = req.user?.id ?? '';
  const tenantId = req.user?.tenantId;
  const file_id = randomUUID();
  const { routingMimeType, destinationChosen } = file.metadata ?? {};
  const text = await deps.readText(file.file_id);
  const record = {
    file_id,
    user: userId,
    ...(tenantId && { tenantId }),
    filename: file.filename,
    type: file.type,
    bytes: file.bytes,
    object: 'file',
    embedded: false,
    usage: 0,
    context: FileContext.tars_replay,
    expiredAt,
    ...(file.width != null && { width: file.width }),
    ...(file.height != null && { height: file.height }),
    ...(text != null && { text }),
    ...(file.textFormat && { textFormat: file.textFormat }),
    ...(file.status === 'ready' && { status: file.status }),
    ...(file.llmDeliveryPath && { llmDeliveryPath: file.llmDeliveryPath }),
    ...((routingMimeType || destinationChosen != null) && {
      metadata: {
        ...(routingMimeType && { routingMimeType }),
        ...(destinationChosen != null && { destinationChosen }),
      },
    }),
  } as unknown as Partial<IMongoFile>;

  const save = async (data: Partial<IMongoFile>): Promise<TTarsReplayFile> => {
    const saved = await deps.createFile({ ...record, ...data }, true);
    if (!saved) {
      throw new Error('The file record was not created');
    }
    return toReplayFile(saved);
  };
  if (sourceOf(file) === FileSources.text) {
    if ((file.bytes ?? 0) > maxBytes) {
      throw new Error('File exceeds the replay size limit');
    }
    return save({ source: FileSources.text, filepath: file.filepath });
  }

  const open = deps.getStorage(sourceOf(file)).getDownloadStream;
  if (!open) {
    throw new Error(`Storage ${sourceOf(file)} cannot be read`);
  }
  const buffer = await readBytes(await open(req, resolveDownloadPath(file)), maxBytes);
  const isImage = file.type?.startsWith('image/') === true;
  const source = deps.chooseSource(req, isImage);
  const storage = deps.getStorage(source);
  if (!storage.saveBuffer) {
    throw new Error(`Storage ${source} cannot be written`);
  }
  const filepath = await storage.saveBuffer({
    userId,
    tenantId,
    buffer,
    /** An image's path is also its URL, so it carries no user-given name. */
    fileName: isImage
      ? `${file_id}${extensionOf(file.filepath)}`
      : `${file_id}-${sanitizeFilename(file.filename)}`,
    basePath: isImage ? 'images' : 'uploads',
  });
  const location = { source, filepath, ...getStorageMetadata({ filepath, source }) };
  return withStoredUploadCleanup(
    {
      req,
      logger,
      recordExists: createRecordExists(deps.findFileById),
      resolveDeleteFile: () => storage.deleteFile,
      stored: { file_id, ...location },
      trackWrite: true,
    },
    (beginWrite) => {
      beginWrite();
      return save({ ...location, bytes: buffer.length } as Partial<IMongoFile>);
    },
  );
}

/**
 * Copies files to the caller, one at a time so a replay never holds more than one in memory. The
 * copies are the caller's own, so nothing that checks who a file belongs to needs an exception,
 * and they are removed after `retentionDays` even while a conversation still names them. A file
 * that cannot be copied is left out and named.
 */
export async function copyTarsReplayFiles<TRequest extends StorageRequest>(
  req: TRequest,
  files: readonly TarsReplayStoredFile[],
  { retentionDays, maxTotalBytes }: TTarsReplayFilesConfig,
  deps: TarsReplayFileDeps<TRequest>,
): Promise<{ copies: Map<string, TTarsReplayFile>; failed: string[] }> {
  const copies = new Map<string, TTarsReplayFile>();
  const failed: string[] = [];
  if (files.length === 0) {
    return { copies, failed };
  }
  const own = new Date(Date.now() + retentionDays * DAY_MS);
  const { expiredAt: theirs } = await deps.getRetentionExpiry(req);
  const expiredAt = theirs && theirs < own ? theirs : own;
  /** Counted as copied, since a record may claim fewer bytes than its file holds. */
  let room = maxTotalBytes;
  for (const file of files) {
    try {
      const copy = await copyFile(req, file, { expiredAt, maxBytes: room }, deps);
      room = Math.max(0, room - (copy.bytes ?? 0));
      copies.set(file.file_id, copy);
    } catch (error) {
      logger.error(`[tars/replay] Could not copy file ${file.file_id}`, error);
      failed.push(file.filename);
    }
  }
  return { copies, failed };
}
