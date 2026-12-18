import { logger } from '@librechat/data-schemas';
import {
  tarsConfigSchema,
  tarsDecryptProbeBytes,
  matchesTarsDecryptPolicy,
  TARS_DECRYPT_UNKNOWN_POLICY,
  TARS_DECRYPT_DISABLED_POLICY,
} from 'librechat-data-provider';
import type {
  TTarsDecryptPolicy,
  TTarsDecryptMagicHeader,
  TTarsFileDecryptionConfig,
} from 'librechat-data-provider';
import type { TarsAccessEnvelope } from '../client';
import { getTarsSysConfigValue, hasReadTarsSysConfig } from '../sysconfig';
import { isTarsConfigured, tarsFetch, TarsRequestError } from '../client';

const POLICY_PATH = '/api/langflow-service/files/decryption-policy';
const SERVICE_KEY_CONFIG = 'KEY_LANGFLOW_API_KEY';
const SERVICE_KEY_HEADER = 'X-TARS-Service-Key';
const POLICY_FETCH_TIMEOUT_MS = 3_000;
const DEFAULTS: TTarsFileDecryptionConfig = tarsConfigSchema.parse({}).fileDecryption;

export type TarsDecryptionPolicy = TTarsDecryptPolicy;

const DISABLED_POLICY = TARS_DECRYPT_DISABLED_POLICY;
const UNKNOWN_POLICY = TARS_DECRYPT_UNKNOWN_POLICY;

let cachedPolicy: TarsDecryptionPolicy | null = null;
let cachedAt = 0;
let inflight: Promise<TarsDecryptionPolicy> | null = null;
let cacheGeneration = 0;

function normalizeExtensionList(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) {
    return [...fallback];
  }
  return raw
    .map((item) => (typeof item === 'string' ? item.trim().toLowerCase().replace(/^\./, '') : ''))
    .filter(Boolean);
}

function normalizeMagicHeaders(raw: unknown): TTarsDecryptMagicHeader[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: TTarsDecryptMagicHeader[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const candidate = entry as Partial<TTarsDecryptMagicHeader>;
    const offset =
      typeof candidate.offset === 'number' &&
      Number.isInteger(candidate.offset) &&
      candidate.offset >= 0
        ? candidate.offset
        : 0;
    const format = candidate.format === 'hex' ? 'hex' : 'ascii';
    const value = typeof candidate.value === 'string' ? candidate.value : '';
    if (value) {
      result.push({ offset, format, value });
    }
  }
  return result;
}

/** Sanitizes an untrusted policy response so null/malformed fields cannot poison the cache. */
function normalizePolicy(raw: unknown): TarsDecryptionPolicy {
  if (!raw || typeof raw !== 'object') {
    return DISABLED_POLICY;
  }
  const data = raw as Partial<TarsDecryptionPolicy>;
  const scopes =
    data.scopes && typeof data.scopes === 'object' && !Array.isArray(data.scopes)
      ? { ...data.scopes }
      : {};
  const maxFileBytes =
    typeof data.max_file_bytes === 'number' &&
    Number.isFinite(data.max_file_bytes) &&
    data.max_file_bytes >= 0
      ? data.max_file_bytes
      : DISABLED_POLICY.max_file_bytes;

  return {
    enabled: Boolean(data.enabled),
    trigger_mode: data.trigger_mode === 'always' ? 'always' : 'magic_bytes',
    magic_headers: normalizeMagicHeaders(data.magic_headers),
    include_extensions: normalizeExtensionList(data.include_extensions, []),
    exclude_extensions: normalizeExtensionList(
      data.exclude_extensions,
      DISABLED_POLICY.exclude_extensions,
    ),
    scopes,
    max_file_bytes: maxFileBytes,
    on_failure: data.on_failure === 'fallback_original' ? 'fallback_original' : 'fail_closed',
  };
}

