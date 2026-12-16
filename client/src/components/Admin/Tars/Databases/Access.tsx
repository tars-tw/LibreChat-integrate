import { useId, useMemo, useState } from 'react';
import { BookOpen, TriangleAlert } from 'lucide-react';
import { Button, Checkbox, FilterInput } from '@librechat/client';
import HiddenGrantsNote from '../Sources/HiddenGrants';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Lists this long or shorter are read at a glance, so they get no search box. */
const SEARCH_THRESHOLD = 6;

interface AccessRow {
  id: string;
  name: string;
  /** A grant whose knowledge base is not in the list (deleted since), kept so it can be removed. */
  missing: boolean;
}

const checkState = (picked: number, total: number): boolean | 'indeterminate' => {
  if (picked === 0) {
    return false;
  }
  return picked === total ? true : 'indeterminate';
};

/**
 * Which knowledge bases may use the connection, as a list that is always open: every base the
 * viewer manages is on screen with its checkbox, so the grant is part of the form rather than a
 * field that is easy to scroll past. Bases granted when the dialog opened come first.
 */
export default function KnowledgeBaseAccess({
  knowledgeBases,
  selected,
  onChange,
  hiddenCount,
}: {
  knowledgeBases: { id: string; name: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
  /** Grants to bases the viewer does not manage; saving keeps them. */
  hiddenCount: number;
}) {
  const localize = useLocalize();
  const id = useId();
  const [search, setSearch] = useState('');
  const [grantedAtOpen] = useState(() => new Set(selected));
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const rows = useMemo<AccessRow[]>(() => {
    const known = new Set(knowledgeBases.map((kb) => kb.id));
    const missing = selected
      .filter((value) => !known.has(value))
      .map((value) => ({ id: value, name: value, missing: true }));
    const listed = knowledgeBases
      .map((kb) => ({ id: kb.id, name: kb.name, missing: false }))
      .sort(
        (a, b) =>
          Number(grantedAtOpen.has(b.id)) - Number(grantedAtOpen.has(a.id)) ||
          a.name.localeCompare(b.name, 'zh-Hant'),
      );
    return [...missing, ...listed];
  }, [knowledgeBases, selected, grantedAtOpen]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return needle === '' ? rows : rows.filter((row) => row.name.toLowerCase().includes(needle));
  }, [rows, search]);

  const pickedVisible = visible.reduce(
    (count, row) => count + (selectedSet.has(row.id) ? 1 : 0),
    0,
  );
  const allState = checkState(pickedVisible, visible.length);

  const toggle = (value: string) =>
    onChange(
      selectedSet.has(value) ? selected.filter((item) => item !== value) : [...selected, value],
    );

  /** The header checkbox acts on what the search shows, leaving hidden rows as they are. */
  const toggleVisible = () => {
    const ids = new Set(visible.map((row) => row.id));
    if (allState === true) {
      onChange(selected.filter((value) => !ids.has(value)));
      return;
    }
    onChange([...selected, ...visible.map((row) => row.id).filter((v) => !selectedSet.has(v))]);
  };

  const listBody = () => {
    if (rows.length === 0) {
      return (
        <p className="text-text-secondary px-3 py-6 text-center text-sm">
          {localize('com_ui_tars_db_kbs_empty')}
        </p>
      );
    }
    if (visible.length === 0) {
      return (
        <p className="text-text-secondary px-3 py-6 text-center text-sm">
          {localize('com_ui_tars_db_kbs_no_match')}
        </p>
      );
    }
    return (
      <>
        <div className="bg-surface-secondary border-border-light sticky top-0 z-10 flex items-center gap-2 border-b px-3 py-2 text-sm">
          <Checkbox
            id={`${id}-all`}
            checked={allState}
            onCheckedChange={toggleVisible}
            aria-label={localize('com_ui_select_all')}
          />
          <label htmlFor={`${id}-all`} className="text-text-primary cursor-pointer font-medium">
            {localize('com_ui_select_all')}
          </label>
          <span className="text-text-secondary ms-auto text-xs tabular-nums">
            {pickedVisible} / {visible.length}
          </span>
        </div>
        <ul className="divide-border-light divide-y">
          {visible.map((row) => {
            const isSelected = selectedSet.has(row.id);
            return (
              <li key={row.id}>
                <label
                  title={row.missing ? localize('com_ui_tars_db_allowed_kbs_unknown') : undefined}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 border-s-2 py-2 ps-2.5 pe-3 text-sm transition-colors duration-150 motion-reduce:transition-none',
                    isSelected
                      ? 'border-accent-primary bg-accent-primary/10 hover:bg-accent-primary/15'
                      : 'hover:bg-surface-hover border-transparent',
                  )}
                >
                  <Checkbox
                    checked={isSelected}
                    onCheckedChange={() => toggle(row.id)}
                    aria-label={row.name}
                  />
                  <BookOpen
                    className={cn(
                      'size-4 shrink-0',
                      isSelected ? 'text-accent-primary' : 'text-text-secondary',
                    )}
                    aria-hidden
                  />
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate',
                      row.missing ? 'text-text-tertiary' : 'text-text-primary',
                      isSelected && 'font-medium',
                    )}
                    title={row.name}
                  >
                    {row.name}
                  </span>
                  {row.missing && (
                    <span className="bg-status-warning-subtle text-status-warning shrink-0 rounded-full px-2 py-0.5 text-xs font-medium">
                      {localize('com_ui_tars_kb_ds_table_not_found')}
                    </span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
      </>
    );
  };

  const nothingGranted = selected.length === 0 && hiddenCount === 0;

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="border-border-light flex min-h-0 flex-col gap-3 rounded-lg border p-3"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <h3 id={`${id}-title`} className="text-text-primary text-sm font-medium">
            {localize('com_ui_tars_db_allowed_kbs')}
            <span className="bg-accent-primary/10 text-accent-primary ms-2 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums">
              {selected.length}
            </span>
          </h3>
          <p className="text-text-secondary text-xs">
            {localize('com_ui_tars_db_kbs_description')}
          </p>
        </div>
        {selected.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => onChange([])}>
            {localize('com_ui_clear_all')}
          </Button>
        )}
      </div>

      {rows.length > SEARCH_THRESHOLD && (
        <FilterInput
          inputId={`${id}-search`}
          label={localize('com_ui_tars_db_kbs_search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          surface="dialog"
        />
      )}

      <div
        role="group"
        aria-labelledby={`${id}-title`}
        className="border-border-light min-h-0 flex-1 overflow-y-auto rounded-md border max-md:max-h-72"
      >
        {listBody()}
      </div>

      {nothingGranted && (
        <p className="bg-status-warning-subtle text-status-warning flex items-start gap-2 rounded-lg px-3 py-2 text-xs">
          <TriangleAlert className="mt-px size-4 shrink-0" aria-hidden />
          {localize('com_ui_tars_db_allowed_kbs_hint')}
        </p>
      )}
      <HiddenGrantsNote count={hiddenCount} />
    </section>
  );
}
