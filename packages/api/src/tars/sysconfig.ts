import { logger } from '@librechat/data-schemas';
import { ErrorTypes, EModelEndpoint, extractEnvVariable } from 'librechat-data-provider';
import { tarsFetch, isTarsConfigured } from './client';
import { isUserProvided } from '~/utils';

/** A pwc_tars system parameter (系統參數設定). Mirrors `SysConfig.to_dict()`. */
export interface TarsSysConfig {
  id: number;
  category: string | null;
  key: string;
  value: string | null;
  type: string;
  description: string | null;
  status: string;
  is_displayed: boolean;
  created_by: string;
  created_name: string;
  updated_by: string | null;
  updated_name: string | null;
  created_at: string;
  updated_at: string | null;
}

/** Update payload; pwc_tars only touches fields that are present and non-null. */
export interface TarsSysConfigUpdate {
  key: string;
  value?: string;
  description?: string;
  status?: string;
}

/** Providers whose API key can be centrally managed in the pwc_tars sys_config table. */
export type TarsKeyedProvider =
  | EModelEndpoint.openAI
  | EModelEndpoint.anthropic
  | EModelEndpoint.google;

const TARS_PROVIDER_KEY_MAP: Record<TarsKeyedProvider, string> = {
  [EModelEndpoint.openAI]: 'KEY_OPEN_AI_API',
  [EModelEndpoint.anthropic]: 'KEY_ANTHROPIC_API',
  [EModelEndpoint.google]: 'KEY_GEMINI_API',
};

/** What a refused attempt to save a personal key answers with. */
export const TARS_MANAGED_KEY_ERROR = 'The API key for this provider is set by an administrator.';

/**
 * Whether an endpoint's API key belongs to the admins alone (模型金鑰管理): users can neither save
 * a key of their own for it nor have one saved earlier used. Without TARS nothing is managed.
 */
export function isTarsManagedKey(endpoint: string): endpoint is TarsKeyedProvider {
  return (
    isTarsConfigured() && Object.prototype.hasOwnProperty.call(TARS_PROVIDER_KEY_MAP, endpoint)
  );
}

/** The retired Assistants API, whose saved key is an OpenAI one: it downloads its stored files. */
const ASSISTANTS_KEY_NAME = 'assistants';

/** Whether `PUT /api/keys` refuses a key under this name, so no form may ask for one. */
export function refusesPersonalKey(name: string): boolean {
  return isTarsManagedKey(name) || (isTarsConfigured() && name === ASSISTANTS_KEY_NAME);
}

/**
 * Every sys_config row, regardless of `is_displayed`. `/api/sys_config/prepare_data`
 * is not used because pwc_tars seeds the provider keys with `is_displayed=false`
 * (its own UI edits them on the system-settings page), so that listing omits them.
 */
const SYSCONFIG_LIST_PATH = '/api/settings/list_sys_configs';
const SYSCONFIG_CACHE_TTL_MS = 30_000;
/** The chat path must not hang on a down pwc_tars, so this is far below tarsFetch's default. */
const SYSCONFIG_FETCH_TIMEOUT_MS = 3_000;

let cachedKeys: Map<string, string> | null = null;
let cachedAt = 0;
let hasReadKeys = false;
let inflight: Promise<Map<string, string> | null> | null = null;

/** All system parameters; callers filter on `is_displayed` where the listing needs it. */
export async function fetchTarsSysConfigs(baseUrl?: string): Promise<TarsSysConfig[]> {
  const data = await tarsFetch<TarsSysConfig[]>(SYSCONFIG_LIST_PATH, { baseUrl });
  return data ?? [];
}

/** Drops the cached key map so the next chat request re-reads sys_config. */
export function invalidateTarsSysConfigCache(): void {
  cachedKeys = null;
  hasReadKeys = false;
  cachedAt = 0;
  inflight = null;
}

export async function updateTarsSysConfig(
  updater: { tarsId: string; name: string },
  input: TarsSysConfigUpdate,
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/sys_config/update_sys_config', {
    method: 'PUT',
    body: { ...input, updated_by: updater.tarsId, updated_name: updater.name },
    baseUrl,
  });
  invalidateTarsSysConfigCache();
}

/**
 * '', whitespace, or 'DEFAULT' (any case) means "unset" by pwc_tars convention. So does the
 * `user_provided` sentinel: taken as a key, it would send the caller to the user's personal one.
 */
function isValidKeyValue(value: string | null): value is string {
  const trimmed = value?.trim();
  return !!trimmed && trimmed.toUpperCase() !== 'DEFAULT' && !isUserProvided(trimmed);
}

