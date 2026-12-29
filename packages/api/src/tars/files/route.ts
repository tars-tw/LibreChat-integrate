import { logger } from '@librechat/data-schemas';
import { FileSources, tarsConfigSchema } from 'librechat-data-provider';
import type { TTarsMcpFileInputsConfig, TTarsWorkflowFilesConfig } from 'librechat-data-provider';
import type { Request, Response } from 'express';
import type { TarsFileScope } from './sign';
import { isServableInScope, isWorkflowSpreadsheet, verifyTarsFileSignature } from './sign';
import { isTarsConfigured } from '~/tars/client';

const LOG_TAG = '[tars-files]';

/** A stored LibreChat file the route can stream. */
export interface TarsDownloadableFile {
  file_id: string;
  filename: string;
  /** Stored size; a workbook over `spreadsheetMaxBytes` is refused to a flow. */
  bytes?: number;
  /** Where the bytes are; an old text-only upload (`text`) kept none. */
  source?: string;
}

/** What a workflow reference may fetch, from `tars.workflowFiles` of the request's config. */
export interface TarsWorkflowServeOptions {
  spreadsheets: boolean;
  spreadsheetMaxBytes: number;
}

const { workflowFiles: WORKFLOW_DEFAULTS, mcpFileInputs: MCP_DEFAULTS } = tarsConfigSchema.parse(
  {},
);

/** `tars.workflowFiles` as the download route applies it, the schema defaults filling gaps. */
export function tarsWorkflowServeOptions(
  config: Partial<TTarsWorkflowFilesConfig> | null | undefined,
): TarsWorkflowServeOptions {
  return {
    spreadsheets: config?.spreadsheets ?? WORKFLOW_DEFAULTS.spreadsheets,
    spreadsheetMaxBytes: config?.spreadsheetMaxBytes ?? WORKFLOW_DEFAULTS.spreadsheetMaxBytes,
  };
}

/** The largest attachment an MCP tool's file field may take, from `tars.mcpFileInputs`. */
export function tarsMcpFileMaxBytes(
  config: Partial<TTarsMcpFileInputsConfig> | null | undefined,
): number {
  return config?.maxBytes ?? MCP_DEFAULTS.maxBytes;
}

export interface TarsFileParams {
  fileId: string;
}

export interface TarsFileRouteDeps<TFile extends TarsDownloadableFile> {
  /** The file with this id owned by this user, or null. */
  findFile: (fileId: string, userId: string) => Promise<TFile | null>;
  /** A readable stream of the file's bytes from whichever storage holds it. */
  openStream: (req: Request<TarsFileParams>, file: TFile) => Promise<NodeJS.ReadableStream>;
  /** The request's `tars.workflowFiles` limits; workbooks stay out when omitted. */
  workflowOptions?: (req: Request<TarsFileParams>) => TarsWorkflowServeOptions;
  /** The request's `tars.mcpFileInputs.maxBytes`; the schema default when omitted. */
  mcpMaxBytes?: (req: Request<TarsFileParams>) => number;
}

const queryString = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Used when a stored file has no name, or one `encodeURIComponent` rejects (a lone surrogate). */
const FALLBACK_FILENAME = 'download';

/** The `Content-Disposition` of a download named `filename`. */
export function tarsAttachmentDisposition(filename: unknown): string {
  let encoded = FALLBACK_FILENAME;
  if (typeof filename === 'string' && filename) {
    try {
      encoded = encodeURIComponent(filename);
    } catch {
      encoded = FALLBACK_FILENAME;
    }
  }
  return `attachment; filename*=UTF-8''${encoded}`;
}

/** Streams a stored file as a download; a storage failure mid-stream ends the response. */
export function sendTarsFileStream(
  res: Response,
  stream: NodeJS.ReadableStream,
  filename: unknown,
  logTag: string,
): void {
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', tarsAttachmentDisposition(filename));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  pipeTarsDownload(res, stream, logTag);
}

/** Pipes a download whose headers are already set; a failure mid-stream ends the response. */
export function pipeTarsDownload(
  res: Response,
  stream: NodeJS.ReadableStream,
  logTag: string,
): void {
  stream.on('error', (error) => {
    logger.error(`${logTag} Stream failed`, error);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.status(500).end();
  });
  /** `pipe` keeps the storage stream open when the download is cancelled mid-way. */
  res.on('close', () => {
    if (!res.writableFinished) {
      (stream as { destroy?: () => void }).destroy?.();
    }
  });
  stream.pipe(res);
}

/** `s` names the reference's scope; references without one are pwc_tars's spreadsheet refs. */
function scopeOf(value: unknown): TarsFileScope | null {
  const scope = queryString(value);
  if (!scope || scope === 'data') {
    return 'data';
  }
  return scope === 'workflow' || scope === 'mcp' ? scope : null;
}

const LOG_TOKEN = /^[\w.:-]{1,128}$/;

/**
 * A request value as the log may show it. The route answers unauthenticated callers and logs a
 * refusal before the signature is checked, so anything else (a newline, a long string) is `-`.
 */
const logToken = (value: unknown): string => {
  const text = queryString(value);
  return LOG_TOKEN.test(text) ? text : '-';
};

