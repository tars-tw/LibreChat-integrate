import path from 'path';
import { createHash } from 'crypto';
import { logger } from '@librechat/data-schemas';
import { isMessageFileUpload } from 'librechat-data-provider';
import { createReadStream, constants as fsConstants, promises as fs } from 'fs';
import { getTarsSysConfigValue, isTarsSysConfigLoaded } from './sysconfig';

/**
 * Archive copies of chat attachments for audit (e.g. a compliance review of what users submitted).
 *
 * Administrators list the agents whose chat attachments must be kept in the pwc_tars
 * sys_config row `AGENT_UPLOAD_ARCHIVE_FOLDERS` (系統管理 → 系統參數設定), one
 * `agent_id=absolute path` per line. Only attachments that are actually sent are archived,
 * one folder per conversation:
 *
 *   <path>/<conversation id>/<YYYYMMDD>_<HHmmss>_<file name>     (upload time)
 *   <path>/<conversation id>/.index.jsonl                         (one line per file)
 *   <path>/.by_login/<TARS login>.jsonl                           (one line per sent turn)
 *
 * A new chat's first attachment is uploaded before the conversation exists, so this runs
 * in two steps:
 *
 * 1. Upload ({@link archiveAgentChatUpload}): the original bytes, before LibreChat resizes
 *    or converts an image, are copied to `<path>/.staging/<file id>` with a
 *    `<file id>.json` sidecar (uploader, name, hash). A failed copy refuses the upload.
 * 2. Send ({@link archiveAgentTurnAttachments}): once the conversation id is fixed and before
 *    the model runs, each attachment of the turn is moved from staging into the
 *    conversation folder and indexed. An attachment that was not uploaded in a chat with a
 *    listed agent (e.g. picked from "My files") has no original to archive, so the turn is
 *    refused; so is a turn whose files cannot be moved or indexed.
 *
 * Files uploaded but never sent stay in `.staging`. LibreChat's own storage is untouched.
 * Files an administrator uploads in the agent's settings (knowledge files shared by every
 * user) are not archived.
 *
 * The folder is meant to be mounted into Langflow and opened through LANGFLOW_FOLDER_ROOTS,
 * so a review workflow can read it. Hidden entries (`.staging`, `.by_login`, the indexes) stay
 * out of the 「TARS 本機資料夾」 node's listings.
 */

export const UPLOAD_ARCHIVE_SYS_CONFIG_KEY = 'AGENT_UPLOAD_ARCHIVE_FOLDERS';
export const UPLOAD_ARCHIVE_INDEX_FILE = '.index.jsonl';
/** Shown to the user; listed in utils/files USER_FACING_UPLOAD_ERRORS so it is not masked. */
export const UPLOAD_ARCHIVE_FAILED_MESSAGE =
  '這個助手的附件必須歸檔，但歸檔失敗，請聯絡管理員。(attachment could not be archived)';
/** Shown when sys_config has not been readable since start-up; see USER_FACING_UPLOAD_ERRORS. */
export const UPLOAD_ARCHIVE_SETTINGS_UNAVAILABLE_MESSAGE =
  '暫時無法讀取附件歸檔設定，請稍後再試。(archive settings unavailable)';
/** Error code of a turn refused because an attachment has no archived original. */
export const UPLOAD_ARCHIVE_NOT_UPLOADED_HERE_CODE = 'ATTACHMENT_NOT_UPLOADED_HERE';
/** Hidden folders under the root: originals awaiting their turn, and the per-login lists. */
export const UPLOAD_ARCHIVE_STAGING_DIR = '.staging';
export const UPLOAD_ARCHIVE_BY_LOGIN_DIR = '.by_login';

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
/** File-name dates and times follow this zone; containers usually run in UTC. */
const DEFAULT_TIME_ZONE = 'Asia/Taipei';
/** File ids, conversation ids and message ids as LibreChat writes them. */
const RECORD_ID = /^[A-Za-z0-9_-]{1,128}$/;
/** A staged upload `<file id>` or its sidecar `<file id>.json`. */
const STAGED_NAME = /^[A-Za-z0-9_-]{1,128}(\.json)?$/;
const MAX_INDEX_BYTES = 20 * 1024 * 1024;
const MAX_SIDECAR_BYTES = 64 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_STAGING_MAX_AGE_DAYS = 7;
const DEFAULT_STAGING_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;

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

