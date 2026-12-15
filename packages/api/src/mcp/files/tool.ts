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
import {
  baseMimeType,
  withFileBuffer,
  fileArtifactBuffer,
  MCP_FILES_ARTIFACT_KEY,
} from './artifact';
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

export interface MCPFileDownloadError {
  code:
    | 'invalid_path'
    | 'not_configured'
    | 'too_large'
    | 'redirect'
    | 'http_error'
    | 'timeout'
    | 'aborted'
    | 'network';
  status?: number;
  bytes?: number;
}

export type MCPFileDownloadResult =
  | { ok: true; buffer: Buffer }
  | { ok: false; error: MCPFileDownloadError };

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

export interface MCPFileOutputOptions {
  /** `tars.mcpFiles` from librechat.yaml; the schema defaults when unset. */
  config?: Partial<TTarsMcpFilesConfig>;
  readText?: MCPFileTextReader;
  /** Out-of-band fetcher for Workflow `resource_link` files; wired only for Workflow MCP tools. */
  downloadWorkflowFile?: MCPFileDownloader;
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

async function processInlineFile(
  file: MCPFileArtifact,
  settings: TTarsMcpFilesConfig,
  remainingTotal: number,
  readText: MCPFileTextReader,
): Promise<ProcessedFile | string> {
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
      const reportedBytes = result.error.bytes ?? file.bytes;
      return reportedBytes > settings.maxBytes
        ? overFileLimitNote(file.filename, reportedBytes, settings.maxBytes)
        : overTotalLimitNote(file.filename, reportedBytes, settings.maxTotalBytes);
    }
    logger.warn(
      `[mcp/files] call=${options.call ?? '-'} Could not download "${file.filename}" (code=${result.error.code}${result.error.status ? ` status=${result.error.status}` : ''})`,
    );
    return `File "${file.filename}" could not be downloaded and was not saved.`;
  }

  const buffer = result.buffer;
  const resolved = withFileBuffer(rest, buffer);
  const saved = savedNote(resolved.filename);
  if (settings.maxTextChars <= 0) {
    return { file: resolved, note: saved };
  }
  const text =
    (await readTextSafely(resolved, options.readText)) ?? decodeUtf8Text(buffer, resolved.mimeType);
  if (!text) {
    return { file: resolved, note: saved };
  }
  return {
    file: withFileBuffer({ ...rest, text: capStoredText(text) }, buffer),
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

/**
 * Applies `tars.mcpFiles` to one MCP tool result: keeps the text files whose type it lists,
 * downloads deferred Workflow output-file links (when `downloadWorkflowFile` is supplied), drops
 * files over per-file or total size limits, reads documents and small text files so the model can
 * use them this turn, and tells the model where each file went. The files left on the artifact are
 * saved by the tool-end callback.
 */
export async function processMCPFileOutput(
  output: unknown,
  {
    config,
    readText = readMCPFileText,
    downloadWorkflowFile,
    call,
    signal,
  }: MCPFileOutputOptions = {},
): Promise<unknown> {
  if (!Array.isArray(output) || output.length !== 2) {
    return output;
  }
  const [content, artifact] = output as [unknown, Artifacts];
  const files = artifact?.[MCP_FILES_ARTIFACT_KEY];
  if (!artifact || !files?.length) {
    return output;
  }
  const settings: TTarsMcpFilesConfig = { ...DEFAULTS, ...config };
  const { [MCP_FILES_ARTIFACT_KEY]: _files, ...rest } = artifact;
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
          downloadWorkflowFile,
          call,
          signal,
        })
      : await processInlineFile(file, settings, remainingTotal, readText);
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

  logMCPFiles(files.length, kept, dropped, viaLinks);

  const nextArtifact: Artifacts =
    kept.length > 0 ? { ...rest, [MCP_FILES_ARTIFACT_KEY]: kept } : rest;
  const hasArtifact = nextArtifact != null && Object.keys(nextArtifact).length > 0;
  const nextContent =
    typeof content === 'string' ? [content, ...notes].filter(Boolean).join('\n\n') : content;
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
