import { TARS_MEMORY_LIMITS } from 'librechat-data-provider';
import type { TTarsMemory, TTarsMemoryType } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks/useLocalize';

export interface TarsMemoryError {
  key: TranslationKeys;
  values?: Record<string, number>;
}

/** The categories pwc_tars's extraction prompt writes; anything else shows as stored. */
const CATEGORY_LABELS: Record<string, TranslationKeys> = {
  fact: 'com_ui_tars_memory_category_fact',
  preference: 'com_ui_tars_memory_category_preference',
  requirement: 'com_ui_tars_memory_category_requirement',
  constraint: 'com_ui_tars_memory_category_constraint',
  decision: 'com_ui_tars_memory_category_decision',
};

export const categoryLabelKey = (category: string): TranslationKeys | undefined =>
  CATEGORY_LABELS[category.trim().toLowerCase()];

/** One line of the list: a whole semantic record, or one preference of the profile record. */
export interface TarsMemoryRow {
  key: string;
  memory: TTarsMemory;
  text: string;
  /** The line of `memory.items` this row is; absent on a semantic record. */
  itemIndex?: number;
}

/** The list's rows, preferences first since they apply to every conversation. */
export function toTarsMemoryRows(memories: readonly TTarsMemory[]): TarsMemoryRow[] {
  const preferences: TarsMemoryRow[] = [];
  const highlights: TarsMemoryRow[] = [];
  for (const memory of memories) {
    if (memory.memory_type !== 'profile') {
      highlights.push({ key: memory.id, memory, text: memory.content });
      continue;
    }
    (memory.items ?? []).forEach((text, itemIndex) => {
      preferences.push({ key: `${memory.id}:${itemIndex}`, memory, text, itemIndex });
    });
  }
  return [...preferences, ...highlights];
}

/** The whole profile with this row's line replaced by `text`, which may hold several lines. */
export function withEditedItem({ memory, itemIndex }: TarsMemoryRow, text: string): string {
  return (memory.items ?? []).map((item, index) => (index === itemIndex ? text : item)).join('\n');
}

/** pwc_tars's `_BULLET_PATTERN`: "-" and "*" are bullets only before whitespace, so "-5 度" stays. */
const BULLET_PATTERN = /^(?:[•·]\s*|[-*](?:\s+|$))+/;

/** The lines pwc_tars keeps of an edited profile: bullets and blank lines go. */
export const profileLines = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim().replace(BULLET_PATTERN, '').trim())
    .filter(Boolean);

/**
 * pwc_tars's profile limits, on the lines given and the size the profile would reach.
 * `itemsError` is what passing the item limit says, which depends on what the profile
 * already holds. `heldItems` grandfathers a profile stored past the limits: it may keep
 * its size and its long lines unchanged, so the user can delete their way back under them.
 */
function getProfileError(
  lines: string[],
  total: number,
  itemsError: TarsMemoryError,
  heldItems: readonly string[] = [],
): TarsMemoryError | null {
  const { profileMaxItems, profileMaxItemChars } = TARS_MEMORY_LIMITS;
  if (lines.length === 0) {
    return { key: 'com_ui_field_required' };
  }
  if (total > Math.max(profileMaxItems, heldItems.length)) {
    return itemsError;
  }
  const heldLong = new Set(heldItems.filter((item) => item.length > profileMaxItemChars));
  return lines.some((line) => line.length > profileMaxItemChars && !heldLong.has(line))
    ? { key: 'com_ui_tars_memory_error_profile_length', values: { max: profileMaxItemChars } }
    : null;
}

/** The item-limit error of an edit: a profile already past the limit may only shrink. */
function editItemsError(total: number, held: number): TarsMemoryError {
  const max = TARS_MEMORY_LIMITS.profileMaxItems;
  return held > max
    ? { key: 'com_ui_tars_memory_error_profile_held', values: { held, max } }
    : { key: 'com_ui_tars_memory_error_profile_items', values: { max, total } };
}

/** The item-limit error of an add, naming how full the profile is and how much was typed. */
function addItemsError(held: number, adding: number): TarsMemoryError {
  const max = TARS_MEMORY_LIMITS.profileMaxItems;
  return held >= max
    ? { key: 'com_ui_tars_memory_error_profile_full', values: { held, max } }
    : {
        key: 'com_ui_tars_memory_error_profile_room',
        values: { held, max, adding, room: max - held },
      };
}

/** The same limits pwc_tars enforces on save, so a bad edit never leaves the dialog. */
export function getTarsMemoryError(
  type: TTarsMemoryType,
  text: string,
  heldItems: readonly string[] = [],
): TarsMemoryError | null {
  if (type === 'profile') {
    const lines = profileLines(text);
    const itemsError = editItemsError(lines.length, heldItems.length);
    return getProfileError(lines, lines.length, itemsError, heldItems);
  }
  const fact = text.split(/\s+/).filter(Boolean).join(' ');
  if (!fact) {
    return { key: 'com_ui_field_required' };
  }
  const { semanticMaxChars: max } = TARS_MEMORY_LIMITS;
  return fact.length > max
    ? { key: 'com_ui_tars_memory_error_semantic_length', values: { max } }
    : null;
}

/** What adding `text` to a profile holding `heldItems` would do; repeats of held lines do not count. */
export function getTarsMemoryAddCount(text: string, heldItems: readonly string[]) {
  const lines = profileLines(text);
  const held = new Set(heldItems).size;
  const total = new Set([...heldItems, ...lines]).size;
  return { lines, held, adding: total - held, total };
}

/** Checks lines being added to a profile that already holds `heldItems`; repeats do not count. */
export function getTarsMemoryAddError(
  text: string,
  heldItems: readonly string[],
): TarsMemoryError | null {
  const { lines, held, adding, total } = getTarsMemoryAddCount(text, heldItems);
  return getProfileError(lines, total, addItemsError(held, adding));
}

/** What a failed save or delete tells the user, by what the status means for this API. */
export function getTarsMemoryFailureKey(error: unknown): TranslationKeys {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  if (status === 404) {
    return 'com_ui_tars_memory_error_stale';
  }
  if (status === 400) {
    return 'com_ui_tars_memory_error_invalid';
  }
  if (status === 504) {
    return 'com_ui_tars_memory_error_timeout';
  }
  return status === 503 ? 'com_ui_tars_memory_error_load' : 'com_ui_tars_memory_error_save';
}
