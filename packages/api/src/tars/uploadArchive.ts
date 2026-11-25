import path from 'path';
import { createHash } from 'crypto';
import { logger } from '@librechat/data-schemas';
import { isMessageFileUpload } from 'librechat-data-provider';
import { createReadStream, constants as fsConstants, promises as fs } from 'fs';
import { getTarsSysConfigValue } from './sysconfig';

/**
 * Archive copies of chat attachments for audit (e.g. a compliance review of what users submitted).
 *
 * Administrators list the agents whose chat attachments must be kept in the pwc_tars
 * sys_config row `AGENT_UPLOAD_ARCHIVE_FOLDERS` (系統管理 → 系統參數設定), one
 * `agent_id=absolute path` per line. When a user attaches a file in a chat with a listed
 * agent, the upload route copies it to
 *
 *   <path>/<TARS login>/<YYYY-MM-DD>/<HHmmss>_<file name>
 *
 * before normal processing, and appends one JSON line describing it (conversation, agent,
 * hash, ...) to `<path>/<TARS login>/.index.jsonl`. The copy is in addition to LibreChat's
 * own storage, which is untouched. Files an administrator uploads in the agent's settings
 * (knowledge files shared by every user) are not archived.
 *
 * The same folder is meant to be mounted read-only into Langflow and opened through
 * LANGFLOW_FOLDER_ROOTS, so a review workflow can list a user's files with the
 * 「TARS 本機資料夾」 node. That node skips hidden files, so the index stays out of its
 * listings, and skips files with several hard links, so the archive copies, never links.
 *
 * An upload for a listed agent is refused when the copy fails: an attachment the agent
 * used but the archive lacks would defeat the audit.
 */

export const UPLOAD_ARCHIVE_SYS_CONFIG_KEY = 'AGENT_UPLOAD_ARCHIVE_FOLDERS';
export const UPLOAD_ARCHIVE_INDEX_FILE = '.index.jsonl';
/** Shown to the user; listed in utils/files USER_FACING_UPLOAD_ERRORS so it is not masked. */
export const UPLOAD_ARCHIVE_FAILED_MESSAGE =
  '這個助手的附件必須歸檔，但歸檔失敗，請聯絡管理員。(attachment could not be archived)';

/** Never used as an archive root, whatever the row says (mirrors pwc_tars folders.py). */
const DENIED_PREFIXES = [
  '/etc',
  '/proc',
  '/sys',
  '/dev',
  '/boot',
  '/root',
  '/bin',
  '/sbin',
  '/lib',
  '/lib64',
  '/usr',
  '/run',
  '/var/run',
  '/var/lib',
  '/private/etc',
  '/private/var/db',
  '/System',
  '/app',
];
/** "=" or the full-width "＝" that a Chinese input method types. */
const SEPARATOR = /[=＝]/;
const AGENT_ID = /^[A-Za-z0-9_-]{1,128}$/;
/** Characters that cannot appear in a file or folder name on Linux, macOS or Windows shares. */
// eslint-disable-next-line no-control-regex -- control characters are exactly what must be stripped
const UNSAFE_NAME_CHARS = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
const MAX_SEGMENT_BYTES = 200;
/** Folder dates and file-name times follow this zone; containers usually run in UTC. */
const DEFAULT_TIME_ZONE = 'Asia/Taipei';

export interface UploadArchiveRules {
  /** agent id -> archive root */
  folders: Map<string, string>;
  /** Lines that were ignored, with the reason, for administrators. */
  problems: string[];
}

function isDenied(folder: string): boolean {
  return (
    folder === '/' ||
    DENIED_PREFIXES.some((prefix) => folder === prefix || folder.startsWith(`${prefix}/`))
  );
}

/** `agent_id=path` lines from the sys_config text; unusable lines are reported, not fatal. */
export function parseUploadArchiveRules(value: unknown): UploadArchiveRules {
  const folders = new Map<string, string>();
  const problems: string[] = [];
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.toUpperCase() === 'DEFAULT') {
    return { folders, problems };
  }
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    const number = index + 1;
    if (!line || line.startsWith('#')) {
      return;
    }
    const parts = line.split(SEPARATOR);
    if (parts.length < 2) {
      problems.push(`第 ${number} 行沒有「助手ID=路徑」：${line}`);
      return;
    }
    const agentId = parts[0].trim();
    const rawPath = parts.slice(1).join('=').trim();
    if (!AGENT_ID.test(agentId)) {
      problems.push(`第 ${number} 行的助手 ID 格式不正確：${agentId}`);
      return;
    }
    if (!path.posix.isAbsolute(rawPath)) {
      problems.push(`第 ${number} 行「${agentId}」的路徑必須是絕對路徑`);
      return;
    }
    const folder = path.posix
      .normalize(rawPath)
      .replace(/^\/+/, '/')
      .replace(/(.)\/+$/, '$1');
    if (isDenied(folder)) {
      problems.push(`第 ${number} 行「${agentId}」指向系統資料夾，不予使用`);
      return;
    }
    if (folders.has(agentId)) {
      problems.push(`第 ${number} 行的助手「${agentId}」重複，只採用第一個`);
      return;
    }
    folders.set(agentId, folder);
  });
  return { folders, problems };
}

