import { useId, useMemo, useState } from 'react';
import { Button, Checkbox, FilterInput, IconButton } from '@librechat/client';
import { Eye, ChevronRight, ListChecks, RotateCcw, Table2, TriangleAlert, X } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export interface TableEntry {
  name: string;
  isView: boolean;
}

/** How a row differs from what the knowledge base binds today; only shown once something is bound. */
type TableChange = 'kept' | 'added' | 'removed';

/** Lists this long or shorter are read at a glance, so they get no search box. */
const SEARCH_THRESHOLD = 6;

const NO_SECTIONS: ReadonlySet<'tables' | 'views'> = new Set();

const CHANGE_BADGES: Record<TableChange, readonly [TranslationKeys, string]> = {
  kept: ['com_ui_tars_kb_ds_table_bound', 'bg-status-info-subtle text-status-info'],
  added: ['com_ui_tars_kb_ds_table_added', 'bg-status-success-subtle text-status-success'],
  removed: ['com_ui_tars_kb_ds_table_removed', 'bg-status-error-subtle text-status-error'],
};

const badgeClasses = 'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap';

const checkState = (picked: number, total: number): boolean | 'indeterminate' => {
  if (picked === 0) {
    return false;
  }
  return picked === total ? true : 'indeterminate';
};

const changeOf = (
  name: string,
  isSelected: boolean,
  bound: ReadonlySet<string>,
): TableChange | null => {
  if (bound.size === 0) {
    return null;
  }
  if (bound.has(name)) {
    return isSelected ? 'kept' : 'removed';
  }
  return isSelected ? 'added' : null;
};

function ChangeBadge({ change }: { change: TableChange | null }) {
  const localize = useLocalize();
  if (change == null) {
    return null;
  }
  const [key, tone] = CHANGE_BADGES[change];
  return <span className={cn(badgeClasses, tone)}>{localize(key)}</span>;
}

function EntryIcon({ isView, className }: { isView: boolean; className?: string }) {
  const Icon = isView ? Eye : Table2;
  return <Icon className={cn('size-4 shrink-0', className)} aria-hidden />;
}

/**
 * One group of the available list, under a sticky header that folds it — so the views are a
 * click away past a long list of tables — and whose checkbox picks the group as filtered.
 */