/** Drops the cached decryption policy so the next upload reads fresh rules from pwc_tars. */
export function invalidateTarsDecryptionPolicyCache(): void {
  cacheGeneration += 1;
  cachedPolicy = null;
  cachedAt = 0;
  inflight = null;
}

async function fetchPolicyFromTars(generation: number): Promise<TarsDecryptionPolicy> {
  let resolved: TarsDecryptionPolicy = cachedPolicy ?? UNKNOWN_POLICY;
  try {
    const serviceKey = await getTarsSysConfigValue(SERVICE_KEY_CONFIG);
    if (!serviceKey) {
      logger.debug(
        '[TarsFileDecryption] Policy refresh skipped: KEY_LANGFLOW_API_KEY is not configured',
      );
      // Without the key nothing can be decrypted: the feature is off once pwc_tars confirms it is unset.
      if (hasReadTarsSysConfig()) {
        resolved = DISABLED_POLICY;
      }
      if (generation === cacheGeneration) {
        cachedPolicy = resolved;
      }
      return resolved;
    }
    const res = await tarsFetch<TarsAccessEnvelope<TarsDecryptionPolicy> | TarsDecryptionPolicy>(
      POLICY_PATH,
      {
        headers: { [SERVICE_KEY_HEADER]: serviceKey },
        timeoutMs: POLICY_FETCH_TIMEOUT_MS,
      },
    );
    const data =
      res != null && typeof res === 'object' && 'data' in res && 'success' in res
        ? (res as TarsAccessEnvelope<TarsDecryptionPolicy>).data
        : (res as TarsDecryptionPolicy | undefined);
    resolved = data ? normalizePolicy(data) : DISABLED_POLICY;
    // Discard stale in-flight writes if the cache was invalidated while this fetch was running.
    if (generation === cacheGeneration) {
      cachedPolicy = resolved;
    }
    logger.info('[TarsFileDecryption] Policy refreshed', {
      enabled: resolved.enabled,
      trigger_mode: resolved.trigger_mode,
      magic_headers: resolved.magic_headers.length,
      on_failure: resolved.on_failure,
    });
  } catch (error) {
    logger.warn(
      '[TarsFileDecryption] Failed to refresh decryption policy; serving the last known one',
      error,
    );
    // A pwc_tars from before this feature has no such route.
    const isUnsupported = error instanceof TarsRequestError && error.status === 404;
    resolved = isUnsupported ? DISABLED_POLICY : (cachedPolicy ?? UNKNOWN_POLICY);
    if (generation === cacheGeneration) {
      cachedPolicy = resolved;
    }
  } finally {
    if (generation === cacheGeneration) {
      cachedAt = Date.now();
      inflight = null;
    }
  }
  return generation === cacheGeneration ? (cachedPolicy ?? resolved) : resolved;
}

export async function getTarsDecryptionPolicy(
  configOverride?: Partial<TTarsFileDecryptionConfig>,
): Promise<TarsDecryptionPolicy> {
  const cfg = { ...DEFAULTS, ...configOverride };
  if (!cfg.enabled || !isTarsConfigured()) {
    return DISABLED_POLICY;
  }
  if (!cachedPolicy || Date.now() - cachedAt >= cfg.policyCacheTtlMs) {
    if (!inflight) {
      const generation = cacheGeneration;
      inflight = fetchPolicyFromTars(generation);
    }
    return inflight;
  }
  return cachedPolicy;
}

export function maxProbeBytes(policy: TarsDecryptionPolicy): number {
  return tarsDecryptProbeBytes(policy);
}

/**
 * Fast local pre-check: returns false in microseconds for non-encrypted files so zero HTTP calls happen.
 * The rules live in data-provider (`matchesTarsDecryptPolicy`), shared with the client.
 */
export function matchesDecryptionPolicy(
  head: Buffer,
  filename: string,
  channel: string,
  policy: TarsDecryptionPolicy,
): boolean {
  return matchesTarsDecryptPolicy(head, filename, channel, policy);
}