async function refreshKeyCache(): Promise<Map<string, string> | null> {
  try {
    const rows = await tarsFetch<TarsSysConfig[]>(SYSCONFIG_LIST_PATH, {
      timeoutMs: SYSCONFIG_FETCH_TIMEOUT_MS,
    });
    const keys = new Map<string, string>();
    for (const row of rows ?? []) {
      if (row.status === 'active' && isValidKeyValue(row.value)) {
        keys.set(row.key, row.value.trim());
      }
    }
    cachedKeys = keys;
    hasReadKeys = true;
  } catch (error) {
    logger.warn(
      `[TarsSysConfig] Failed to refresh sys_config keys; ${
        cachedKeys ? 'serving stale values' : 'falling back to env'
      }`,
      error,
    );
    cachedKeys = cachedKeys ?? new Map<string, string>();
  } finally {
    cachedAt = Date.now();
    inflight = null;
  }
  return cachedKeys;
}

/**
 * The active sys_config value for `key`, from a per-process TTL cache.
 * Concurrent chat requests share one in-flight fetch; on failure the previous
 * values are served (or an empty negative cache on cold start) so a down
 * pwc_tars is retried at most once per TTL. Returns undefined when the TARS
 * integration is unconfigured or the key is absent/invalid/inactive.
 */
export async function getTarsSysConfigValue(key: string): Promise<string | undefined> {
  if (!isTarsConfigured()) {
    return undefined;
  }
  if (!cachedKeys || Date.now() - cachedAt >= SYSCONFIG_CACHE_TTL_MS) {
    inflight = inflight ?? refreshKeyCache();
    await inflight;
  }
  return cachedKeys?.get(key);
}

/** Whether sys_config has been read, so an absent key is really unset rather than pwc_tars being down. */
export function hasReadTarsSysConfig(): boolean {
  return hasReadKeys;
}

/** The active sys_config API key for a provider — see {@link getTarsSysConfigValue}. */
export async function getTarsProviderApiKey(
  provider: TarsKeyedProvider,
): Promise<string | undefined> {
  return getTarsSysConfigValue(TARS_PROVIDER_KEY_MAP[provider]);
}

/**
 * Precedence: active/valid sys_config value > env value. With TARS configured the `user_provided`
 * env sentinel means the key lives in sys_config and nowhere else, so an absent one throws
 * `NO_USER_KEY` and a personal key is never read. Without TARS the sentinel passes through to
 * the per-user key flow.
 */
export async function resolveTarsProviderKey(
  envValue: string | undefined,
  provider: TarsKeyedProvider,
): Promise<string | undefined> {
  const managedKey = await getTarsProviderApiKey(provider);
  if (managedKey) {
    return managedKey;
  }
  if (isUserProvided(envValue) && isTarsManagedKey(provider)) {
    throw new Error(JSON.stringify({ type: ErrorTypes.NO_USER_KEY }));
  }
  return envValue;
}

/** A `librechat.yaml` value of the form `${tars:KEY}`: read from pwc_tars sys_config, not env. */
const SYSCONFIG_REF_PATTERN = /^\$\{tars:([^}]+)\}$/;

/** The sys_config key a `${tars:KEY}` config value names, or undefined for any other value. */
export function parseTarsConfigRef(value: string): string | undefined {
  return SYSCONFIG_REF_PATTERN.exec(value.trim())?.[1];
}

/**
 * Resolves a config value that may name a pwc_tars sys_config key, e.g. a
 * custom endpoint's `apiKey: '${tars:KEY_OPEN_AI_API}'`, so a key an admin
 * rotates in pwc_tars needs no LibreChat change. Any other value goes through
 * env resolution unchanged. A reference with no active value is returned as
 * written, which the caller's unresolved-placeholder check then rejects.
 */
export async function resolveTarsConfigValue(value: string): Promise<string> {
  const key = parseTarsConfigRef(value);
  if (!key) {
    return extractEnvVariable(value);
  }
  return (await getTarsSysConfigValue(key)) ?? value;
}

/**
 * A provider schema whose `apiKey` may be a `${tars:KEY}` reference (speech
 * STT/TTS), with the key read from pwc_tars sys_config. Other values pass
 * through for the caller's own env resolution; a reference with no active
 * value throws rather than sending the placeholder as a bearer token.
 */
export async function resolveTarsSchemaApiKey<T extends { apiKey?: string }>(
  schema: T,
): Promise<T> {
  const key = schema.apiKey ? parseTarsConfigRef(schema.apiKey) : undefined;
  if (!key) {
    return schema;
  }
  const apiKey = await getTarsSysConfigValue(key);
  if (!apiKey) {
    throw new Error(`pwc_tars sys_config "${key}" has no active value`);
  }
  return { ...schema, apiKey };
}
