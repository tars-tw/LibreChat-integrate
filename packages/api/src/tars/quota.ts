import { logger } from '@librechat/data-schemas';
import {
  ErrorTypes,
  resolveTarsTokenProvider,
  TARS_TOKEN_PROVIDER_LABELS,
} from 'librechat-data-provider';
import type { TTarsTokenQuotaConfig, TTarsMeteredProvider } from 'librechat-data-provider';
import type { TarsMyTokenQuota } from './token';
import { fetchTarsMyTokenQuotas } from './token';
import { isTarsConfigured } from './client';

const DEFAULT_TIMEOUT_MS = 5000;

/** A model call refused because the user has spent the pwc_tars token quota of its provider. */
export class TarsTokenQuotaError extends Error {
  readonly status = 429;
  /** Our own code: the chat reads `insufficient_quota` as a provider key that ran out. */
  readonly code: ErrorTypes.TARS_TOKEN_QUOTA = ErrorTypes.TARS_TOKEN_QUOTA;
  /** OpenAI's name for the same condition, for API callers. */
  readonly type = 'insufficient_quota';
  /** The refusal in words, for API callers; the message is the payload the chat localizes. */
  readonly reason: string;

  constructor(readonly info: TTarsMeteredProvider) {
    super(JSON.stringify({ type: ErrorTypes.TARS_TOKEN_QUOTA, info }));
    this.name = 'TarsTokenQuotaError';
    this.reason = `The usage quota for ${TARS_TOKEN_PROVIDER_LABELS[info]} has been reached.`;
  }
}

/** One read per turn, however many agents the turn initializes. */
const turnQuotas = new WeakMap<object, Promise<TarsMyTokenQuota[]>>();

async function readQuotas(tarsId: string, timeoutMs: number): Promise<TarsMyTokenQuota[]> {
  try {
    const quotas = await fetchTarsMyTokenQuotas(tarsId, undefined, timeoutMs);
    if (!Array.isArray(quotas)) {
      throw new Error('unexpected reply');
    }
    return quotas;
  } catch (error) {
    logger.warn(
      `[tars-quota] Could not read the token quota of user ${tarsId}; the turn goes on unchecked: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return [];
  }
}

/**
 * Reads the user's pwc_tars token quotas for this turn. Never rejects: a pwc_tars that cannot
 * answer leaves the turn unchecked rather than refusing every chat.
 *
 * @param turn The request (or run) every agent of the turn shares, which the read is kept for.
 */
export function primeTarsTokenQuota(
  turn: object,
  { tarsId, config }: { tarsId?: string | null; config?: Partial<TTarsTokenQuotaConfig> },
): Promise<TarsMyTokenQuota[]> {
  if (!tarsId || config?.enabled === false || !isTarsConfigured()) {
    return Promise.resolve([]);
  }
  const held = turnQuotas.get(turn);
  if (held) {
    return held;
  }
  const quotas = readQuotas(tarsId, config?.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  turnQuotas.set(turn, quotas);
  return quotas;
}

/** Throws `TarsTokenQuotaError` when the quota of the model's provider is spent. */
export function assertTarsTokenQuota(quotas: TarsMyTokenQuota[], model?: string | null): void {
  const provider = resolveTarsTokenProvider(model);
  if (provider == null) {
    return;
  }
  const quota = quotas.find((item) => item.provider === provider);
  if (quota?.quota_exceeded !== true || quota.unlimited === true) {
    return;
  }
  logger.info(
    `[tars-quota] Refused model ${model}: ${provider} quota spent (${quota.used} of ${quota.limit})`,
  );
  throw new TarsTokenQuotaError(provider);
}