/** The archive root configured for an agent, or null when its attachments are not archived. */
export async function getUploadArchiveFolder(agentId?: string | null): Promise<string | null> {
  if (!agentId) {
    return null;
  }
  const rules = parseUploadArchiveRules(await getTarsSysConfigValue(UPLOAD_ARCHIVE_SYS_CONFIG_KEY));
  if (rules.problems.length > 0) {
    logger.warn(`[uploadArchive] ${UPLOAD_ARCHIVE_SYS_CONFIG_KEY} has unusable lines`, {
      problems: rules.problems,
    });
  }
  return rules.folders.get(agentId) ?? null;
}

/** Cuts a UTF-8 string to `maxBytes` without splitting a character. */
function truncateBytes(text: string, maxBytes: number): string {
  let result = '';
  let bytes = 0;
  for (const char of text) {
    const size = Buffer.byteLength(char);
    if (bytes + size > maxBytes) {
      break;
    }
    result += char;
    bytes += size;
  }
  return result;
}

/**
 * One path segment that cannot climb out of its folder or hide itself: unsafe characters
 * become "_", leading dots are dropped, and the result stays within the byte limit
 * (keeping the extension of a file name).
 */
export function toSafeSegment(name: string, fallback: string): string {
  const cleaned = name
    .normalize('NFC')
    .replace(UNSAFE_NAME_CHARS, '_')
    .trim()
    .replace(/^\.+/, '')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }
  if (Buffer.byteLength(cleaned) <= MAX_SEGMENT_BYTES) {
    return cleaned;
  }
  const extension = path.extname(cleaned);
  const keepExtension = extension.length > 0 && Buffer.byteLength(extension) <= 20;
  const stem = keepExtension ? cleaned.slice(0, -extension.length) : cleaned;
  const budget = MAX_SEGMENT_BYTES - (keepExtension ? Buffer.byteLength(extension) : 0);
  return `${truncateBytes(stem, budget)}${keepExtension ? extension : ''}`;
}

