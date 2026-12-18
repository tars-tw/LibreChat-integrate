import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { logger } from '@librechat/data-schemas';
import {
  tarsConfigSchema,
  documentParserMimeTypes,
  isWorkflowMcpServerName,
} from 'librechat-data-provider';
import type { DynamicStructuredTool } from '@librechat/agents/langchain/tools';
import type { TTarsMcpFilesConfig } from 'librechat-data-provider';
import type { TarsToolRunConfig } from '~/tars/tools/progress';
import type { MCPFileArtifact, Artifacts } from '../types';
import type { MCPFileDownloadResult } from './read';
import type { MCPLinkFetcher } from './links';
import {
  mcpFileName,
  baseMimeType,
  withFileBuffer,
  fileArtifactBuffer,
  MCP_FILES_ARTIFACT_KEY,
} from './artifact';
import { createMCPLinkFetcher, findMCPFileLinks } from './links';
import { parseDocument } from '~/files/documents/crud';

const DEFAULTS: TTarsMcpFilesConfig = tarsConfigSchema.parse({}).mcpFiles;

/** Largest out-of-band text file decoded into UTF-8 for model preview; larger files still save as downloads. */
const MAX_UTF8_READ_BYTES = 2 * 1024 * 1024;
/** Caps `record.text` stored on the MongoDB file document so large files never hit the 16 MB BSON limit. */
const MAX_STORED_TEXT_CHARS = 1_000_000;

const READABLE_TEXT_APPLICATION_TYPES = new Set([
  'application/csv',
  'application/json',
  'application/xml',
  'application/javascript',
  'application/sql',
  'application/yaml',
  'application/x-yaml',
]);

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

type MCPToolFunc = DynamicStructuredTool['func'];

/** The fields of a loaded tool this module reads; MCP tools carry `mcp` and their server's name. */
export interface MCPFileToolCandidate {
  name?: string;
  mcp?: boolean;
  mcpRawServerName?: string;
  func?: MCPToolFunc;
}

/** Reads a file's text for the model, or `undefined` when its type has no reader. */
export type MCPFileTextReader = (file: MCPFileArtifact) => Promise<string | undefined>;

/** Fetches one deferred Workflow output file out-of-band within a hard byte cap and timeout. */
export type MCPFileDownloader = (
  downloadPath: string,
  options: {
    maxBytes: number;
    timeoutMs: number;
    call?: string;
    signal?: AbortSignal;
  },
) => Promise<MCPFileDownloadResult>;

/**
 * The bytes a returned file is read and saved as: decrypted when they are encrypted, else the same
 * bytes. Throws when an encrypted file cannot be decrypted.
 */
export type MCPFileDecryptor = (buffer: Buffer, filename: string) => Promise<Buffer>;

export interface MCPFileOutputOptions {
  /** `tars.mcpFiles` from librechat.yaml; the schema defaults when unset. */
  config?: Partial<TTarsMcpFilesConfig>;
  readText?: MCPFileTextReader;
  /** Runs on every file's bytes before its text is read or it is saved. */
  decrypt?: MCPFileDecryptor;
  /** Out-of-band fetcher for Workflow `resource_link` files; wired only for Workflow MCP tools. */
  downloadWorkflowFile?: MCPFileDownloader;
  /** Fetcher for links in the tool's output (`tars.mcpFiles.links`); built from the config when unset. */
  fetchLink?: MCPLinkFetcher;
  /** Tool-call correlation id for download logs. */
  call?: string;
  /** Cancellation signal from the owning run. */
  signal?: AbortSignal;
}

const isDocument = (mimeType: string): boolean =>
  documentParserMimeTypes.some((pattern) => pattern.test(mimeType));

const isReadableTextMime = (mimeType: string): boolean => {
  const base = baseMimeType(mimeType);
  return base.startsWith('text/') || READABLE_TEXT_APPLICATION_TYPES.has(base);
};

