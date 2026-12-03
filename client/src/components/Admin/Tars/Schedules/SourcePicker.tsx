import { useId, useMemo, useState } from 'react';
import { FilterInput } from '@librechat/client';
import type { ScheduleSource } from './sources';
import { datasetTypeIcon, datasetTypeKey, isStopped } from './helpers';
import { matchesName } from '../Knowledge/Detail/helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** Past this many a long list is quicker to search than to scroll. */
const SEARCH_THRESHOLD = 6;

/**
 * The knowledge base's websites and document-group imports as one list to pick
 * from, each with its kind, its address or folder, and whether a schedule
 * already covers it.
 *
 * Native radios underneath, so arrow keys and the single tab stop come from the
 * browser; a source that already has a schedule stays listed but cannot be
 * picked, so the reason it is missing is on screen rather than guessed at.
 */
export default function SourcePicker({
  sources,
  value,
  onChange,
  'aria-labelledby': ariaLabelledBy,
}: {
  sources: ScheduleSource[];
  value: string;
  onChange: (key: string) => void;
  'aria-labelledby'?: string;
}) {
  const localize = useLocalize();
  const name = useId();
  const [search, setSearch] = useState('');

  const visible = useMemo(
    () => sources.filter((source) => matchesName(`${source.name} ${source.detail ?? ''}`, search)),
    [sources, search],
  );

  return (
    <div className="space-y-2">
      {sources.length > SEARCH_THRESHOLD && (
        <FilterInput
          inputId={`${name}-search`}
          label={localize('com_ui_tars_sched_source_search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          surface="dialog"
        />
      )}

      <div
        role="radiogroup"
        aria-labelledby={ariaLabelledBy}
        className="border-border-light divide-border-light max-h-64 divide-y overflow-y-auto rounded-lg border"
      >
        {visible.length === 0 && (
          <p className="text-text-secondary px-3 py-6 text-center text-sm">
            {localize('com_ui_tars_kb_ds_no_match')}
          </p>
        )}
        {visible.map((source) => {
          const Icon = datasetTypeIcon(source.type);
          const typeKey = datasetTypeKey(source.type);
          const taken = source.schedule != null;
          const checked = !taken && source.key === value;
          return (
            <label
              key={source.key}
              className={cn(
                'flex items-center gap-3 px-3 py-2.5 transition-colors duration-150 motion-reduce:transition-none',
                'has-[:focus-visible]:ring-focus-control has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset',
                taken ? 'cursor-not-allowed' : 'hover:bg-surface-hover cursor-pointer',
                checked && 'bg-surface-secondary',
              )}
            >
              <input
                type="radio"
                name={name}
                value={source.key}
                checked={checked}
                disabled={taken}
                onChange={() => onChange(source.key)}
                className="sr-only"
              />
              <span
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-md',
                  checked
                    ? 'bg-surface-tertiary text-text-primary'
                    : 'bg-surface-secondary text-text-secondary',
                )}
                aria-hidden
              >
                <Icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    'block truncate text-sm',
                    taken ? 'text-text-secondary' : 'text-text-primary',
                  )}
                  title={source.name}
                >
                  {source.name}
                </span>
                <span
                  className="text-text-secondary block truncate text-xs"
                  title={source.detail ?? undefined}
                >
                  {typeKey != null ? localize(typeKey) : source.type}
                  {source.detail != null && source.detail !== '' && ` · ${source.detail}`}
                </span>
              </span>
              {taken ? (
                <span className="bg-surface-tertiary text-text-secondary shrink-0 rounded-full px-2 py-0.5 text-xs whitespace-nowrap">
                  {localize(
                    source.schedule != null && isStopped(source.schedule)
                      ? 'com_ui_tars_sched_source_scheduled_stopped'
                      : 'com_ui_tars_sched_source_scheduled',
                  )}
                </span>
              ) : (
                <span
                  className={cn(
                    'flex size-4 shrink-0 items-center justify-center rounded-full border',
                    checked ? 'border-text-primary' : 'border-border-heavy',
                  )}
                  aria-hidden
                >
                  {checked && <span className="bg-text-primary size-2 rounded-full" />}
                </span>
              )}
            </label>
          );
        })}
      </div>
    </div>
  );
}
