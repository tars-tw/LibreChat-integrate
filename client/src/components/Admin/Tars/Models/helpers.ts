import { TARS_MODEL_TYPES } from 'librechat-data-provider';
import type { TTarsModelProfile, TTarsModelProfileSync } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';

const ZH = 'zh-TW';
const EN = 'en-US';

export const isProfileEnabled = (profile: TTarsModelProfile): boolean =>
  Number(profile.status) === 1;

/** Display casing for stored type codes; the stored value itself never changes. */
const TYPE_DISPLAY: Partial<Record<string, string>> = { VLLM: 'vLLM' };

/** How a stored model type reads in the list, e.g. `VLLM` → `vLLM`. */
export const displayModelType = (type: string): string => TYPE_DISPLAY[type] ?? type;

/**
 * Badge colors by how common a type is: CLOUD fills most of the list, so it gets the
 * calmest tint; the rarer VLLM, GOOGLE_VERTEX and AZURE_OPENAI get hues that stand out.
 */
const TYPE_BADGE: Partial<Record<string, string>> = {
  CLOUD: 'bg-series-2/10 text-series-2',
  VLLM: 'bg-series-5/15 text-series-5',
  GOOGLE_VERTEX: 'bg-series-3/20 text-series-3',
  AZURE_OPENAI: 'bg-series-4/15 text-series-4',
};

/** Badge colors for a stored model type; a legacy type keeps the neutral surface. */
export const modelTypeBadgeClass = (type: string): string =>
  TYPE_BADGE[type] ?? 'bg-surface-tertiary text-text-primary';

/** The selectable types plus any legacy one still in use, for the list filter. */
export const collectModelTypes = (profiles: TTarsModelProfile[]): string[] => {
  const types = new Set<string>(TARS_MODEL_TYPES);
  for (const profile of profiles) {
    const type = profile.type?.trim();
    if (type) {
      types.add(type);
    }
  }
  return [...types].sort((a, b) => a.localeCompare(b));
};

const parseObject = (raw: string | null | undefined): Record<string, unknown> | null => {
  if (!raw?.trim()) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * The model selector shows a description per UI language, stored as
 * `{"zh-TW": …, "en-US": …}`. Older rows hold plain text, which reads the same
 * in every language.
 */
export const splitDescription = (raw: string | null | undefined): { zh: string; en: string } => {
  const parsed = parseObject(raw);
  if (parsed) {
    return { zh: textOf(parsed[ZH]), en: textOf(parsed[EN]) };
  }
  return { zh: raw ?? '', en: '' };
};

/**
 * Writes the two languages back into the stored JSON, keeping any other locale
 * an earlier editor put there. Both empty with nothing else left → ''.
 */
export const joinDescription = (raw: string | null | undefined, zh: string, en: string): string => {
  const next: Record<string, unknown> = { ...(parseObject(raw) ?? {}) };
  for (const [key, value] of [
    [ZH, zh.trim()],
    [EN, en.trim()],
  ] as const) {
    if (value) {
      next[key] = value;
    } else {
      delete next[key];
    }
  }
  return Object.keys(next).length > 0 ? JSON.stringify(next) : '';
};

/** The description in the UI language, falling back to the other one; plain text drops its `[tag]` prefix. */
export const displayDescription = (raw: string | null | undefined, language: string): string => {
  const parsed = parseObject(raw);
  if (!parsed) {
    return (raw ?? '').replace(/^\[.*?\]\s*/, '');
  }
  const preferred = language.toLowerCase().startsWith('zh') ? [ZH, EN] : [EN, ZH];
  return preferred.map((key) => textOf(parsed[key])).find(Boolean) ?? '';
};

/** pwc_tars rejects anything but a JSON object; an empty config means "no settings". */
export const isValidConfig = (text: string): boolean => !text.trim() || parseObject(text) != null;

export const formatConfig = (text: string): string => {
  const parsed = parseObject(text);
  return parsed ? JSON.stringify(parsed, null, 2) : text;
};

/** Whether the model can answer a chat; one that sets no `capability` can, as pwc_tars reads it. */
const isChatModel = (config: string | null | undefined): boolean => {
  const capability = parseObject(config)?.capability;
  return !capability || capability === 'chat';
};

/**
 * Why a model cannot be the default one, or null when it can: pwc_tars only takes an
 * enabled chat model that nobody in particular is assigned to, so everyone can start on it.
 */
export const defaultBlockedReason = ({
  enabled,
  assigned,
  config,
}: {
  enabled: boolean;
  assigned: boolean;
  config: string | null | undefined;
}): TranslationKeys | null => {
  if (!enabled) {
    return 'com_ui_tars_models_default_blocked_disabled';
  }
  if (assigned) {
    return 'com_ui_tars_models_default_blocked_assigned';
  }
  return isChatModel(config) ? null : 'com_ui_tars_models_default_blocked_not_chat';
};

/**
 * Whether an enabled model open to everyone is missing from the chat's list: pwc_tars leaves it
 * out while its server does not answer or its key is unusable. A list not loaded tells nothing.
 */
export const isUnavailable = (name: string, offered: string[] | null | undefined): boolean =>
  offered != null && !offered.some((item) => item.toLowerCase() === name.trim().toLowerCase());

/** How many live references pwc_tars moved onto another model, and which one. */
export const summarizeSync = (
  sync: TTarsModelProfileSync | null | undefined,
): { count: number; name: string } | null => {
  if (!sync?.target) {
    return null;
  }
  const count = sync.knowledge_base + sync.sys_model + sync.sys_rag_model + sync.sys_domain;
  return count > 0 ? { count, name: sync.target.name } : null;
};

export const errorStatus = (error: unknown): number | undefined =>
  (error as { response?: { status?: number } })?.response?.status;

export const errorMessage = (error: unknown): string | undefined =>
  (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
