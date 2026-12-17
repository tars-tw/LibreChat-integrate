/**
 * Reading a file download within a byte cap, shared by the out-of-band fetchers (Workflow
 * output files, links in a tool's output).
 */

export interface MCPFileDownloadError {
  code:
    | 'invalid_path'
    | 'not_configured'
    | 'too_large'
    | 'redirect'
    | 'http_error'
    | 'timeout'
    | 'aborted'
    | 'network'
    | 'not_allowed'
    | 'not_a_file';
  status?: number;
  bytes?: number;
}

export type MCPFileDownloadResult =
  | { ok: true; buffer: Buffer }
  | { ok: false; error: MCPFileDownloadError };

/** The parts of a fetch response a download reads, met by both the global and undici `fetch`. */
export interface BodyResponse {
  headers: { get(name: string): string | null };
  body: {
    getReader(): ReadableStreamDefaultReader<Uint8Array>;
    cancel(reason?: unknown): Promise<void>;
  } | null;
  arrayBuffer(): Promise<ArrayBuffer>;
}

function parseContentLength(header: string | null): number | undefined {
  if (!header) {
    return undefined;
  }
  const parsed = Number(header.trim());
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

export async function readResponseWithLimit(
  response: BodyResponse,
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

export function combineSignals(
  timeoutSignal: AbortSignal,
  callerSignal?: AbortSignal,
): AbortSignal {
  if (!callerSignal) {
    return timeoutSignal;
  }
  return AbortSignal.any([callerSignal, timeoutSignal]);
}
