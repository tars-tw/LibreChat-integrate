import { logger } from '@librechat/data-schemas';
import { tarsConfigSchema } from 'librechat-data-provider';
import type { TTarsFileDecryptionConfig } from 'librechat-data-provider';
import { getTarsBaseUrl, isTarsConfigured } from '../client';
import { getTarsSysConfigValue } from '../sysconfig';

const DECRYPT_PATH = '/api/langflow-service/files/decrypt';
const SERVICE_KEY_CONFIG = 'KEY_LANGFLOW_API_KEY';
const SERVICE_KEY_HEADER = 'X-TARS-Service-Key';
const TARS_USER_HEADER = 'X-TARS-User-Id';
const FILE_NAME_HEADER = 'X-File-Name';
const CHANNEL_HEADER = 'X-TARS-Source-Channel';
const DEFAULTS: TTarsFileDecryptionConfig = tarsConfigSchema.parse({}).fileDecryption;
// Only forward user-actionable gateway statuses; map 401/403/3xx to 502 so the client
// auth interceptor does not treat a gateway service-key failure as a session expiry.
const FORWARDABLE_GATEWAY_STATUSES = new Set([400, 413, 422, 428, 429, 502, 503, 504]);

export class TarsFileDecryptionError extends Error {
  public readonly code: string;
  public readonly userErrorStatusCode: number;
  public readonly missingFields?: string[];

  constructor(
    message: string,
    options: { code?: string; statusCode?: number; missingFields?: string[] } = {},
  ) {
    super(message);
    this.name = 'TarsFileDecryptionError';
    this.code = options.code ?? 'DECRYPT_UPSTREAM_ERROR';
    this.userErrorStatusCode = options.statusCode ?? 502;
    this.missingFields = options.missingFields;
  }
}

/** Safe cross-realm / mock-tolerant guard for `TarsFileDecryptionError`. */
export function isTarsFileDecryptionError(error: unknown): error is TarsFileDecryptionError {
  if (error instanceof TarsFileDecryptionError) {
    return true;
  }
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'TarsFileDecryptionError' &&
    typeof (error as { userErrorStatusCode?: unknown }).userErrorStatusCode === 'number'
  );
}

export interface DecryptGatewayParams {
  buffer: Buffer;
  filename: string;
  tarsUserId?: string;
  sourceChannel: string;
  configOverride?: Partial<TTarsFileDecryptionConfig>;
}

export interface DecryptGatewayResult {
  buffer: Buffer;
  status: string;
  decrypted: boolean;
}

/** Sends raw bytes to pwc_tars's centralized decryption gateway (token & CA cert stay on pwc_tars). */
export async function callTarsDecryptGateway(
  params: DecryptGatewayParams,
): Promise<DecryptGatewayResult> {
  if (!isTarsConfigured()) {
    throw new TarsFileDecryptionError('尚未設定 TARS 服務，無法執行檔案解密', {
      code: 'DECRYPT_UNREACHABLE',
      statusCode: 503,
    });
  }
  const baseUrl = getTarsBaseUrl();
  const serviceKey = await getTarsSysConfigValue(SERVICE_KEY_CONFIG);
  if (!serviceKey) {
    throw new TarsFileDecryptionError('尚未設定 TARS 服務金鑰（Service Key），無法執行檔案解密', {
      code: 'DECRYPT_CONFIG_INVALID',
      statusCode: 503,
    });
  }

  const cfg = { ...DEFAULTS, ...params.configOverride };
  const fileMb = params.buffer.length / (1024 * 1024);
  // Scale timeout with file size (60s + 0.5s/MB, capped at 900s) for large encrypted uploads.
  const effectiveTimeoutMs = Math.min(
    900_000,
    Math.max(cfg.timeoutMs, Math.ceil(60_000 + 500 * fileMb)),
  );
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effectiveTimeoutMs);

  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    [SERVICE_KEY_HEADER]: serviceKey,
    [FILE_NAME_HEADER]: encodeURIComponent(params.filename || 'file'),
    [CHANNEL_HEADER]: params.sourceChannel,
  };
  if (params.tarsUserId) {
    headers[TARS_USER_HEADER] = String(params.tarsUserId);
  }

  const startedAt = Date.now();
  let response: Response;
  let outBuffer: Buffer;
  let status: string;
  try {
    response = await fetch(`${baseUrl}${DECRYPT_PATH}`, {
      method: 'POST',
      headers,
      body: new Uint8Array(params.buffer),
      signal: controller.signal,
      redirect: 'manual',
    });

    if (!response.ok) {
      let message = `檔案解密失敗（HTTP ${response.status}）`;
      let code = 'DECRYPT_UPSTREAM_ERROR';
      let missingFields: string[] | undefined;
      try {
        const payload = (await response.json()) as {
          message?: string;
          error?: string;
          error_code?: string;
          missing_fields?: string[];
        };
        if (typeof payload.message === 'string' && payload.message.trim()) {
          message = payload.message.trim();
        } else if (typeof payload.error === 'string' && payload.error.trim()) {
          message = payload.error.trim();
        }
        if (typeof payload.error_code === 'string' && payload.error_code) {
          code = payload.error_code;
        }
        if (Array.isArray(payload.missing_fields)) {
          missingFields = payload.missing_fields;
        }
      } catch {
        // Non-JSON error body; keep generic safe message.
      }
      logger.warn('[TarsFileDecryption] Gateway returned non-2xx', {
        channel: params.sourceChannel,
        filename: params.filename,
        tarsUserId: params.tarsUserId ?? null,
        httpStatus: response.status,
        code,
        durationMs: Date.now() - startedAt,
        message,
      });
      const mappedStatusCode = FORWARDABLE_GATEWAY_STATUSES.has(response.status)
        ? response.status
        : 502;
      throw new TarsFileDecryptionError(message, {
        code,
        statusCode: mappedStatusCode,
        missingFields,
      });
    }

    // Keep body consumption inside the abort-timer window so stalled streams still time out.
    outBuffer = Buffer.from(await response.arrayBuffer());
    status = response.headers.get('x-tars-decrypt-status') ?? 'decrypted';
  } catch (error) {
    if (error instanceof TarsFileDecryptionError) {
      throw error;
    }
    const isAbort = error instanceof Error && error.name === 'AbortError';
    const code = isAbort ? 'DECRYPT_TIMEOUT' : 'DECRYPT_UNREACHABLE';
    logger.error('[TarsFileDecryption] Gateway request failed', {
      channel: params.sourceChannel,
      filename: params.filename,
      tarsUserId: params.tarsUserId ?? null,
      code,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    });
    throw new TarsFileDecryptionError(
      isAbort ? '檔案解密請求逾時，請稍後再試' : '無法連線至 TARS 檔案解密服務',
      {
        code,
        statusCode: isAbort ? 504 : 502,
      },
    );
  } finally {
    clearTimeout(timer);
  }

  logger.info('[TarsFileDecryption] Gateway succeeded', {
    channel: params.sourceChannel,
    filename: params.filename,
    tarsUserId: params.tarsUserId ?? null,
    status,
    httpStatus: response.status,
    inputBytes: params.buffer.length,
    outputBytes: outBuffer.length,
    durationMs: Date.now() - startedAt,
  });
  return {
    buffer: outBuffer,
    status,
    decrypted: status === 'decrypted',
  };
}
