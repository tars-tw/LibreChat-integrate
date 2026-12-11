import { TARS_MEMORY_LIMITS } from 'librechat-data-provider';
import {
  isEdited,
  keptLines,
  addedLines,
  toHeldItems,
  countChanges,
  editHeldItem,
  matchesQuery,
  newItemFlags,
  heldLongLines,
  orderNewItems,
  removeHeldItem,
  hasLongHeldEdit,
  planProfileSave,
  restoreHeldItem,
  getProfileDraftError,
} from './draft';

const { profileMaxItems, profileMaxItemChars } = TARS_MEMORY_LIMITS;
const fill = (count: number) => Array.from({ length: count }, (_, i) => `item ${i}`);
const items = (...texts: string[]) => texts.map((text, id) => ({ id, batch: id, text }));

describe('held items', () => {
  it('splits an edit into several lines and removes one emptied', () => {
    const [first] = toHeldItems(['a']);
    expect(editHeldItem(first, '- b\n\nc')).toMatchObject({ lines: ['b', 'c'], removed: false });
    expect(editHeldItem(first, ' \n- ')).toMatchObject({ lines: ['a'], removed: true });
  });

  it('counts an edit back to the original as no edit', () => {
    const [first] = toHeldItems(['a']);
    expect(isEdited(editHeldItem(first, 'b'))).toBe(true);
    expect(isEdited(editHeldItem(editHeldItem(first, 'b'), 'a'))).toBe(false);
    expect(isEdited(restoreHeldItem(editHeldItem(first, 'b')))).toBe(false);
  });

  it('keeps each line once, without the removed ones', () => {
    const [a, b, c] = toHeldItems(['a', 'b', 'c']);
    expect(keptLines([a, editHeldItem(b, 'a\nd'), removeHeldItem(c)])).toEqual(['a', 'd']);
  });
});

describe('orderNewItems', () => {
  it('shows newest commit batch first while keeping lines in the same batch in reading order', () => {
    const typed = [
      { id: 0, batch: 0, text: 'first-a' },
      { id: 4, batch: 0, text: 'first-b' },
      { id: 1, batch: 1, text: 'second' },
      { id: 2, batch: 2, text: 'paste-1' },
      { id: 3, batch: 2, text: 'paste-2' },
    ];
    expect(orderNewItems(typed).map((item) => item.text)).toEqual([
      'paste-1',
      'paste-2',
      'second',
      'first-a',
      'first-b',
    ]);
  });
});

describe('addedLines', () => {
  it('lists typed lines in typing order, once each, without the kept ones', () => {
    const typed = [
      { id: 0, batch: 0, text: 'new 1a' },
      { id: 9, batch: 0, text: 'new 1b' },
      { id: 1, batch: 1, text: 'a' },
      { id: 2, batch: 2, text: 'new 2' },
      { id: 3, batch: 2, text: 'new 3' },
    ];
    expect(addedLines(typed, ['new 4', 'new 1a'], ['a'])).toEqual([
      'new 1a',
      'new 1b',
      'new 2',
      'new 3',
      'new 4',
    ]);
  });
});

describe('newItemFlags', () => {
  it('marks kept lines and the later duplicate in typing order', () => {
    const typed = items('x', 'a', 'x');
    const flags = newItemFlags(typed, ['a']);
    expect(typed.map((item) => flags.get(item.id))).toEqual([
      { exists: false, repeat: false },
      { exists: true, repeat: false },
      { exists: false, repeat: true },
    ]);
  });
});

describe('countChanges', () => {
  it('counts each kind and the size once saved', () => {
    const [a, b, c] = toHeldItems(['a', 'b', 'c']);
    expect(countChanges([a, editHeldItem(b, 'b2'), removeHeldItem(c)], ['n'])).toEqual({
      adding: 1,
      editing: 1,
      removing: 1,
      total: 3,
    });
  });

  it('keeps stored duplicates in the total for pure appends and deduplicates on rewrite', () => {
    const [a1, a2] = toHeldItems(['a', 'a']);
    expect(countChanges([a1, a2], ['n']).total).toBe(3);
    expect(countChanges([a1, editHeldItem(a2, 'b')], ['n']).total).toBe(3);
    expect(countChanges([a1, editHeldItem(a2, 'b')], []).total).toBe(2);
    expect(countChanges([a1, a2], []).total).toBe(2);
  });
});

describe('hasLongHeldEdit', () => {
  it('is true only when an edited held item contains a non-grandfathered over-long line', () => {
    const long = 'x'.repeat(profileMaxItemChars + 1);
    const heldLong = heldLongLines([long]);
    const [storedLong, normal] = toHeldItems([long, 'a']);
    expect(hasLongHeldEdit([storedLong, normal], heldLong)).toBe(false);
    expect(hasLongHeldEdit([storedLong, editHeldItem(normal, long)], heldLong)).toBe(false);
    expect(hasLongHeldEdit([storedLong, editHeldItem(normal, `${long}z`)], heldLong)).toBe(true);
    expect(hasLongHeldEdit([removeHeldItem(editHeldItem(normal, `${long}z`))], heldLong)).toBe(
      false,
    );
  });
});

