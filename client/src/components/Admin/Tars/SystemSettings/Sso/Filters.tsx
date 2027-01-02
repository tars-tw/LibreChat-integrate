import { useMemo } from 'react';
import { Dropdown } from '@librechat/client';
import type { WhitelistRow, WhitelistStatus } from './rows';
import {
  ANY_GROUP,
  NO_MANUAL_GROUP,
  WHITELIST_STATUSES,
  whitelistGroupOptions,
  matchesWhitelistGroup,
  matchesWhitelistStatus,
} from './rows';
import { STATUS_STYLE } from './Account';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** The icon colour of each status; the button itself stays neutral until pressed. */
const ICON_CLASS: Record<WhitelistStatus, string> = {
  none: 'text-status-warning',
  active: 'text-status-success',
  inactive: 'text-status-neutral',
  conflict: 'text-accent-primary',
  missing: 'text-status-warning',
};

function FilterButton({
  label,
  count,
  pressed,
  onClick,
  children,
}: {
  label: string;
  count: number;
  pressed: boolean;
  onClick: () => void;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'focus-visible:ring-ring-primary inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
        pressed
          ? 'border-accent-primary bg-accent-primary/10 text-text-primary'
          : 'border-border-light text-text-secondary hover:bg-surface-hover hover:text-text-primary',
      )}
    >
      {children}
      {label}
      <span className="tabular-nums">{count.toLocaleString()}</span>
    </button>
  );
}

/** Status buttons with their counts; a status no row has is left out rather than shown as 0. */
export function StatusFilter({
  rows,
  value,
  onChange,
}: {
  rows: WhitelistRow[];
  value: WhitelistStatus | null;
  onChange: (status: WhitelistStatus | null) => void;
}) {
  const localize = useLocalize();
  const counts = useMemo(
    () =>
      WHITELIST_STATUSES.map((status) => ({
        status,
        count: rows.filter((row) => matchesWhitelistStatus(row, status)).length,
      })).filter(({ count }) => count > 0),
    [rows],
  );

  return (
    <div
      role="group"
      aria-label={localize('com_ui_tars_sso_account_filter')}
      className="flex flex-wrap items-center gap-2"
    >
      <FilterButton
        label={localize('com_ui_all_proper')}
        count={rows.length}
        pressed={value === null}
        onClick={() => onChange(null)}
      />
      {counts.map(({ status, count }) => {
        const { icon: Icon, labelKey } = STATUS_STYLE[status];
        return (
          <FilterButton
            key={status}
            label={localize(labelKey)}
            count={count}
            pressed={value === status}
            onClick={() => onChange(value === status ? null : status)}
          >
            <Icon className={cn('size-3.5', ICON_CLASS[status])} aria-hidden="true" />
          </FilterButton>
        );
      })}
    </div>
  );
}

export function GroupFilter({
  rows,
  value,
  onChange,
}: {
  rows: WhitelistRow[];
  value: string;
  onChange: (group: string) => void;
}) {
  const localize = useLocalize();
  const options = useMemo(() => {
    const ungrouped = rows.filter((row) => matchesWhitelistGroup(row, NO_MANUAL_GROUP)).length;
    return [
      { value: ANY_GROUP, label: localize('com_ui_tars_sso_group_any') },
      {
        value: NO_MANUAL_GROUP,
        label: `${localize('com_ui_tars_sso_group_no_manual')} (${ungrouped})`,
      },
      ...whitelistGroupOptions(rows).map(({ id, name, synced, count }) => ({
        value: id,
        label: `${synced ? `[AD] ${name}` : name} (${count})`,
      })),
    ];
  }, [rows, localize]);

  return (
    <Dropdown
      value={value}
      onChange={onChange}
      options={options}
      ariaLabel={localize('com_ui_tars_sso_group_filter')}
      className="w-56"
      triggerClassName="w-full"
      sizeClasses="max-w-[min(24rem,90vw)]"
      minWidth="14rem"
      searchable
      searchPlaceholder={localize('com_ui_tars_sso_group_search')}
    />
  );
}
