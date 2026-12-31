import { logger } from '@librechat/data-schemas';
import { tarsConfigSchema } from 'librechat-data-provider';
import type {
  TTarsToolMemoryConfig,
  TTarsToolMemorySettingsPayload,
  TTarsToolMemorySettingsUpdate,
} from 'librechat-data-provider';
import { getTarsSysConfigValue, invalidateTarsSysConfigCache } from './sysconfig';
import { isTarsConfigured, tarsFetch } from './client';

const TOOL_MEMORY_DEFAULTS: TTarsToolMemoryConfig = tarsConfigSchema.parse({}).toolMemory;

const SYS_CONFIG_KEYS = {
  enabled: 'TOOL_MEMORY_ENABLED',
  shadowMode: 'TOOL_MEMORY_SHADOW_MODE',
  toolCountThreshold: 'TOOL_MEMORY_TOOL_COUNT_THRESHOLD',
  maxInitialTools: 'TOOL_MEMORY_MAX_INITIAL_TOOLS',
  maxInitialSchemaTokens: 'TOOL_MEMORY_MAX_INITIAL_SCHEMA_TOKENS',
  recommendTimeoutMs: 'TOOL_MEMORY_RECOMMEND_TIMEOUT_MS',
  loadAllAfterSearches: 'TOOL_MEMORY_LOAD_ALL_AFTER_SEARCHES',
} as const;

interface TarsEnvelope<T> {
  data?: T;
}

function parseOptionalBool(raw: string | undefined): boolean | undefined {
  if (raw == null) {
    return undefined;
  }
  const normalized = raw.trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) {
    return true;
  }
  if (['false', '0', 'no', 'off'].includes(normalized)) {
    return false;
  }
  return undefined;
}

function parseOptionalInt(raw: string | undefined, min: number, max: number): number | undefined {
  if (raw == null || raw.trim() === '') {
    return undefined;
  }
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return undefined;
  }
  return parsed;
}

/**
 * Resolves effective Tool Memory runtime config.
 * Precedence: pwc_tars `sys_config` (admin UI) > `librechat.yaml` > built-in defaults.
 */
export async function resolveTarsToolMemoryRuntimeConfig(
  yamlConfig?: Partial<TTarsToolMemoryConfig> | null,
): Promise<TTarsToolMemoryConfig> {
  const fallback: TTarsToolMemoryConfig = {
    enabled: yamlConfig?.enabled ?? TOOL_MEMORY_DEFAULTS.enabled,
    shadowMode: yamlConfig?.shadowMode ?? TOOL_MEMORY_DEFAULTS.shadowMode,
    recommendTimeoutMs: yamlConfig?.recommendTimeoutMs ?? TOOL_MEMORY_DEFAULTS.recommendTimeoutMs,
    toolCountThreshold: yamlConfig?.toolCountThreshold ?? TOOL_MEMORY_DEFAULTS.toolCountThreshold,
    maxInitialTools: yamlConfig?.maxInitialTools ?? TOOL_MEMORY_DEFAULTS.maxInitialTools,
    maxInitialSchemaTokens:
      yamlConfig?.maxInitialSchemaTokens ?? TOOL_MEMORY_DEFAULTS.maxInitialSchemaTokens,
    loadAllAfterSearches:
      yamlConfig?.loadAllAfterSearches ?? TOOL_MEMORY_DEFAULTS.loadAllAfterSearches,
  };
  if (!isTarsConfigured()) {
    return { ...fallback, enabled: false };
  }
  const [enabledRaw, shadowRaw, thresholdRaw, maxToolsRaw, maxTokensRaw, timeoutRaw, loadAllRaw] =
    await Promise.all([
      getTarsSysConfigValue(SYS_CONFIG_KEYS.enabled),
      getTarsSysConfigValue(SYS_CONFIG_KEYS.shadowMode),
      getTarsSysConfigValue(SYS_CONFIG_KEYS.toolCountThreshold),
      getTarsSysConfigValue(SYS_CONFIG_KEYS.maxInitialTools),
      getTarsSysConfigValue(SYS_CONFIG_KEYS.maxInitialSchemaTokens),
      getTarsSysConfigValue(SYS_CONFIG_KEYS.recommendTimeoutMs),
      getTarsSysConfigValue(SYS_CONFIG_KEYS.loadAllAfterSearches),
    ]);

  const toolCountThreshold = parseOptionalInt(thresholdRaw, 5, 100) ?? fallback.toolCountThreshold;
  let maxInitialTools = parseOptionalInt(maxToolsRaw, 3, 30) ?? fallback.maxInitialTools;
  if (maxInitialTools >= toolCountThreshold) {
    maxInitialTools = Math.max(3, toolCountThreshold - 1);
  }

  return {
    enabled: parseOptionalBool(enabledRaw) ?? fallback.enabled,
    shadowMode: parseOptionalBool(shadowRaw) ?? fallback.shadowMode,
    toolCountThreshold,
    maxInitialTools,
    maxInitialSchemaTokens:
      parseOptionalInt(maxTokensRaw, 1000, 20000) ?? fallback.maxInitialSchemaTokens,
    recommendTimeoutMs: parseOptionalInt(timeoutRaw, 300, 5000) ?? fallback.recommendTimeoutMs,
    loadAllAfterSearches: parseOptionalInt(loadAllRaw, 1, 5) ?? fallback.loadAllAfterSearches,
  };
}

/** Reads Tool Memory admin settings, model options, and warm-up status from pwc_tars. */
export async function fetchTarsToolMemorySettings(
  tarsId: string,
): Promise<TTarsToolMemorySettingsPayload> {
  const reply = await tarsFetch<TarsEnvelope<TTarsToolMemorySettingsPayload>>(
    '/api/tool-memory/settings',
    { asUser: tarsId },
  );
  if (!reply?.data) {
    throw new Error('Empty tool memory settings payload from pwc_tars');
  }
  return reply.data;
}

/** Updates Tool Memory admin settings in pwc_tars and immediately invalidates sys_config cache. */
export async function saveTarsToolMemorySettings(
  tarsId: string,
  payload: TTarsToolMemorySettingsUpdate,
): Promise<TTarsToolMemorySettingsPayload> {
  const reply = await tarsFetch<TarsEnvelope<TTarsToolMemorySettingsPayload>>(
    '/api/tool-memory/settings',
    {
      method: 'PUT',
      body: payload,
      asUser: tarsId,
    },
  );
  invalidateTarsSysConfigCache();
  const data = reply?.data;
  if (!data) {
    throw new Error('Empty tool memory settings update response from pwc_tars');
  }
  logger.info(
    `[tars-tool-memory] event=settings_updated changed_keys=${(data.changed_keys ?? []).join(',') || 'none'} embedding_profile_changed=${Boolean(data.embedding_profile_changed)}`,
  );
  return data;
}
