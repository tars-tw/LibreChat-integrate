import { TARS_MODEL_TYPES } from 'librechat-data-provider';
import type { TTarsModelProfile } from 'librechat-data-provider';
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

/** The description in the UI language, falling back to the other one; plain text drops its `[tag]` prefix. */
export const displayDescription = (raw: string | null | undefined, language: string): string => {
  const parsed = parseObject(raw);
  if (!parsed) {
    return (raw ?? '').replace(/^\[.*?\]\s*/, '');
  }
  const preferred = language.toLowerCase().startsWith('zh') ? [ZH, EN] : [EN, ZH];
  return preferred.map((key) => textOf(parsed[key])).find(Boolean) ?? '';
};

/** Whether the model can answer a chat; one that sets no `capability` can, as pwc_tars reads it. */
const isChatModel = (config: string | null | undefined): boolean => {
  const capability = parseObject(config)?.capability;
  return !capability || capability === 'chat';
};

/**
 * Why a model cannot be the default one, or null when it can: pwc_tars only takes an
 * enabled chat model that is open to everyone, so everyone can start on it.
 */
export const defaultBlockedReason = ({
  enabled,
  restricted,
  config,
}: {
  enabled: boolean;
  /** Not open to everyone: assigned to particular users or groups, or to nobody. */
  restricted: boolean;
  config: string | null | undefined;
}): TranslationKeys | null => {
  if (!enabled) {
    return 'com_ui_tars_models_default_blocked_disabled';
  }
  if (restricted) {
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

export const errorMessage = (error: unknown): string | undefined =>
  (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