/** Keeps stored filenames on a single log line. */
const logFilename = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/[\r\n]+/g, ' ') : '';

type ServeOutcome =
  | 'expired'
  | 'invalid_signature'
  | 'invalid_scope'
  | 'not_found'
  | 'not_stored'
  | 'type_not_allowed'
  | 'too_large';

const STATUS_BY_OUTCOME: Record<ServeOutcome, number> = {
  expired: 403,
  invalid_signature: 403,
  invalid_scope: 403,
  not_found: 404,
  not_stored: 404,
  type_not_allowed: 404,
  too_large: 413,
};

/** The size a file may have under its scope, or undefined for no limit. */
function sizeLimitOf(
  scope: TarsFileScope,
  file: TarsDownloadableFile,
  options: TarsWorkflowServeOptions | undefined,
  mcpMaxBytes: number,
): number | undefined {
  if (scope === 'mcp') {
    return mcpMaxBytes;
  }
  return scope === 'workflow' && isWorkflowSpreadsheet(file.filename)
    ? options?.spreadsheetMaxBytes
    : undefined;
}

/** Why a stored file may not go out under `scope`, or null when it may. */
function refusalOf(
  scope: TarsFileScope,
  file: TarsDownloadableFile | null,
  options: TarsWorkflowServeOptions | undefined,
  limit: number | undefined,
): ServeOutcome | null {
  if (!file) {
    return 'not_found';
  }
  if (!isServableInScope(scope, file.filename, { spreadsheets: options?.spreadsheets })) {
    return 'type_not_allowed';
  }
  if (scope === 'mcp' && file.source === FileSources.text) {
    return 'not_stored';
  }
  return limit != null && (file.bytes ?? 0) > limit ? 'too_large' : null;
}

/**
 * Serves one file to a service that holds no LibreChat session: pwc_tars's
 * data tools (csv / xlsx / xls) or a Langflow flow (the attachment types it
 * reads, Excel workbooks unless `tars.workflowFiles.spreadsheets` is off), or an
 * MCP tool's file field (any type, up to `tars.mcpFileInputs.maxBytes`). The
 * signed reference is the whole authorization: it names the file, its owner and
 * its scope, expires within minutes, and the scope decides which file types are
 * ever served. Every request is logged with the file, owner, scope and the tool
 * call (`c`) the reference was minted for, so a flow's failed download can be
 * matched to the call that sent it.
 */
export function createTarsFileHandler<TFile extends TarsDownloadableFile>(
  deps: TarsFileRouteDeps<TFile>,
) {
  return async function sendTarsFile(req: Request<TarsFileParams>, res: Response): Promise<void> {
    if (!isTarsConfigured()) {
      res.status(404).end();
      return;
    }
    const started = Date.now();
    const { fileId } = req.params;
    const userId = queryString(req.query.u);
    const scope = scopeOf(req.query.s);
    const expires = Number(queryString(req.query.exp));
    const head = `${LOG_TAG} call=${logToken(req.query.c)} file=${logToken(fileId)} user=${logToken(userId)} scope=${scope ?? logToken(req.query.s)}`;
    const refuse = (outcome: ServeOutcome, detail = ''): void => {
      logger.warn(`${head} refused (${STATUS_BY_OUTCOME[outcome]} ${outcome})${detail}`);
      res.status(STATUS_BY_OUTCOME[outcome]).end();
    };
    if (scope == null) {
      refuse('invalid_scope');
      return;
    }
    const sig = {
      scope,
      fileId,
      userId,
      expires,
      signature: queryString(req.query.sig),
    };
    const valid = verifyTarsFileSignature(sig, started);
    if (!valid) {
      const expired =
        Number.isSafeInteger(expires) &&
        expires > 0 &&
        expires * 1000 < started &&
        verifyTarsFileSignature(sig, expires * 1000);
      refuse(expired ? 'expired' : 'invalid_signature');
      return;
    }
    try {
      const file = await deps.findFile(fileId, userId);
      const options = scope === 'workflow' ? deps.workflowOptions?.(req) : undefined;
      const mcpMaxBytes = deps.mcpMaxBytes?.(req) ?? MCP_DEFAULTS.maxBytes;
      const limit = file ? sizeLimitOf(scope, file, options, mcpMaxBytes) : undefined;
      const refusal = refusalOf(scope, file, options, limit);
      if (refusal || !file) {
        const named = file ? ` name=${logFilename(file.filename)} bytes=${file.bytes ?? '?'}` : '';
        const over = refusal === 'too_large' ? ` limit=${limit}` : '';
        refuse(refusal ?? 'not_found', `${named}${over}`);
        return;
      }
      const stream = await deps.openStream(req, file);
      res.once('finish', () => {
        if (res.statusCode !== 200) {
          return;
        }
        logger.info(
          `${head} served name=${logFilename(file.filename)} bytes=${file.bytes ?? '?'} ms=${Date.now() - started}`,
        );
      });
      sendTarsFileStream(res, stream, file.filename, head);
    } catch (error) {
      logger.error(`${head} could not serve the file`, error);
      if (!res.headersSent) {
        res.status(500).end();
      }
    }
  };
}