function zonedParts(date: Date, timeZone: string): Record<string, string> {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

function archiveTimeZone(): string {
  const configured = process.env.UPLOAD_ARCHIVE_TIME_ZONE?.trim();
  if (configured) {
    try {
      new Intl.DateTimeFormat('en-CA', { timeZone: configured });
      return configured;
    } catch {
      logger.warn(
        `[uploadArchive] Unknown UPLOAD_ARCHIVE_TIME_ZONE "${configured}"; using ${DEFAULT_TIME_ZONE}`,
      );
    }
  }
  return DEFAULT_TIME_ZONE;
}

async function sha256Of(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export interface ArchiveUploadInput {
  /** Archive root from the sys_config row. */
  root: string;
  /** The uploaded file as multer stored it. */
  sourcePath: string;
  originalName: string;
  /** Name of the per-user folder (the TARS login). */
  userFolder: string;
  fileId: string;
  agentId: string;
  conversationId?: string | null;
  librechatUserId: string;
  tarsUserId?: string | null;
  mimeType?: string | null;
  now?: Date;
}

export interface ArchivedUpload {
  storedPath: string;
  /** Path below the archive root, as a reviewer sees it. */
  relativePath: string;
  sha256: string;
  size: number;
}

/** Appends JSON lines to a user's index in one write. */
async function appendIndexLines(userDir: string, entries: object[]): Promise<void> {
  // O_NOFOLLOW: an index replaced by a symlink must not make this append land elsewhere
  const index = await fs.open(
    path.join(userDir, UPLOAD_ARCHIVE_INDEX_FILE),
    fsConstants.O_WRONLY | fsConstants.O_APPEND | fsConstants.O_CREAT | fsConstants.O_NOFOLLOW,
    0o640,
  );
  try {
    await index.appendFile(entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
  } finally {
    await index.close();
  }
}

/** Copies one upload into the archive and records it in the user's index; throws on failure. */
export async function archiveUpload(input: ArchiveUploadInput): Promise<ArchivedUpload> {
  const now = input.now ?? new Date();
  /* The root must already exist: creating it would quietly write into the container
   * filesystem when the share is not mounted, which is the failure this must expose. */
  const rootStat = await fs.stat(input.root).catch(() => null);
  if (!rootStat?.isDirectory()) {
    throw new Error(`archive folder ${input.root} does not exist or is not a folder`);
  }
  const realRoot = await fs.realpath(input.root);

  const time = zonedParts(now, archiveTimeZone());
  const userFolder = toSafeSegment(input.userFolder, 'unknown-user');
  const userDir = path.join(realRoot, userFolder);
  const dayDir = path.join(userDir, `${time.year}-${time.month}-${time.day}`);
  /* A symlink planted inside the archive must not redirect the copy elsewhere. Each level
   * is checked before anything is created below it, so a refused path leaves no trace. */
  for (const dir of [userDir, dayDir]) {
    await fs.mkdir(dir, { recursive: true });
    if (!isInside(await fs.realpath(dir), realRoot)) {
      throw new Error(`archive folder for ${userFolder} resolves outside ${input.root}`);
    }
  }

  const baseName = toSafeSegment(input.originalName, 'file');
  const stamp = `${time.hour}${time.minute}${time.second}`;
  const candidates = [
    `${stamp}_${baseName}`,
    toSafeSegment(`${stamp}_${input.fileId.slice(0, 8)}_${baseName}`, `${stamp}_${input.fileId}`),
  ];
  let storedPath = '';
  for (const candidate of candidates) {
    const target = path.join(dayDir, candidate);
    try {
      // COPYFILE_EXCL: never overwrite an earlier upload with the same name and second
      await fs.copyFile(input.sourcePath, target, fsConstants.COPYFILE_EXCL);
      storedPath = target;
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
    }
  }
  if (!storedPath) {
    throw new Error(`archive already holds ${baseName} for ${userFolder} at ${stamp}`);
  }

  try {
    const [sha256, stat] = await Promise.all([sha256Of(storedPath), fs.stat(storedPath)]);
    const relativePath = path.relative(realRoot, storedPath).split(path.sep).join('/');
    const entry = {
      event: 'archived',
      archived_at: now.toISOString(),
      path: relativePath,
      original_name: input.originalName,
      size: stat.size,
      sha256,
      mime_type: input.mimeType ?? null,
      agent_id: input.agentId,
      conversation_id: input.conversationId ?? null,
      file_id: input.fileId,
      tars_login: input.userFolder,
      tars_user_id: input.tarsUserId ?? null,
      librechat_user_id: input.librechatUserId,
    };
    await appendIndexLines(userDir, [entry]);
    return { storedPath, relativePath, sha256, size: stat.size };
  } catch (error) {
    // Without its index line the copy cannot be traced to a conversation; do not leave it
    await fs.unlink(storedPath).catch(() => undefined);
    throw error;
  }
}

/** The request fields {@link archiveAgentChatUpload} reads. */
export interface ArchiveUploadRequest {
  user: { id: string; username?: string | null; tarsId?: string | null; provider?: string | null };
  file: { path: string; originalname: string; mimetype?: string | null };
  file_id?: string;
}

export interface ArchiveUploadMetadata {
  agent_id?: string | null;
  message_file?: boolean | string | null;
  conversationId?: string | null;
  file_id?: string | null;
}

/** Thrown when a listed agent's attachment could not be archived; the upload must stop. */
export class UploadArchiveError extends Error {
  userErrorStatusCode = 500;
  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = 'UploadArchiveError';
    if (options?.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

/** The per-user folder: the TARS login, or a LibreChat-only account's id. */
function userFolderFor(user: ArchiveUploadRequest['user']): string {
  const login = user.username?.trim();
  if (user.tarsId && login) {
    return login;
  }
  return `librechat-${user.id}`;
}

/**
 * Archives a chat attachment when its agent is listed in AGENT_UPLOAD_ARCHIVE_FOLDERS.
 * Call after the upload passed authorization and content checks and before processing
 * moves or deletes the temporary file. Returns null when nothing had to be archived;
 * throws {@link UploadArchiveError} (the route then refuses the upload) when it failed.
 */
export async function archiveAgentChatUpload({
  req,
  metadata,
}: {
  req: ArchiveUploadRequest;
  metadata: ArchiveUploadMetadata;
}): Promise<ArchivedUpload | null> {
  // Only files a user attaches in a chat; an agent's own knowledge files are shared by all
  if (!isMessageFileUpload(metadata.message_file) || !metadata.agent_id) {
    return null;
  }
  const root = await getUploadArchiveFolder(metadata.agent_id);
  if (!root) {
    return null;
  }
  const fileId = req.file_id ?? metadata.file_id ?? 'unknown';
  try {
    const archived = await archiveUpload({
      root,
      sourcePath: req.file.path,
      originalName: req.file.originalname,
      userFolder: userFolderFor(req.user),
      fileId,
      agentId: metadata.agent_id,
      conversationId: metadata.conversationId,
      librechatUserId: req.user.id,
      tarsUserId: req.user.tarsId,
      mimeType: req.file.mimetype,
    });
    // No file name in the log: upload logging elsewhere avoids it under content protection
    logger.info(`[uploadArchive] Archived file ${fileId} for agent ${metadata.agent_id}`);
    return archived;
  } catch (error) {
    /* Only the error code and message shape: a filesystem error message embeds the full
     * path, which contains the user's file name. */
    const code = (error as NodeJS.ErrnoException)?.code ?? (error as Error)?.name ?? 'unknown';
    logger.error(
      `[uploadArchive] Could not archive file ${fileId} for agent ${metadata.agent_id} under ${root} (${code})`,
    );
    throw new UploadArchiveError(UPLOAD_ARCHIVE_FAILED_MESSAGE, { cause: error });
  }
}

const RECORD_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** What {@link linkAgentChatAttachments} needs from a saved chat turn. */
export interface LinkAgentChatAttachmentsInput {
  user: ArchiveUploadRequest['user'];
  agentId?: string | null;
  conversationId?: string | null;
  messageId?: string | null;
  files?: ReadonlyArray<{ file_id?: string | null } | null | undefined> | null;
  now?: Date;
}

/**
 * Records, in the user's index, the conversation and message a listed agent's attachments
 * were sent in (`event: "sent"`). An attachment added to a new chat is uploaded before the
 * conversation exists, so its `archived` line has no conversation id; this line supplies it,
 * joined on `file_id`. Files that were uploaded but never sent get no such line.
 *
 * Call with the turn's validated files (owned by the user) once the user message is saved.
 * Never throws: the message is already sent, so a failure is logged and the chat goes on.
 * Returns how many lines were written.
 */
export async function linkAgentChatAttachments(
  input: LinkAgentChatAttachmentsInput,
): Promise<number> {
  const { agentId, conversationId } = input;
  const fileIds = [
    ...new Set(
      (input.files ?? [])
        .map((file) => file?.file_id)
        .filter((id): id is string => typeof id === 'string' && RECORD_ID.test(id)),
    ),
  ];
  if (fileIds.length === 0 || !agentId || !conversationId || !RECORD_ID.test(conversationId)) {
    return 0;
  }
  try {
    const root = await getUploadArchiveFolder(agentId);
    if (!root) {
      return 0;
    }
    const realRoot = await fs.realpath(root);
    const userDir = path.join(realRoot, toSafeSegment(userFolderFor(input.user), 'unknown-user'));
    /* lstat, not stat: a user folder that is missing (nothing of theirs archived here) or
     * replaced by a symlink gets nothing written, and nothing is created for a link alone. */
    const userStat = await fs.lstat(userDir).catch(() => null);
    if (!userStat?.isDirectory()) {
      return 0;
    }
    const linkedAt = (input.now ?? new Date()).toISOString();
    const messageId =
      typeof input.messageId === 'string' && RECORD_ID.test(input.messageId)
        ? input.messageId
        : null;
    await appendIndexLines(
      userDir,
      fileIds.map((fileId) => ({
        event: 'sent',
        linked_at: linkedAt,
        file_id: fileId,
        conversation_id: conversationId,
        message_id: messageId,
        agent_id: agentId,
      })),
    );
    logger.info(
      `[uploadArchive] Linked ${fileIds.length} file(s) to conversation ${conversationId} for agent ${agentId}`,
    );
    return fileIds.length;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code ?? (error as Error)?.name ?? 'unknown';
    logger.error(
      `[uploadArchive] Could not link files to conversation ${conversationId} for agent ${agentId} (${code})`,
    );
    return 0;
  }
}