describe('getProfileDraftError', () => {
  const check = (held: string[], added: string[], canRemove = true) =>
    getProfileDraftError({
      held: toHeldItems(held),
      added,
      heldItems: held,
      typed: added.length,
      canRemove,
    });

  it('has nothing to save without a change, and says so when every typed line exists', () => {
    expect(check(['a'], [])?.key).toBe('com_ui_tars_memory_profile_error_none');
    const draft = { held: toHeldItems(['a']), added: [], heldItems: ['a'], canRemove: true };
    expect(getProfileDraftError({ ...draft, typed: 1 })?.key).toBe(
      'com_ui_tars_memory_profile_error_exists',
    );
  });

  it('accepts a profile at the limit and refuses one past it', () => {
    expect(check(fill(profileMaxItems - 1), ['new'])).toBeNull();
    expect(check(fill(profileMaxItems), ['new'])).toEqual({
      key: 'com_ui_tars_memory_profile_error_items',
      values: { max: profileMaxItems, total: profileMaxItems + 1, over: 1 },
    });
  });

  it('uses add-only limit errors when the user cannot remove held lines', () => {
    expect(check(fill(profileMaxItems - 1), ['n1', 'n2'], false)).toEqual({
      key: 'com_ui_tars_memory_error_profile_room',
      values: { held: profileMaxItems - 1, max: profileMaxItems, adding: 2, room: 1 },
    });
    expect(check(fill(profileMaxItems), ['new'], false)?.key).toBe(
      'com_ui_tars_memory_error_profile_full',
    );
    expect(check(fill(profileMaxItems + 3), ['new'], false)?.key).toBe(
      'com_ui_tars_memory_error_profile_full',
    );
  });

  it('accepts a removal that makes room for an addition', () => {
    const held = fill(profileMaxItems);
    const [first, ...rest] = toHeldItems(held);
    const draft = { added: ['new'], heldItems: held, typed: 1, canRemove: true };
    expect(getProfileDraftError({ ...draft, held: [removeHeldItem(first), ...rest] })).toBeNull();
  });

  it('lets a profile stored past the limit shrink but not grow', () => {
    const held = fill(profileMaxItems + 2);
    const [first, ...rest] = toHeldItems(held);
    const draft = { heldItems: held, typed: 0, canRemove: true };
    expect(
      getProfileDraftError({ ...draft, held: [removeHeldItem(first), ...rest], added: [] }),
    ).toBeNull();
    expect(getProfileDraftError({ ...draft, held: toHeldItems(held), added: ['new'] })?.key).toBe(
      'com_ui_tars_memory_error_profile_held',
    );
  });

  it('limits distinct new and edited lines while keeping a stored long line', () => {
    const long = 'x'.repeat(profileMaxItemChars + 1);
    expect(check([], [long, `${long}z`, 'ok'])).toEqual({
      key: 'com_ui_tars_memory_profile_error_length',
      values: { count: 2, max: profileMaxItemChars },
    });
    expect(check([long], ['short'])).toBeNull();
    const [first, second] = toHeldItems(['a', 'b']);
    expect(
      getProfileDraftError({
        held: [editHeldItem(first, `${long}y`), editHeldItem(second, `${long}y`)],
        added: [`${long}y`],
        heldItems: ['a', 'b'],
        typed: 1,
        canRemove: true,
      }),
    ).toEqual({
      key: 'com_ui_tars_memory_profile_error_length',
      values: { count: 1, max: profileMaxItemChars },
    });
  });

  it('blocks a pure append when stored duplicates already fill the profile', () => {
    const held = ['dup', ...fill(profileMaxItems - 1)];
    held[1] = 'dup';
    expect(check(held, ['new'])?.key).toBe('com_ui_tars_memory_profile_error_items');
  });
});

describe('planProfileSave', () => {
  it('appends when only adding, which also creates a missing profile', () => {
    expect(planProfileSave('p', toHeldItems(['a']), ['b', 'c'])).toEqual({
      kind: 'create',
      content: 'b\nc',
    });
    expect(planProfileSave(undefined, [], ['b'])).toEqual({ kind: 'create', content: 'b' });
  });

  it('rewrites the whole profile once anything held changes', () => {
    const [a, b, c] = toHeldItems(['a', 'b', 'c']);
    expect(planProfileSave('p', [a, editHeldItem(b, 'b2'), removeHeldItem(c)], ['n'])).toEqual({
      kind: 'update',
      id: 'p',
      content: 'a\nb2\nn',
    });
  });

  it('deletes the profile when nothing is left', () => {
    const [a] = toHeldItems(['a']);
    expect(planProfileSave('p', [removeHeldItem(a)], [])).toEqual({ kind: 'delete', id: 'p' });
  });

  it('sends nothing without a change', () => {
    expect(planProfileSave('p', toHeldItems(['a']), [])).toBeNull();
  });
});

describe('matchesQuery', () => {
  it('matches what a line was and what it becomes, ignoring case', () => {
    const [item] = toHeldItems(['Report in TWD']);
    expect(matchesQuery(item, ' twd ')).toBe(true);
    expect(matchesQuery(editHeldItem(item, '用新台幣'), '新台幣')).toBe(true);
    expect(matchesQuery(item, 'USD')).toBe(false);
    expect(matchesQuery(item, '')).toBe(true);
  });
});