/** The text of a PDF / Office / OpenDocument file, through the upload path's own parsers. */
export const readMCPFileText: MCPFileTextReader = async (file) => {
  if (!isDocument(file.mimeType)) {
    return undefined;
  }
  const buffer = fileArtifactBuffer(file);
  if (!buffer) {
    return undefined;
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-file-'));
  const filePath = path.join(dir, 'file');
  try {
    await fs.writeFile(filePath, buffer);
    const parsed = await parseDocument({
      file: {
        path: filePath,
        originalname: file.filename,
        mimetype: file.mimeType,
        size: buffer.byteLength,
      } as Express.Multer.File,
    });
    return parsed.text;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
};

function decodeUtf8Text(buffer: Buffer, mimeType: string): string | undefined {
  if (
    !isReadableTextMime(mimeType) ||
    buffer.byteLength === 0 ||
    buffer.byteLength > MAX_UTF8_READ_BYTES ||
    buffer.includes(0)
  ) {
    return undefined;
  }
  try {
    const decoded = utf8Decoder.decode(buffer);
    return decoded.trim() ? decoded : undefined;
  } catch {
    return undefined;
  }
}

function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, maxChars)}\n[... truncated; ${text.length - maxChars} more characters are in the saved file]`;
}

function capStoredText(text: string): string {
  return text.length <= MAX_STORED_TEXT_CHARS ? text : text.slice(0, MAX_STORED_TEXT_CHARS);
}

async function readTextSafely(
  file: MCPFileArtifact,
  readText: MCPFileTextReader,
): Promise<string | undefined> {
  try {
    const text = await readText(file);
    return text?.trim() ? text : undefined;
  } catch (error) {
    logger.warn(`[mcp/files] Could not read the text of "${file.filename}"`, error);
    return undefined;
  }
}

interface ProcessedFile {
  file: MCPFileArtifact;
  note: string;
}

/** TARS: the app shows the file as a download card on the reply, so a link the model writes
 *  for it (a URL, a file path or the bare name) would point nowhere. */
function savedNote(filename: string): string {
  return (
    `File "${filename}" was saved and attached to your reply; the user can open or download it there.` +
    ' It already appears as a download card on your reply: do not write a link, URL or file path for it, and do not ask the user to click a link; just say the file is attached.'
  );
}

function overFileLimitNote(filename: string, bytes: number, maxBytes: number): string {
  return `File "${filename}" (${bytes} bytes) exceeds the ${maxBytes}-byte limit for tool files and was not saved.`;
}

function overTotalLimitNote(filename: string, bytes: number, maxTotalBytes: number): string {
  return `File "${filename}" (${bytes} bytes) exceeds the ${maxTotalBytes}-byte total limit for tool files and was not saved.`;
}

function undecryptableNote(filename: string, error: unknown): string {
  const reason = error instanceof Error && error.message ? ` (${error.message})` : '';
  return `File "${filename}" is encrypted and could not be decrypted${reason}; it was not saved.`;
}

/**
 * `buffer`, decrypted where it is encrypted, or the note the model reads in place of the file:
 * ciphertext is never read for the model or saved as the file.
 */
async function decryptSafely(
  buffer: Buffer,
  filename: string,
  decrypt: MCPFileDecryptor | undefined,
  call?: string,
): Promise<Buffer | string> {
  if (!decrypt) {
    return buffer;
  }
  try {
    return await decrypt(buffer, filename);
  } catch (error) {
    logger.warn(`[mcp/files] call=${call ?? '-'} Could not decrypt "${filename}"`, error);
    return undecryptableNote(filename, error);
  }
}

/** A download cut off at its cap: over the per-file limit, or over what the total left. */
function tooLargeNote(filename: string, bytes: number, settings: TTarsMcpFilesConfig): string {
  return bytes > settings.maxBytes
    ? overFileLimitNote(filename, bytes, settings.maxBytes)
    : overTotalLimitNote(filename, bytes, settings.maxTotalBytes);
}

async function processInlineFile(
  returned: MCPFileArtifact,
  settings: TTarsMcpFilesConfig,
  remainingTotal: number,
  readText: MCPFileTextReader,
  decrypt?: MCPFileDecryptor,
  call?: string,
): Promise<ProcessedFile | string> {
  let file = returned;
  if (file.bytes > settings.maxBytes) {
    return overFileLimitNote(file.filename, file.bytes, settings.maxBytes);
  }
  if (file.bytes > remainingTotal) {
    return overTotalLimitNote(file.filename, file.bytes, settings.maxTotalBytes);
  }
  const saved = savedNote(file.filename);
  if (file.candidate) {
    const { candidate: _candidate, ...textFile } = file;
    const bounded = textFile.text ? { ...textFile, text: capStoredText(textFile.text) } : textFile;
    return { file: bounded, note: saved };
  }
  const raw = fileArtifactBuffer(file);
  if (raw) {
    const readable = await decryptSafely(raw, file.filename, decrypt, call);
    if (typeof readable === 'string') {
      return readable;
    }
    if (readable !== raw) {
      file = { ...file, data: readable.toString('base64'), bytes: readable.byteLength };
    }
  }
  const text = settings.maxTextChars > 0 ? await readTextSafely(file, readText) : undefined;
  if (!text) {
    return { file, note: saved };
  }
  return {
    file: { ...file, text: capStoredText(text) },
    note: `${saved}\nText of "${file.filename}":\n${truncate(text, settings.maxTextChars)}`,
  };
}

/** The tool has already answered, so a downloader that throws costs the file, not the answer. */
async function downloadSafely(
  download: MCPFileDownloader,
  ...args: Parameters<MCPFileDownloader>
): Promise<MCPFileDownloadResult> {
  try {
    return await download(...args);
  } catch (error) {
    logger.warn('[mcp/files] Workflow file downloader threw', error);
    return { ok: false, error: { code: 'network' } };
  }
}

async function processDeferredFile(
  file: MCPFileArtifact,
  settings: TTarsMcpFilesConfig,
  remainingTotal: number,
  options: {
    readText: MCPFileTextReader;
    decrypt?: MCPFileDecryptor;
    downloadWorkflowFile?: MCPFileDownloader;
    call?: string;
    signal?: AbortSignal;
  },
): Promise<ProcessedFile | string> {
  const { downloadPath, data: _data, bytes: _bytes, ...rest } = file;
  if (!downloadPath || !options.downloadWorkflowFile) {
    logger.warn(
      `[mcp/files] call=${options.call ?? '-'} Refused out-of-band file "${file.filename}": downloader unavailable for this tool`,
    );
    return `File "${file.filename}" could not be downloaded and was not saved.`;
  }
  if (file.bytes > settings.maxBytes) {
    return overFileLimitNote(file.filename, file.bytes, settings.maxBytes);
  }
  if (file.bytes > remainingTotal) {
    return overTotalLimitNote(file.filename, file.bytes, settings.maxTotalBytes);
  }

  const limit = Math.min(settings.maxBytes, remainingTotal);
  const result = await downloadSafely(options.downloadWorkflowFile, downloadPath, {
    maxBytes: limit,
    timeoutMs: settings.downloadTimeoutMs,
    call: options.call,
    signal: options.signal,
  });
  if (!result.ok) {
    if (result.error.code === 'too_large') {
      return tooLargeNote(file.filename, result.error.bytes ?? file.bytes, settings);
    }
    logger.warn(
      `[mcp/files] call=${options.call ?? '-'} Could not download "${file.filename}" (code=${result.error.code}${result.error.status ? ` status=${result.error.status}` : ''})`,
    );
    return `File "${file.filename}" could not be downloaded and was not saved.`;
  }

  return processDownloadedFile(rest, result.buffer, settings, options);
}

/** A file fetched out-of-band, decrypted and with its text read for the model where it has any. */
async function processDownloadedFile(
  file: Omit<MCPFileArtifact, 'buffer' | 'data' | 'bytes' | 'downloadPath'>,
  fetched: Buffer,
  settings: TTarsMcpFilesConfig,
  {
    readText,
    decrypt,
    call,
  }: { readText: MCPFileTextReader; decrypt?: MCPFileDecryptor; call?: string },
): Promise<ProcessedFile | string> {
  const buffer = await decryptSafely(fetched, file.filename, decrypt, call);
  if (typeof buffer === 'string') {
    return buffer;
  }
  const resolved = withFileBuffer(file, buffer);
  const saved = savedNote(resolved.filename);
  if (settings.maxTextChars <= 0) {
    return { file: resolved, note: saved };
  }
  const text =
    (await readTextSafely(resolved, readText)) ?? decodeUtf8Text(buffer, resolved.mimeType);
  if (!text) {
    return { file: resolved, note: saved };
  }
  return {
    file: withFileBuffer({ ...file, text: capStoredText(text) }, buffer),
    note: `${saved}\nText of "${resolved.filename}":\n${truncate(text, settings.maxTextChars)}`,
  };
}

/** TARS: names the files a tool returned and which of them will be saved for download. */
function logMCPFiles(
  total: number,
  kept: readonly MCPFileArtifact[],
  dropped: readonly MCPFileArtifact[],
  viaLinks: ReadonlySet<MCPFileArtifact>,
): void {
  const describe = (file: MCPFileArtifact) =>
    `${file.filename} (${file.mimeType}, ${file.bytes} bytes${viaLinks.has(file) ? ', link' : ''})`;
  logger.info(
    `[mcp/files] Tool returned ${total} file(s); ${kept.length} to save for download: ` +
      (kept.map(describe).join('; ') || 'none') +
      (dropped.length > 0 ? ` | not saved: ${dropped.map(describe).join('; ')}` : ''),
  );
}

/** A text candidate is a file only for a listed type or the server's attachment mark. */
function isWantedFile(file: MCPFileArtifact, textTypes: ReadonlySet<string>): boolean {
  return file.candidate !== true || file.attachment === true || textTypes.has(file.mimeType);
}

/** `tars.mcpFiles` with the schema defaults under whatever the caller left unset. */
function resolveSettings(config: Partial<TTarsMcpFilesConfig> | undefined): TTarsMcpFilesConfig {
  return { ...DEFAULTS, ...config, links: { ...DEFAULTS.links, ...config?.links } };
}

type TextPart = { type: 'text'; text: string };

const isTextPart = (part: unknown): part is TextPart =>
  typeof part === 'object' &&
  part !== null &&
  (part as TextPart).type === 'text' &&
  typeof (part as TextPart).text === 'string';

/** The text the model reads of a tool result: the string itself, or its text parts. */
function contentTexts(content: unknown): string[] {
  if (typeof content === 'string') {
    return [content];
  }
  return Array.isArray(content) ? content.filter(isTextPart).map((part) => part.text) : [];
}

/** Each fetched link in the model's text named as the attachment it became, so the model does
 *  not hand the user a link the browser may not open. */
function replaceLinks(content: unknown, saved: ReadonlyMap<string, string>): unknown {
  if (saved.size === 0) {
    return content;
  }
  const rewrite = (text: string): string =>
    [...saved].reduce(
      (current, [url, filename]) => current.split(url).join(`[attached file: ${filename}]`),
      text,
    );
  if (typeof content === 'string') {
    return rewrite(content);
  }
  if (!Array.isArray(content)) {
    return content;
  }
  return content.map((part) => (isTextPart(part) ? { ...part, text: rewrite(part.text) } : part));
}

/** The tool has already answered, so a fetcher that throws costs the file, not the answer. */
async function fetchLinkSafely(
  fetchLink: MCPLinkFetcher,
  ...args: Parameters<MCPLinkFetcher>
): ReturnType<MCPLinkFetcher> {
  try {
    return await fetchLink(...args);
  } catch (error) {
    logger.warn('[mcp/files] Link fetcher threw', error);
    return { ok: false, error: { code: 'network' } };
  }
}

interface LinkedFiles {
  kept: MCPFileArtifact[];
  notes: string[];
  /** Fetched link -> the name it was saved under. */
  saved: Map<string, string>;
}

/**
 * Fetches the links in a tool's output at once and keeps, in order, each that turns out to be
 * a file within what the tool's other files left of the total. A link to a page or an API reply,
 * or one that fails, stays in the text as it was.
 */
async function processLinkedFiles(
  links: readonly string[],
  settings: TTarsMcpFilesConfig,
  remainingTotal: number,
  options: {
    readText: MCPFileTextReader;
    decrypt?: MCPFileDecryptor;
    fetchLink: MCPLinkFetcher;
    call?: string;
    signal?: AbortSignal;
  },
): Promise<LinkedFiles> {
  const result: LinkedFiles = { kept: [], notes: [], saved: new Map() };
  const fetches = await Promise.all(
    links.map((link) =>
      fetchLinkSafely(options.fetchLink, link, {
        maxBytes: Math.min(settings.maxBytes, remainingTotal),
        timeoutMs: settings.downloadTimeoutMs,
        call: options.call,
        signal: options.signal,
      }),
    ),
  );
  let remaining = remainingTotal;
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    const fetched = fetches[i];
    if (!fetched.ok) {
      if (fetched.error.code === 'too_large') {
        const name = mcpFileName(link, '', 'download');
        result.notes.push(tooLargeNote(name, fetched.error.bytes ?? 0, settings));
      }
      continue;
    }
    const { filename, mimeType, buffer } = fetched.file;
    if (buffer.byteLength > remaining) {
      result.notes.push(overTotalLimitNote(filename, buffer.byteLength, settings.maxTotalBytes));
      continue;
    }
    const entry = await processDownloadedFile(
      { filename, mimeType, attachment: true },
      buffer,
      settings,
      options,
    );
    if (typeof entry === 'string') {
      result.notes.push(entry);
      continue;
    }
    remaining -= entry.file.bytes;
    result.kept.push(entry.file);
    result.notes.push(entry.note);
    result.saved.set(link, entry.file.filename);
  }
  return result;
}

/**
 * Applies `tars.mcpFiles` to one MCP tool result: keeps the text files whose type it lists,
 * downloads deferred Workflow output-file links (when `downloadWorkflowFile` is supplied) and
 * the download links in its text (`links`), drops files over per-file or total size limits, reads
 * documents and small text files so the model can use them this turn, and tells the model where
 * each file went. The files left on the artifact are saved by the tool-end callback.
 */
export async function processMCPFileOutput(
  output: unknown,
  {
    config,
    readText = readMCPFileText,
    decrypt,
    downloadWorkflowFile,
    fetchLink,
    call,
    signal,
  }: MCPFileOutputOptions = {},
): Promise<unknown> {
  if (!Array.isArray(output) || output.length !== 2) {
    return output;
  }
  const [content, artifact] = output as [unknown, Artifacts];
  const files = artifact?.[MCP_FILES_ARTIFACT_KEY] ?? [];
  const settings = resolveSettings(config);
  const links = settings.enabled ? findMCPFileLinks(contentTexts(content), settings.links) : [];
  if (files.length === 0 && links.length === 0) {
    return output;
  }
  const { [MCP_FILES_ARTIFACT_KEY]: _files, ...rest } = artifact ?? {};
  if (!settings.enabled) {
    return [content, Object.keys(rest).length > 0 ? rest : undefined];
  }

  const textTypes = new Set(settings.textTypes.map(baseMimeType));
  const wanted: MCPFileArtifact[] = [];
  const dropped: MCPFileArtifact[] = [];
  for (const file of files) {
    if (isWantedFile(file, textTypes)) {
      wanted.push(file);
    } else {
      dropped.push(file);
    }
  }

  const kept: MCPFileArtifact[] = [];
  const notes: string[] = [];
  const viaLinks = new Set<MCPFileArtifact>();
  let remainingTotal = settings.maxTotalBytes;
  for (const file of wanted) {
    const isLink = Boolean(file.downloadPath);
    const entry = isLink
      ? await processDeferredFile(file, settings, remainingTotal, {
          readText,
          decrypt,
          downloadWorkflowFile,
          call,
          signal,
        })
      : await processInlineFile(file, settings, remainingTotal, readText, decrypt, call);
    if (typeof entry === 'string') {
      notes.push(entry);
      if (isLink) {
        viaLinks.add(file);
      }
      dropped.push(file);
      continue;
    }
    remainingTotal = Math.max(0, remainingTotal - entry.file.bytes);
    if (isLink) {
      viaLinks.add(entry.file);
    }
    kept.push(entry.file);
    notes.push(entry.note);
  }

  const linked =
    links.length > 0 && remainingTotal > 0
      ? await processLinkedFiles(links, settings, remainingTotal, {
          readText,
          decrypt,
          fetchLink: fetchLink ?? createMCPLinkFetcher(settings.links),
          call,
          signal,
        })
      : undefined;
  for (const file of linked?.kept ?? []) {
    viaLinks.add(file);
    kept.push(file);
  }
  notes.push(...(linked?.notes ?? []));

  logMCPFiles(files.length + (linked?.kept.length ?? 0), kept, dropped, viaLinks);

  const nextArtifact: Artifacts =
    kept.length > 0 ? { ...rest, [MCP_FILES_ARTIFACT_KEY]: kept } : rest;
  const hasArtifact = nextArtifact != null && Object.keys(nextArtifact).length > 0;
  const rewritten = replaceLinks(content, linked?.saved ?? new Map());
  const nextContent =
    typeof rewritten === 'string' ? [rewritten, ...notes].filter(Boolean).join('\n\n') : rewritten;
  return [nextContent, hasArtifact ? nextArtifact : undefined];
}

const isMCPTool = (tool: MCPFileToolCandidate): boolean =>
  tool.mcp === true && typeof tool.func === 'function';

/**
 * Post-processes the files every loaded MCP tool returns (see {@link processMCPFileOutput}).
 * Wraps `func` like `attachWorkflowFiles`, so it holds on the event-driven path as well.
 * Only Workflow MCP tools (`isWorkflowMcpServerName`) receive `downloadWorkflowFile`, so an
 * unrelated MCP server can never instruct LibreChat to fetch from Langflow with its system key.
 */
export function attachMCPFileOutputs(
  tools: readonly MCPFileToolCandidate[],
  options: MCPFileOutputOptions = {},
): void {
  const { downloadWorkflowFile, ...baseOptions } = options;
  for (const tool of tools) {
    if (!isMCPTool(tool)) {
      continue;
    }
    const call = tool.func as MCPToolFunc;
    const workflowDownloader = isWorkflowMcpServerName(tool.mcpRawServerName)
      ? downloadWorkflowFile
      : undefined;
    tool.func = async (input, runManager, runConfig) => {
      const toolCallId = (runConfig as TarsToolRunConfig | undefined)?.toolCall?.id;
      const runSignal = (runConfig as { signal?: AbortSignal } | undefined)?.signal;
      return processMCPFileOutput(await call(input, runManager, runConfig), {
        ...baseOptions,
        downloadWorkflowFile: workflowDownloader,
        call: typeof toolCallId === 'string' ? toolCallId : baseOptions.call,
        signal: runSignal ?? baseOptions.signal,
      });
    };
  }
}
