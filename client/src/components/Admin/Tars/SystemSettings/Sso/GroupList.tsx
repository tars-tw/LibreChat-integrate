import { useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Chip, Checkbox, InfoHoverCard } from '@librechat/client';
import type { GroupChange, GroupChoice } from './rows';
import SearchField from '../../SearchField';
import { nextGroupChange } from './rows';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export type GroupChanges = Record<string, GroupChange | undefined>;

/** Fewer groups than this are all in view, so a search box would only take up room. */
const SEARCH_FROM = 7;

const checkedState = (
  { count }: GroupChoice,
  total: number,
  change?: GroupChange,
): boolean | 'indeterminate' => {
  if (change) {
    return change === 'add';
  }
  if (count === 0) {
    return false;
  }
  return count >= total || 'indeterminate';
};

function GroupRow({
  choice,
  total,
  change,
  disabled,
  onChange,
}: {
  choice: GroupChoice;
  total: number;
  change?: GroupChange;
  disabled: boolean;
  onChange: (change?: GroupChange) => void;
}) {
  const localize = useLocalize();
  const next = nextGroupChange(choice, total, change);
  const locked = disabled || (!change && !next);

  return (
    <li>
      <label
        className={cn(
          'flex min-h-11 items-center gap-3 px-4 py-2 text-sm',
          locked ? 'cursor-not-allowed opacity-50' : 'hover:bg-surface-hover cursor-pointer',
        )}
      >
        <Checkbox
          aria-label={choice.name}
          checked={checkedState(choice, total, change)}
          onCheckedChange={() => onChange(next)}
          disabled={locked}
        />
        <span className="text-text-primary min-w-0 truncate" title={choice.name}>
          {choice.name}
        </span>
        {choice.admin && (
          <Chip
            size="xs"
            tone="error"
            className="shrink-0"
            leading={<ShieldAlert className="size-3 shrink-0" aria-hidden="true" />}
          >
            {localize('com_ui_tars_sso_group_admin')}
          </Chip>
        )}
        {!choice.enabled && (
          <Chip size="xs" tone="surface" className="shrink-0">
            {localize('com_ui_tars_users_disabled')}
          </Chip>
        )}
        <span className="ms-auto flex shrink-0 items-center gap-3">
          {total > 1 && choice.count > 0 && (
            <span className="text-text-secondary text-xs">
              {localize('com_ui_tars_sso_provision_member_count', { count: choice.count, total })}
            </span>
          )}
          {change && (
            <Chip size="xs" tone={change === 'add' ? 'info' : 'error'}>
              {localize(
                change === 'add'
                  ? 'com_ui_tars_sso_provision_will_add'
                  : 'com_ui_tars_sso_provision_will_remove',
              )}
            </Chip>
          )}
        </span>
      </label>
    </li>
  );
}

/**
 * The hand-made groups, laid out in the dialog rather than behind a menu. A tick means the
 * people are in the group, a dash that only some are; clicking changes that for all of them.
 */
export default function GroupList({
  title,
  hint,
  choices,
  total,
  changes,
  disabled,
  onChange,
}: {
  title: string;
  hint: string;
  choices: GroupChoice[];
  /** How many people the changes apply to. */
  total: number;
  changes: GroupChanges;
  disabled: boolean;
  onChange: (id: string, change?: GroupChange) => void;
}) {
  const localize = useLocalize();
  const [search, setSearch] = useState('');
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query ? choices.filter(({ name }) => name.toLowerCase().includes(query)) : choices;
  }, [choices, search]);
  const picked = Object.values(changes);
  const adding = picked.filter((change) => change === 'add').length;
  const removing = picked.filter((change) => change === 'remove').length;

  return (
    <section className="space-y-3" aria-label={title}>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-text-primary flex items-center gap-1 text-sm font-medium">
            {title}
            <InfoHoverCard
              label={localize('com_ui_tars_sso_provision_about')}
              content={
                <>
                  <p>{localize('com_ui_tars_sso_provision_add_hint')}</p>
                  <p>{localize('com_ui_tars_sso_provision_manual_note')}</p>
                </>
              }
            />
          </h3>
          <p className="text-text-secondary text-xs">{hint}</p>
        </div>
        <div className="flex shrink-0 gap-2" aria-live="polite">
          {adding > 0 && (
            <Chip tone="info">
              {localize('com_ui_tars_sso_provision_adding', { count: adding })}
            </Chip>
          )}
          {removing > 0 && (
            <Chip tone="error">
              {localize('com_ui_tars_sso_provision_removing', { count: removing })}
            </Chip>
          )}
        </div>
      </div>

      {choices.length === 0 && (
        <p className="text-text-secondary border-border-light rounded-xl border px-4 py-6 text-center text-sm">
          {localize('com_ui_tars_sso_provision_no_groups')}
        </p>
      )}
      {choices.length >= SEARCH_FROM && (
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder={localize('com_ui_tars_sso_group_search')}
        />
      )}
      {choices.length > 0 && (
        <ul className="border-border-light divide-border-light max-h-[min(20rem,38vh)] divide-y overflow-y-auto rounded-xl border">
          {visible.map((choice) => (
            <GroupRow
              key={choice.id}
              choice={choice}
              total={total}
              change={changes[choice.id]}
              disabled={disabled}
              onChange={(change) => onChange(choice.id, change)}
            />
          ))}
          {visible.length === 0 && (
            <li className="text-text-secondary px-4 py-6 text-center text-sm">
              {localize('com_ui_no_results_found')}
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
