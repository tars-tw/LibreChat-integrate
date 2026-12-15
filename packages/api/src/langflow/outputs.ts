import { logger } from '@librechat/data-schemas';
import type { MCPFileDownloader, MCPFileDownloadResult } from '~/mcp/files/tool';

const LOG_TAG = '[langflow/outputs]';

/** Strict relative path emitted by Langflow `sign_output_file_path`:
 *  `/api/v1/tars/output-files/<uuid>/<url-encoded-single-segment>?exp=<unix>&sig=<b64url>`. */
const OUTPUT_FILE_PATH =
  /^\/api\/v1\/tars\/output-files\/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\/([^/?#\\]+)\?exp=(\d+)&sig=([A-Za-z0-9_-]{16,128})$/;

const CALL_ID_TOKEN = /^[\w.:-]{1,128}$/;

function hasControlChar(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

const logName = (value: string): string => value.replace(/[\r\n]+/g, ' ');

interface ParsedOutputFilePath {
  flowId: string;
  fileName: string;
}

function parseWorkflowOutputFilePath(value: string): ParsedOutputFilePath | null {
  const match = OUTPUT_FILE_PATH.exec(value);
  if (!match) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(match[2]);
  } catch {
    return null;
  }
  if (
    !decoded ||
    decoded.startsWith('.') ||
    decoded.includes('/') ||
    decoded.includes('\\') ||
    decoded.includes('..') ||
    hasControlChar(decoded)
  ) {
    return null;
  }
  const expires = Number(match[3]);
  if (!Number.isSafeInteger(expires) || expires <= 0) {
    return null;
  }
  return { flowId: match[1], fileName: decoded };
}

/**
 * Whether `value` is a strictly well-formed relative Langflow output-file download path.
 * Rejects full URLs, path traversal, hidden names, control characters, and query smuggling.
 */
export function isValidWorkflowOutputFilePath(value: string): boolean {
  return parseWorkflowOutputFilePath(value) !== null;
}

function parseContentLength(header: string | null): number | undefined {
  if (!header) {
    return undefined;
  }
  const parsed = Number(header.trim());
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

async function readResponseWithLimit(
  response: Response,
  maxBytes: number,
): Promise<MCPFileDownloadResult> {
  const declared = parseContentLength(response.headers.get('content-length'));
  if (declared !== undefined && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    return { ok: false, error: { code: 'too_large', bytes: declared } };
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (!value || value.byteLength === 0) {
          continue;
        }
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return { ok: false, error: { code: 'too_large', bytes: total } };
        }
        chunks.push(value);
      }
      return { ok: true, buffer: Buffer.concat(chunks, total) };
    } finally {
      reader.releaseLock();
    }
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > maxBytes) {
    return { ok: false, error: { code: 'too_large', bytes: buffer.byteLength } };
  }
  return { ok: true, buffer };
}

function combineSignals(timeoutSignal: AbortSignal, callerSignal?: AbortSignal): AbortSignal {
  if (!callerSignal) {
    return timeoutSignal;
  }
  return AbortSignal.any([callerSignal, timeoutSignal]);
}

export interface WorkflowOutputFileFetcherOptions {
  /** Pinned Langflow origin (`resolveLangflowOrigin()`); URL hosts from MCP results are never used. */
  origin: string;
  /** Langflow system account API key (`LANGFLOW_API_KEY`). */
  apiKey: string;
  /** Optional fetch implementation for tests. */
  fetchImpl?: typeof fetch;
}

/**
 * Downloads published Workflow output files from Langflow out-of-band over HTTP.
 * Always pins the request to the configured `origin`, refuses redirects, authenticates with the
 * system `x-api-key`, and enforces a streaming byte cap before buffering the body.
 */
