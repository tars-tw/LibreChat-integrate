import { TARS_MEMORY_LIMITS } from 'librechat-data-provider';
import type { TarsMemoryError } from '../validate';
import { addItemsError, profileLines } from '../validate';

/** A line typed into the dialog, kept in typing order and grouped by commit batch for display. */
export interface NewItem {
  id: number;
  batch: number;
  text: string;
}

export interface ItemFlag {
  exists: boolean;
  repeat: boolean;
}

/** A line the profile already holds, with what the dialog will do to it on save. */
export interface HeldItem {
  id: number;
  original: string;
  /** What the line becomes: one line unless an edit split it, never empty (emptying removes). */
  lines: string[];
  removed: boolean;
}

/** What saving the dialog sends: an append, a rewrite of the whole profile, or its deletion. */
export type ProfileSave =
  | { kind: 'create'; content: string }
  | { kind: 'update'; id: string; content: string }
  | { kind: 'delete'; id: string };

export interface ProfileChanges {
  adding: number;
  editing: number;
  removing: number;
  /** How many items the profile holds once saved. */
  total: number;
}

const { profileMaxItems, profileMaxItemChars } = TARS_MEMORY_LIMITS;

export const toHeldItems = (items: readonly string[]): HeldItem[] =>
  items.map((original, id) => ({ id, original, lines: [original], removed: false }));

/** Newest commit batch first, while lines pasted or split together stay in reading order. */
export const orderNewItems = (items: readonly NewItem[]): NewItem[] =>
  [...items].sort((a, b) => b.batch - a.batch);

export const isEdited = (item: HeldItem): boolean =>
  !item.removed && (item.lines.length !== 1 || item.lines[0] !== item.original);

/** Sets a held line to what an edit typed: several lines split it, none removes it. */
export function editHeldItem(item: HeldItem, text: string): HeldItem {
  const lines = profileLines(text);
  return lines.length === 0
    ? { ...item, lines: [item.original], removed: true }
    : { ...item, lines, removed: false };
}

export const restoreHeldItem = (item: HeldItem): HeldItem => ({
  ...item,
  lines: [item.original],
  removed: false,
});

export const removeHeldItem = (item: HeldItem): HeldItem => ({
  ...item,
  lines: [item.original],
  removed: true,
});

/** The lines the profile keeps once saved, each once, in their stored order. */
export const keptLines = (held: readonly HeldItem[]): string[] => [
  ...new Set(held.flatMap((item) => (item.removed ? [] : item.lines))),
];

/**
 * The typed lines the profile does not keep yet, each once, in typing order: `items` followed by
 * `pending`, what is still in the field.
 */
export function addedLines(
  items: readonly NewItem[],
  pending: readonly string[],
  kept: readonly string[],
): string[] {
  const keep = new Set(kept);
  const typed = items.map((item) => item.text);
  return [...new Set([...typed, ...pending].filter((line) => !keep.has(line)))];
}

export function countChanges(held: readonly HeldItem[], added: readonly string[]): ProfileChanges {
  let editing = 0;
  let removing = 0;
  for (const item of held) {
    if (item.removed) {
      removing += 1;
    } else if (isEdited(item)) {
      editing += 1;
    }
  }
  /** Pure appends leave stored lines (including any pre-existing duplicates) untouched on the server. */
  const base = editing + removing > 0 ? keptLines(held).length : held.length;
  return { adding: added.length, editing, removing, total: base + added.length };
}

/** Lines the profile already holds past the length limit, which may stay as they are. */
export const heldLongLines = (heldItems: readonly string[]): Set<string> =>
  new Set(heldItems.filter((item) => item.length > profileMaxItemChars));

export const isTooLong = (line: string, heldLong: ReadonlySet<string>): boolean =>
  line.length > profileMaxItemChars && !heldLong.has(line);

export const hasLongHeldEdit = (
  held: readonly HeldItem[],
  heldLong: ReadonlySet<string>,
): boolean =>
  held.some((item) => isEdited(item) && item.lines.some((line) => isTooLong(line, heldLong)));

/** Flags each typed item (in typing order) by id: already kept, or repeating an earlier entry. */
export function newItemFlags(
  items: readonly NewItem[],
  kept: readonly string[],
): Map<number, ItemFlag> {
  const keep = new Set(kept);
  const seen = new Set<string>();
  const flags = new Map<number, ItemFlag>();
  for (const item of items) {
    flags.set(item.id, { exists: keep.has(item.text), repeat: seen.has(item.text) });
    seen.add(item.text);
  }
  return flags;
}

interface DraftCheck {
  held: readonly HeldItem[];
  added: readonly string[];
  /** What the profile held when the dialog opened, which grandfathers its limits. */
  heldItems: readonly string[];
  /** How many lines were typed, kept ones included, which tells "all exist" from "nothing". */
  typed: number;
  /** Whether the user may remove held lines, which decides what the item-limit error suggests. */
  canRemove: boolean;
}

/**
 * Validates the draft against pwc_tars's profile limits, matching `edited_content` and
 * `added_to_profile` grandfathering (older `pwc_tars` builds without `6954fe6c2` still fall back
 * to the save error toast when pure-appending alongside a stored over-long line).
 */
export function getProfileDraftError({
  held,
  added,
  heldItems,
  typed,
  canRemove,
}: DraftCheck): TarsMemoryError | null {
  const changes = countChanges(held, added);
  if (changes.adding + changes.editing + changes.removing === 0) {
    return {
      key:
        typed > 0
          ? 'com_ui_tars_memory_profile_error_exists'
          : 'com_ui_tars_memory_profile_error_none',
    };
  }
  const heldLong = heldLongLines(heldItems);
  const edited = held.flatMap((item) => (isEdited(item) ? item.lines : []));
  const long = [...new Set([...added, ...edited])].filter((line) =>
    isTooLong(line, heldLong),
  ).length;
  if (long > 0) {
    return {
      key: 'com_ui_tars_memory_profile_error_length',
      values: { count: long, max: profileMaxItemChars },
    };
  }
  const { total } = changes;
  if (total <= Math.max(profileMaxItems, heldItems.length)) {
    return null;
  }
  if (!canRemove) {
    return addItemsError(heldItems.length, changes.adding);
  }
  if (heldItems.length > profileMaxItems) {
    return {
      key: 'com_ui_tars_memory_error_profile_held',
      values: { held: heldItems.length, max: profileMaxItems },
    };
  }
  return {
    key: 'com_ui_tars_memory_profile_error_items',
    values: { max: profileMaxItems, total, over: total - profileMaxItems },
  };
}

/**
 * What to send. Only additions keep the append the panel always used, which also creates the
 * profile; any edit or removal rewrites the whole profile, and removing every line deletes it.
 */
export function planProfileSave(
  profileId: string | undefined,
  held: readonly HeldItem[],
  added: readonly string[],
): ProfileSave | null {
  const changed = held.some((item) => item.removed || isEdited(item));
  if (!changed || profileId == null) {
    return added.length > 0 ? { kind: 'create', content: added.join('\n') } : null;
  }
  const lines = [...keptLines(held), ...added];
  return lines.length === 0
    ? { kind: 'delete', id: profileId }
    : { kind: 'update', id: profileId, content: lines.join('\n') };
}

/** Case-insensitive match against what a held line was and what it becomes. */
export function matchesQuery(item: HeldItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') {
    return true;
  }
  return [item.original, ...item.lines].some((line) => line.toLowerCase().includes(needle));
}