function EntrySection({
  title,
  entries,
  open,
  onToggleOpen,
  selectedSet,
  boundSet,
  onToggle,
  onToggleAll,
}: {
  title: string;
  entries: TableEntry[];
  open: boolean;
  onToggleOpen: () => void;
  selectedSet: ReadonlySet<string>;
  boundSet: ReadonlySet<string>;
  onToggle: (name: string) => void;
  onToggleAll: (names: string[], select: boolean) => void;
}) {
  const localize = useLocalize();
  const listId = useId();
  const picked = entries.reduce((count, entry) => count + (selectedSet.has(entry.name) ? 1 : 0), 0);
  const state = checkState(picked, entries.length);

  return (
    <section>
      {/* The fold button covers the whole header; the checkbox sits above it and keeps its clicks. */}
      <div className="bg-surface-secondary border-border-light sticky top-0 z-10 flex items-center gap-2 border-b px-3 py-2 text-sm">
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={open}
          aria-controls={listId}
          aria-label={title}
          className="hover:bg-surface-hover focus-visible:ring-focus-control absolute inset-0 outline-hidden focus-visible:ring-2 focus-visible:ring-inset"
        />
        <ChevronRight
          className={cn(
            'text-text-secondary pointer-events-none relative size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none',
            open && 'rotate-90',
          )}
          aria-hidden
        />
        <span className="relative flex">
          <Checkbox
            checked={state}
            onCheckedChange={() =>
              onToggleAll(
                entries.map((entry) => entry.name),
                state !== true,
              )
            }
            aria-label={localize('com_ui_tars_kb_ds_select_section', { 0: title })}
          />
        </span>
        <span className="text-text-primary pointer-events-none relative font-medium">{title}</span>
        <span className="text-text-secondary pointer-events-none relative ms-auto text-xs tabular-nums">
          {picked} / {entries.length}
        </span>
      </div>
      {open && (
        <ul id={listId} className="divide-border-light divide-y">
          {entries.map((entry) => {
            const isSelected = selectedSet.has(entry.name);
            return (
              <li key={entry.name}>
                <label
                  className={cn(
                    'flex cursor-pointer items-center gap-2 border-s-2 py-2 ps-2.5 pe-3 text-sm transition-colors duration-150 motion-reduce:transition-none',
                    isSelected
                      ? 'border-accent-primary bg-accent-primary/10 hover:bg-accent-primary/15'
                      : 'hover:bg-surface-hover border-transparent',
                  )}
                >
                  <Checkbox
                    checked={isSelected}
                    onCheckedChange={() => onToggle(entry.name)}
                    aria-label={entry.name}
                  />
                  <EntryIcon
                    isView={entry.isView}
                    className={isSelected ? 'text-accent-primary' : 'text-text-secondary'}
                  />
                  <span
                    className={cn(
                      'text-text-primary min-w-0 flex-1 truncate',
                      isSelected && 'font-medium',
                    )}
                    title={entry.name}
                  >
                    {entry.name}
                  </span>
                  <ChangeBadge change={changeOf(entry.name, isSelected, boundSet)} />
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Every table and view the connection lists, tables first, each group with its own select-all. */
function AvailablePanel({
  entries,
  selectedSet,
  boundSet,
  onToggle,
  onToggleAll,
}: {
  entries: TableEntry[];
  selectedSet: ReadonlySet<string>;
  boundSet: ReadonlySet<string>;
  onToggle: (name: string) => void;
  onToggleAll: (names: string[], select: boolean) => void;
}) {
  const localize = useLocalize();
  const id = useId();
  const [search, setSearch] = useState('');
  const [folded, setFolded] = useState<ReadonlySet<'tables' | 'views'>>(NO_SECTIONS);

  const [tables, views] = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const groups: [TableEntry[], TableEntry[]] = [[], []];
    for (const entry of entries) {
      if (needle === '' || entry.name.toLowerCase().includes(needle)) {
        groups[entry.isView ? 1 : 0].push(entry);
      }
    }
    return groups;
  }, [entries, search]);

  const sectionProps = { selectedSet, boundSet, onToggle, onToggleAll };
  const toggleFold = (section: 'tables' | 'views') =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (!next.delete(section)) {
        next.add(section);
      }
      return next;
    });

  return (
    <section
      aria-label={localize('com_ui_tars_kb_ds_available_tables')}
      className="border-border-light flex min-h-0 flex-col overflow-hidden rounded-lg border"
    >
      {entries.length > SEARCH_THRESHOLD && (
        <div className="border-border-light shrink-0 border-b p-2">
          <FilterInput
            inputId={`${id}-search`}
            label={localize('com_ui_tars_kb_ds_filter_tables')}
            value={search}
            onChange={(event) => {
              /** A search looks through both groups, so it opens whatever was folded away. */
              setSearch(event.target.value);
              setFolded(NO_SECTIONS);
            }}
            surface="dialog"
          />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tables.length === 0 && views.length === 0 && (
          <p className="text-text-secondary px-3 py-6 text-center text-sm">
            {localize(
              entries.length === 0 ? 'com_ui_tars_kb_ds_no_tables' : 'com_ui_tars_kb_ds_no_match',
            )}
          </p>
        )}
        {tables.length > 0 && (
          <EntrySection
            title={localize('com_ui_tars_kb_ds_section_tables')}
            entries={tables}
            open={!folded.has('tables')}
            onToggleOpen={() => toggleFold('tables')}
            {...sectionProps}
          />
        )}
        {views.length > 0 && (
          <EntrySection
            title={localize('com_ui_tars_kb_ds_section_views')}
            entries={views}
            open={!folded.has('views')}
            onToggleOpen={() => toggleFold('views')}
            {...sectionProps}
          />
        )}
      </div>
    </section>
  );
}

/**
 * What saving will bind, in the order it was picked (already bound first), and below it what
 * adjusting will drop, each restorable. A picked name the connection no longer lists is flagged,
 * since saving would ask pwc_tars to read a table that is gone.
 */
function SelectedPanel({
  selected,
  removed,
  kinds,
  boundSet,
  addedCount,
  onChange,
}: {
  selected: string[];
  removed: string[];
  kinds: ReadonlyMap<string, boolean>;
  boundSet: ReadonlySet<string>;
  addedCount: number;
  onChange: (next: string[]) => void;
}) {
  const localize = useLocalize();
  const headingId = useId();
  const hasBinding = boundSet.size > 0;

  return (
    <section
      aria-labelledby={headingId}
      className="border-border-light flex min-h-0 flex-col overflow-hidden rounded-lg border"
    >
      <div className="bg-surface-secondary border-border-light flex min-h-11 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-1.5">
        <h3 id={headingId} className="text-text-primary text-sm font-medium">
          {localize('com_ui_tars_kb_ds_selected_tables')}
        </h3>
        <span className="bg-accent-primary/10 text-accent-primary rounded-full px-2 text-xs font-medium tabular-nums">
          {selected.length}
        </span>
        {hasBinding && (addedCount > 0 || removed.length > 0) && (
          <span className="text-text-secondary text-xs" aria-live="polite">
            {localize('com_ui_tars_kb_ds_table_changes', {
              0: String(addedCount),
              1: String(removed.length),
            })}
          </span>
        )}
        {selected.length > 0 && (
          <Button variant="ghost" size="xs" className="ms-auto" onClick={() => onChange([])}>
            {localize('com_ui_tars_kb_ds_clear_selection')}
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {selected.length === 0 && removed.length === 0 && (
          <div className="text-text-secondary flex h-full flex-col items-center justify-center gap-2 px-6 py-8 text-center text-sm">
            <ListChecks className="text-text-tertiary size-6" aria-hidden />
            {localize('com_ui_tars_kb_ds_no_selected_tables')}
          </div>
        )}

        {selected.length > 0 && (
          <ul className="divide-border-light divide-y">
            {selected.map((name) => {
              const isView = kinds.get(name);
              const missing = isView == null;
              return (
                <li
                  key={name}
                  className="flex items-center gap-2 py-1.5 ps-3 pe-1.5 text-sm"
                  title={missing ? localize('com_ui_tars_kb_ds_table_missing') : undefined}
                >
                  {missing ? (
                    <TriangleAlert className="text-status-warning size-4 shrink-0" aria-hidden />
                  ) : (
                    <EntryIcon isView={isView} className="text-text-secondary" />
                  )}
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate',
                      missing ? 'text-status-warning' : 'text-text-primary',
                    )}
                    title={name}
                  >
                    {name}
                  </span>
                  {missing ? (
                    <span
                      className={cn(badgeClasses, 'bg-status-warning-subtle text-status-warning')}
                    >
                      {localize('com_ui_tars_kb_ds_table_not_found')}
                    </span>
                  ) : (
                    <ChangeBadge change={changeOf(name, true, boundSet)} />
                  )}
                  <IconButton
                    label={localize('com_ui_tars_kb_ds_unselect_table', { 0: name })}
                    size="xs"
                    className="shrink-0"
                    onClick={() => onChange(selected.filter((value) => value !== name))}
                  >
                    <X className="size-3.5" aria-hidden />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        )}

        {removed.length > 0 && (
          <section>
            <div className="bg-surface-secondary border-border-light text-status-error sticky top-0 border-y px-3 py-1.5 text-xs font-medium">
              {localize('com_ui_tars_kb_ds_table_removed')} {removed.length}
            </div>
            <ul className="divide-border-light divide-y">
              {removed.map((name) => (
                <li key={name} className="flex items-center gap-2 py-1.5 ps-3 pe-1.5 text-sm">
                  <EntryIcon isView={kinds.get(name) === true} className="text-text-tertiary" />
                  <span
                    className="text-text-secondary min-w-0 flex-1 truncate line-through"
                    title={name}
                  >
                    {name}
                  </span>
                  <IconButton
                    label={localize('com_ui_tars_kb_ds_restore_table', { 0: name })}
                    size="xs"
                    className="shrink-0"
                    onClick={() => onChange([...selected, name])}
                  >
                    <RotateCcw className="size-3.5" aria-hidden />
                  </IconButton>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </section>
  );
}

/**
 * Chooses which of a connection's tables and views the knowledge base may query: everything the
 * connection lists on the left, what saving will bind on the right, each scrolling on its own.
 *
 * `bound` is what the knowledge base binds today. With it, rows say whether saving keeps, adds or
 * drops them, and already bound tables lead the list.
 */
export default function DatabaseTablePicker({
  entries,
  bound,
  selected,
  onChange,
}: {
  entries: TableEntry[];
  bound: string[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const localize = useLocalize();

  const boundSet = useMemo(() => new Set(bound), [bound]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const kinds = useMemo(
    () => new Map(entries.map((entry) => [entry.name, entry.isView])),
    [entries],
  );
  const removed = useMemo(
    () => bound.filter((name) => !selectedSet.has(name)),
    [bound, selectedSet],
  );
  const addedCount = bound.length === 0 ? 0 : selected.filter((name) => !boundSet.has(name)).length;

  const toggle = (name: string) =>
    onChange(selectedSet.has(name) ? selected.filter((v) => v !== name) : [...selected, name]);

  const toggleAll = (names: string[], select: boolean) => {
    if (select) {
      onChange([...selected, ...names.filter((name) => !selectedSet.has(name))]);
      return;
    }
    const dropped = new Set(names);
    onChange(selected.filter((name) => !dropped.has(name)));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,3fr)_minmax(0,2fr)] gap-3 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:grid-rows-1">
        <AvailablePanel
          entries={entries}
          selectedSet={selectedSet}
          boundSet={boundSet}
          onToggle={toggle}
          onToggleAll={toggleAll}
        />
        <SelectedPanel
          selected={selected}
          removed={removed}
          kinds={kinds}
          boundSet={boundSet}
          addedCount={addedCount}
          onChange={onChange}
        />
      </div>
      <p className="text-text-secondary shrink-0 text-xs">
        {localize('com_ui_tars_kb_ds_bind_tables_note')}
      </p>
    </div>
  );
}