export function createWorkflowOutputFileFetcher({
  origin,
  apiKey,
  fetchImpl = fetch,
}: WorkflowOutputFileFetcherOptions): MCPFileDownloader {
  const pinnedOrigin = origin.trim().replace(/\/+$/, '');
  const trimmedKey = apiKey.trim();

  return async (downloadPath, { maxBytes, timeoutMs, call, signal }) => {
    if (!pinnedOrigin || !trimmedKey) {
      return { ok: false, error: { code: 'not_configured' } };
    }
    const safeCall = call && CALL_ID_TOKEN.test(call) ? call : undefined;
    const parsed = parseWorkflowOutputFilePath(downloadPath);
    if (!parsed) {
      logger.warn(`${LOG_TAG} call=${safeCall ?? '-'} refused invalid output-file path`);
      return { ok: false, error: { code: 'invalid_path' } };
    }
    const started = Date.now();
    const head = `${LOG_TAG} call=${safeCall ?? '-'} flow=${parsed.flowId} file=${logName(parsed.fileName)}`;
    const pathWithCall = safeCall
      ? `${downloadPath}&c=${encodeURIComponent(safeCall)}`
      : downloadPath;
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const requestSignal = combineSignals(timeoutSignal, signal);

    let response: Response;
    try {
      response = await fetchImpl(`${pinnedOrigin}${pathWithCall}`, {
        method: 'GET',
        headers: { 'x-api-key': trimmedKey },
        redirect: 'manual',
        signal: requestSignal,
      });
    } catch (error) {
      if (timeoutSignal.aborted) {
        logger.warn(`${head} download timed out after ${timeoutMs}ms`);
        return { ok: false, error: { code: 'timeout' } };
      }
      if (signal?.aborted) {
        logger.warn(`${head} download aborted ms=${Date.now() - started}`);
        return { ok: false, error: { code: 'aborted' } };
      }
      logger.warn(
        `${head} download network error: ${(error as Error)?.message ?? 'unknown'} ms=${Date.now() - started}`,
      );
      return { ok: false, error: { code: 'network' } };
    }

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      logger.warn(`${head} refused redirect response (${response.status})`);
      return { ok: false, error: { code: 'redirect', status: response.status } };
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      logger.warn(`${head} Langflow answered HTTP ${response.status} ms=${Date.now() - started}`);
      return { ok: false, error: { code: 'http_error', status: response.status } };
    }

    try {
      const result = await readResponseWithLimit(response, maxBytes);
      const elapsedMs = Date.now() - started;
      if (result.ok) {
        logger.info(`${head} downloaded bytes=${result.buffer.byteLength} ms=${elapsedMs}`);
      } else if (result.error.code === 'too_large') {
        logger.warn(
          `${head} refused (too_large) bytes=${result.error.bytes ?? '?'} limit=${maxBytes} ms=${elapsedMs}`,
        );
      }
      return result;
    } catch (error) {
      const elapsedMs = Date.now() - started;
      if (timeoutSignal.aborted) {
        logger.warn(`${head} stream timed out after ${timeoutMs}ms`);
        return { ok: false, error: { code: 'timeout' } };
      }
      if (signal?.aborted) {
        logger.warn(`${head} stream aborted ms=${elapsedMs}`);
        return { ok: false, error: { code: 'aborted' } };
      }
      logger.warn(
        `${head} stream read failed: ${(error as Error)?.message ?? 'unknown'} ms=${elapsedMs}`,
      );
      return { ok: false, error: { code: 'network' } };
    }
  };
}

/**
 * Returns a Workflow output-file fetcher when both Langflow origin and system API key are set,
 * or `undefined` otherwise (keeping `/api` wiring branch-free).
 */
export function resolveWorkflowOutputFileFetcher(
  origin: string | null | undefined,
  apiKey: string | undefined,
  fetchImpl?: typeof fetch,
): MCPFileDownloader | undefined {
  if (!origin?.trim() || !apiKey?.trim()) {
    return undefined;
  }
  return createWorkflowOutputFileFetcher({ origin, apiKey, fetchImpl });
}