/**
 * The archive root configured for an agent, or null when its attachments are not archived.
 * Throws {@link UploadArchiveError} while sys_config has never been readable: "unknown"
 * must not be taken for "not listed", or a listed agent's files would go unarchived.
 */
export async function getUploadArchiveFolder(agentId?: string | null): Promise<string | null> {
  if (!agentId) {
    return null;
  }
  const value = await getTarsSysConfigValue(UPLOAD_ARCHIVE_SYS_CONFIG_KEY);
  if (!isTarsSysConfigLoaded()) {
    logger.error(`[uploadArchive] ${UPLOAD_ARCHIVE_SYS_CONFIG_KEY} could not be read yet`);
    throw new UploadArchiveError(UPLOAD_ARCHIVE_SETTINGS_UNAVAILABLE_MESSAGE, { status: 503 });
  }
  const rules = parseUploadArchiveRules(value);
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

function errorCode(error: unknown): string {
  return (error as NodeJS.ErrnoException)?.code ?? (error as Error)?.name ?? 'unknown';
}

/** Thrown when a listed agent's attachment could not be archived; the upload or turn must stop. */
export class UploadArchiveError extends Error {
  /** HTTP status the upload routes answer with. */
  userErrorStatusCode: number;
  /** Read by the chat request (getAgentErrorMetadata), which answers with it and the message. */
  status: number;
  code?: string;
  constructor(message: string, options?: { cause?: unknown; status?: number; code?: string }) {
    super(message);
    this.name = 'UploadArchiveError';
    this.status = options?.status ?? 500;
    this.userErrorStatusCode = this.status;
    if (options?.code) {
      this.code = options.code;
    }
    if (options?.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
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

/** The uploader's name in the archive: the TARS login, or a LibreChat-only account's id. */
function userFolderFor(user: ArchiveUploadRequest['user']): string {
  const login = user.username?.trim();
  if (user.tarsId && login) {
    return login;
  }
  return `librechat-${user.id}`;
}

/** The root must already exist: creating it would write into the container when unmounted. */
async function resolveRoot(root: string): Promise<string> {
  const rootStat = await fs.stat(root).catch(() => null);
  if (!rootStat?.isDirectory()) {
    throw new Error('archive folder does not exist or is not a folder');
  }
  return fs.realpath(root);
}

/** Creates `dir` below the root; a symlink planted there must not redirect anything. */
async function ensureDir(realRoot: string, dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  const stat = await fs.lstat(dir);
  if (!stat.isDirectory() || !isInside(await fs.realpath(dir), realRoot)) {
    throw new Error('archive folder resolves outside the archive root');
  }
}

/** Appends JSON lines in one write; O_NOFOLLOW keeps a planted symlink from redirecting it. */
async function appendLines(filePath: string, entries: object[]): Promise<void> {
  const handle = await fs.open(
    filePath,
    fsConstants.O_WRONLY | fsConstants.O_APPEND | fsConstants.O_CREAT | fsConstants.O_NOFOLLOW,
    0o640,
  );
  try {
    await handle.appendFile(entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
  } finally {
    await handle.close();
  }
}

/** What staging records next to the original, as `<file id>.json`. */
interface StagedSidecar {
  staged_at: string;
  original_name: string;
  size: number;
  sha256: string;
  mime_type: string | null;
  agent_id: string;
  conversation_id: string | null;
  file_id: string;
  tars_login: string;
  tars_user_id: string | null;
  librechat_user_id: string;
}

export interface StageUploadInput {
  /** Archive root from the sys_config row. */
  root: string;
  /** The uploaded file as multer stored it, before any resizing or conversion. */
  sourcePath: string;
  originalName: string;
  /** The uploader's TARS login. */
  userFolder: string;
  fileId: string;
  agentId: string;
  conversationId?: string | null;
  librechatUserId: string;
  tarsUserId?: string | null;
  mimeType?: string | null;
  now?: Date;
}

export interface StagedUpload {
  stagedPath: string;
  sha256: string;
  size: number;
}

/** Copies an upload's original bytes to `<root>/.staging/<file id>` with its sidecar. */
export async function stageUpload(input: StageUploadInput): Promise<StagedUpload> {
  if (!RECORD_ID.test(input.fileId)) {
    throw new Error('file id cannot name a staging file');
  }
  const realRoot = await resolveRoot(input.root);
  const stagingDir = path.join(realRoot, UPLOAD_ARCHIVE_STAGING_DIR);
  await ensureDir(realRoot, stagingDir);
  const stagedPath = path.join(stagingDir, input.fileId);
  const sidecarPath = `${stagedPath}.json`;
  // COPYFILE_EXCL: a file id names one upload only
  await fs.copyFile(input.sourcePath, stagedPath, fsConstants.COPYFILE_EXCL);
  let sidecarCreated = false;
  try {
    const [sha256, stat] = await Promise.all([sha256Of(stagedPath), fs.stat(stagedPath)]);
    const sidecar: StagedSidecar = {
      staged_at: (input.now ?? new Date()).toISOString(),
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
    const handle = await fs.open(
      sidecarPath,
      fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_NOFOLLOW,
      0o640,
    );
    sidecarCreated = true;
    try {
      await handle.writeFile(JSON.stringify(sidecar));
    } finally {
      await handle.close();
    }
    return { stagedPath, sha256, size: stat.size };
  } catch (error) {
    // A staged file without its sidecar could never be matched to its uploader
    await fs.unlink(stagedPath).catch(() => undefined);
    if (sidecarCreated) {
      await fs.unlink(sidecarPath).catch(() => undefined);
    }
    throw error;
  }
}

/**
 * Stages a chat attachment when its agent is listed in AGENT_UPLOAD_ARCHIVE_FOLDERS (step 1
 * in the module comment). Call after the upload passed authorization and content checks and
 * before processing converts, moves or deletes the temporary file. Returns null when the
 * agent is not listed; throws {@link UploadArchiveError} (the route then refuses the upload)
 * when staging failed.
 */
export async function archiveAgentChatUpload({
  req,
  metadata,
}: {
  req: ArchiveUploadRequest;
  metadata: ArchiveUploadMetadata;
}): Promise<StagedUpload | null> {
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
    const staged = await stageUpload({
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
    logger.info(`[uploadArchive] Staged file ${fileId} for agent ${metadata.agent_id}`);
    return staged;
  } catch (error) {
    /* Only the error code: a filesystem error message embeds the full path, which contains
     * the user's file name. */
    logger.error(
      `[uploadArchive] Could not stage file ${fileId} for agent ${metadata.agent_id} under ${root} (${errorCode(error)})`,
    );
    throw new UploadArchiveError(UPLOAD_ARCHIVE_FAILED_MESSAGE, { cause: error });
  }
}

/** The sidecar of a staged upload, or null when there is none (or it is unusable). */
async function readSidecar(stagingDir: string, fileId: string): Promise<StagedSidecar | null> {
  const dataStat = await fs.lstat(path.join(stagingDir, fileId)).catch(() => null);
  if (!dataStat?.isFile()) {
    return null;
  }
  let handle: fs.FileHandle;
  try {
    handle = await fs.open(
      path.join(stagingDir, `${fileId}.json`),
      fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW,
    );
  } catch (error) {
    if (['ENOENT', 'ELOOP'].includes(errorCode(error))) {
      return null;
    }
    throw error;
  }
  let text: string;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_SIDECAR_BYTES) {
      return null;
    }
    text = await handle.readFile('utf8');
  } finally {
    await handle.close();
  }
  try {
    const sidecar = JSON.parse(text) as Partial<StagedSidecar>;
    const usable =
      sidecar.file_id === fileId &&
      typeof sidecar.librechat_user_id === 'string' &&
      typeof sidecar.original_name === 'string' &&
      typeof sidecar.sha256 === 'string' &&
      typeof sidecar.staged_at === 'string';
    return usable ? (sidecar as StagedSidecar) : null;
  } catch {
    return null;
  }
}

/** File ids already archived in a conversation folder (none when it does not exist yet). */
async function readArchivedFileIds(conversationDir: string): Promise<Set<string>> {
  const ids = new Set<string>();
  const dirStat = await fs.lstat(conversationDir).catch(() => null);
  if (!dirStat) {
    return ids;
  }
  if (!dirStat.isDirectory()) {
    throw new Error('conversation folder is not a folder');
  }
  let handle: fs.FileHandle;
  try {
    handle = await fs.open(
      path.join(conversationDir, UPLOAD_ARCHIVE_INDEX_FILE),
      fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW,
    );
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return ids;
    }
    throw error;
  }
  try {
    const stat = await handle.stat();
    if (stat.size > MAX_INDEX_BYTES) {
      throw new Error('conversation index is too large');
    }
    for (const line of (await handle.readFile('utf8')).split('\n')) {
      try {
        const entry = JSON.parse(line) as { event?: unknown; file_id?: unknown };
        if (entry.event === 'archived' && typeof entry.file_id === 'string') {
          ids.add(entry.file_id);
        }
      } catch {
        // a torn or foreign line is skipped, as every reader of the index does
      }
    }
  } finally {
    await handle.close();
  }
  return ids;
}

/** Puts a staged file into the conversation folder under its upload time; never overwrites. */
async function placeStagedFile(
  stagedPath: string,
  conversationDir: string,
  sidecar: StagedSidecar,
): Promise<string> {
  const uploadedAt = new Date(sidecar.staged_at);
  const time = zonedParts(
    Number.isNaN(uploadedAt.getTime()) ? new Date() : uploadedAt,
    archiveTimeZone(),
  );
  const stamp = `${time.year}${time.month}${time.day}_${time.hour}${time.minute}${time.second}`;
  const baseName = toSafeSegment(sidecar.original_name, 'file');
  const candidates = [
    `${stamp}_${baseName}`,
    toSafeSegment(
      `${stamp}_${sidecar.file_id.slice(0, 8)}_${baseName}`,
      `${stamp}_${sidecar.file_id}`,
    ),
  ];
  for (const candidate of candidates) {
    const target = path.join(conversationDir, candidate);
    try {
      // A hard link is atomic and fails on an existing name, so nothing is overwritten
      await fs.link(stagedPath, target);
      return target;
    } catch (error) {
      const code = errorCode(error);
      if (code === 'EEXIST') {
        continue;
      }
      if (!['EXDEV', 'EPERM', 'ENOTSUP', 'EOPNOTSUPP'].includes(code)) {
        throw error;
      }
    }
    try {
      // A file system without hard links gets a copy instead
      await fs.copyFile(stagedPath, target, fsConstants.COPYFILE_EXCL);
      return target;
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') {
        throw error;
      }
    }
  }
  throw new Error('conversation folder already holds this file name');
}

/** Shown to the user when a turn carries attachments with no archived original. */
export function notUploadedHereMessage(names: string[]): string {
  const shown = names
    .slice(0, 5)
    .map((name) => (name.length > 80 ? `${name.slice(0, 80)}…` : name));
  const more = names.length > shown.length ? ` 等 ${names.length} 個檔案` : '';
  return (
    `這個助手只接受在對話中直接上傳的原始檔案，下列附件無法歸檔：${shown.join('、')}${more}。` +
    '請移除這些附件，重新上傳後再送出。(attachment was not uploaded in this chat)'
  );
}

/** What {@link archiveAgentTurnAttachments} needs from a chat turn. */
export interface ArchiveTurnInput {
  user: ArchiveUploadRequest['user'];
  agentId?: string | null;
  conversationId?: string | null;
  messageId?: string | null;
  /** The turn's attachments, already validated as owned by the user. */
  files?: ReadonlyArray<
    { file_id?: string | null; filename?: string | null } | null | undefined
  > | null;
  now?: Date;
}

/**
 * Archives a turn's attachments into `<root>/<conversation id>/` (step 2 in the module
 * comment). Call once the conversation id is fixed and before the model runs; a throw
 * ({@link UploadArchiveError}) must stop the turn. Attachments already archived in the
 * conversation (an edited message sent again) are skipped. Returns how many were archived.
 */
export async function archiveAgentTurnAttachments(input: ArchiveTurnInput): Promise<number> {
  const seen = new Set<string>();
  const files: Array<{ file_id: string; filename: string }> = [];
  for (const file of input.files ?? []) {
    const fileId = file?.file_id;
    if (typeof fileId === 'string' && RECORD_ID.test(fileId) && !seen.has(fileId)) {
      seen.add(fileId);
      files.push({ file_id: fileId, filename: file?.filename || fileId });
    }
  }
  const { agentId, conversationId } = input;
  if (files.length === 0 || !agentId) {
    return 0;
  }
  const root = await getUploadArchiveFolder(agentId);
  if (!root) {
    return 0;
  }
  try {
    if (!conversationId || !RECORD_ID.test(conversationId)) {
      throw new Error('conversation id cannot name a folder');
    }
    const realRoot = await resolveRoot(root);
    const stagingDir = path.join(realRoot, UPLOAD_ARCHIVE_STAGING_DIR);
    const conversationDir = path.join(realRoot, conversationId);
    const archivedIds = await readArchivedFileIds(conversationDir);
    const pending = files.filter((file) => !archivedIds.has(file.file_id));
    if (pending.length === 0) {
      return 0;
    }

    const staged: Array<{ stagedPath: string; sidecar: StagedSidecar }> = [];
    const missing: string[] = [];
    for (const file of pending) {
      const sidecar = await readSidecar(stagingDir, file.file_id);
      if (sidecar && sidecar.librechat_user_id === input.user.id) {
        staged.push({ stagedPath: path.join(stagingDir, file.file_id), sidecar });
      } else {
        missing.push(file.filename);
      }
    }
    if (missing.length > 0) {
      logger.warn(
        `[uploadArchive] Refused a turn in conversation ${conversationId} for agent ${agentId}: ${missing.length} attachment(s) were not uploaded in a listed agent's chat`,
      );
      throw new UploadArchiveError(notUploadedHereMessage(missing), {
        status: 400,
        code: UPLOAD_ARCHIVE_NOT_UPLOADED_HERE_CODE,
      });
    }

    await ensureDir(realRoot, conversationDir);
    const now = (input.now ?? new Date()).toISOString();
    const messageId =
      typeof input.messageId === 'string' && RECORD_ID.test(input.messageId)
        ? input.messageId
        : null;
    const login = userFolderFor(input.user);
    const placed: string[] = [];
    try {
      const entries: object[] = [];
      for (const { stagedPath, sidecar } of staged) {
        const target = await placeStagedFile(stagedPath, conversationDir, sidecar);
        placed.push(target);
        const [sha256, stat] = await Promise.all([sha256Of(target), fs.stat(target)]);
        if (sha256 !== sidecar.sha256) {
          throw new Error('staged file changed after upload');
        }
        entries.push({
          event: 'archived',
          archived_at: now,
          uploaded_at: sidecar.staged_at,
          path: `${conversationId}/${path.basename(target)}`,
          original_name: sidecar.original_name,
          size: stat.size,
          sha256,
          mime_type: sidecar.mime_type ?? null,
          agent_id: agentId,
          upload_agent_id: sidecar.agent_id ?? null,
          conversation_id: conversationId,
          message_id: messageId,
          file_id: sidecar.file_id,
          tars_login: sidecar.tars_login ?? login,
          tars_user_id: sidecar.tars_user_id ?? null,
          librechat_user_id: sidecar.librechat_user_id,
        });
      }
      /* The per-login list first: a pointer to a conversation whose index then failed only
       * makes a reader look in vain, while files indexed but unlisted would be missed. */
      const byLoginDir = path.join(realRoot, UPLOAD_ARCHIVE_BY_LOGIN_DIR);
      await ensureDir(realRoot, byLoginDir);
      await appendLines(path.join(byLoginDir, `${toSafeSegment(login, 'unknown-user')}.jsonl`), [
        {
          event: 'sent',
          archived_at: now,
          conversation_id: conversationId,
          message_id: messageId,
          agent_id: agentId,
          file_ids: staged.map(({ sidecar }) => sidecar.file_id),
          tars_login: login,
        },
      ]);
      await appendLines(path.join(conversationDir, UPLOAD_ARCHIVE_INDEX_FILE), entries);
    } catch (error) {
      // Staging still holds every original, so the user can simply send again
      for (const target of placed) {
        await fs.unlink(target).catch(() => undefined);
      }
      throw error;
    }

    for (const { stagedPath } of staged) {
      for (const leftover of [stagedPath, `${stagedPath}.json`]) {
        await fs
          .unlink(leftover)
          .catch((error) =>
            logger.warn(`[uploadArchive] Could not clear a staged file (${errorCode(error)})`),
          );
      }
    }
    logger.info(
      `[uploadArchive] Archived ${staged.length} file(s) in conversation ${conversationId} for agent ${agentId}`,
    );
    return staged.length;
  } catch (error) {
    if (error instanceof UploadArchiveError) {
      throw error;
    }
    logger.error(
      `[uploadArchive] Could not archive the attachments of conversation ${conversationId} for agent ${agentId} under ${root} (${errorCode(error)})`,
    );
    throw new UploadArchiveError(UPLOAD_ARCHIVE_FAILED_MESSAGE, { cause: error });
  }
}

function envDuration(name: string, fallback: number, unitMs: number, allowZero: boolean): number {
  const raw = process.env[name]?.trim();
  if (!raw) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || (value === 0 && !allowZero)) {
    logger.warn(`[uploadArchive] Ignoring ${name}="${raw}"`);
    return fallback;
  }
  return value * unitMs;
}

/** How long an unsent upload stays in staging: UPLOAD_ARCHIVE_STAGING_MAX_AGE_DAYS, default 7. */
export function getStagingMaxAgeMs(): number {
  return envDuration(
    'UPLOAD_ARCHIVE_STAGING_MAX_AGE_DAYS',
    DEFAULT_STAGING_MAX_AGE_DAYS * DAY_MS,
    DAY_MS,
    false,
  );
}

/** UPLOAD_ARCHIVE_STAGING_SWEEP_INTERVAL_MS, default 6 hours; 0 turns the sweep off. */
export function getStagingSweepIntervalMs(): number {
  return envDuration(
    'UPLOAD_ARCHIVE_STAGING_SWEEP_INTERVAL_MS',
    DEFAULT_STAGING_SWEEP_INTERVAL_MS,
    1,
    true,
  );
}

/**
 * Deletes staged uploads (and sidecars) older than the maximum age from the `.staging`
 * folder of every root in AGENT_UPLOAD_ARCHIVE_FOLDERS. Only plain files named like a staged
 * upload are touched; links, folders and anything else are left alone. Skips the run while
 * sys_config has never been readable. Returns how many uploads were removed.
 */
export async function sweepUploadArchiveStaging(
  options: { now?: Date; maxAgeMs?: number } = {},
): Promise<number> {
  const value = await getTarsSysConfigValue(UPLOAD_ARCHIVE_SYS_CONFIG_KEY);
  if (!isTarsSysConfigLoaded()) {
    logger.warn('[uploadArchive] Staging sweep skipped: archive settings could not be read yet');
    return 0;
  }
  const roots = new Set(parseUploadArchiveRules(value).folders.values());
  const cutoff = (options.now ?? new Date()).getTime() - (options.maxAgeMs ?? getStagingMaxAgeMs());
  let removed = 0;
  for (const root of roots) {
    try {
      const realRoot = await resolveRoot(root);
      const stagingDir = path.join(realRoot, UPLOAD_ARCHIVE_STAGING_DIR);
      const dirStat = await fs.lstat(stagingDir).catch(() => null);
      if (!dirStat?.isDirectory() || !isInside(await fs.realpath(stagingDir), realRoot)) {
        continue;
      }
      for (const entry of await fs.readdir(stagingDir, { withFileTypes: true })) {
        if (!entry.isFile() || !STAGED_NAME.test(entry.name)) {
          continue;
        }
        const entryPath = path.join(stagingDir, entry.name);
        const stat = await fs.lstat(entryPath).catch(() => null);
        if (!stat?.isFile() || stat.mtimeMs > cutoff) {
          continue;
        }
        try {
          await fs.unlink(entryPath);
          if (!entry.name.endsWith('.json')) {
            removed += 1;
          }
        } catch (error) {
          if (errorCode(error) !== 'ENOENT') {
            logger.warn(`[uploadArchive] Could not remove a staged file (${errorCode(error)})`);
          }
        }
      }
    } catch (error) {
      logger.warn(`[uploadArchive] Could not sweep staging under ${root} (${errorCode(error)})`);
    }
  }
  if (removed > 0) {
    logger.info(`[uploadArchive] Removed ${removed} unsent upload(s) from staging`);
  }
  return removed;
}

/**
 * Runs {@link sweepUploadArchiveStaging} at start-up and then every interval, like
 * LibreChat's own expired-file sweep: one run at a time, only on the leader instance.
 */
export function startUploadArchiveStagingSweep(
  deps: { isLeader?: () => Promise<boolean> } = {},
): NodeJS.Timeout | null {
  const intervalMs = getStagingSweepIntervalMs();
  if (intervalMs === 0) {
    logger.info(
      '[uploadArchive] Staging sweep disabled by UPLOAD_ARCHIVE_STAGING_SWEEP_INTERVAL_MS=0',
    );
    return null;
  }
  let running = false;
  const run = async () => {
    if (running) {
      return;
    }
    running = true;
    try {
      if (deps.isLeader && !(await deps.isLeader())) {
        return;
      }
      await sweepUploadArchiveStaging();
    } catch (error) {
      logger.error(`[uploadArchive] Staging sweep failed (${errorCode(error)})`);
    } finally {
      running = false;
    }
  };
  void run();
  const interval = setInterval(run, intervalMs);
  interval.unref?.();
  return interval;
}
