import { RefreshCw } from 'lucide-react';
import { Radio, Button, Spinner, Dropdown, FilterInput } from '@librechat/client';
import type { ReactNode } from 'react';
import type { ChannelFilter, RecordFilters, RecordRange } from './helpers';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { useTarsNotificationChannelsQuery } from '~/data-provider';
import { RECORD_RANGES, teamsFilter } from './helpers';
import { useLocalize } from '~/hooks';

/** 通知方式: Email, Teams, and each Teams destination once there is more than one. */
function ChannelPicker({
  value,
  onChange,
}: {
  value: ChannelFilter;
  onChange: (value: ChannelFilter) => void;
}) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const channels = useTarsNotificationChannelsQuery();
  const teams = channels.data?.teams ?? [];
  const several = teams.length > 1;

  return (
    <Dropdown
      {...dropdownSearch}
      value={value}
      options={[
        { value: 'all', label: localize('com_ui_tars_notif_log_any_channel') },
        { value: 'email', label: localize('com_ui_tars_notif_channel_email') },
        {
          value: 'teams',
          label: localize(
            several
              ? 'com_ui_tars_notif_record_channel_teams_all'
              : 'com_ui_tars_notif_channel_teams',
          ),
        },
        ...(several
          ? teams.map((channel) => ({
              value: teamsFilter(channel.id),
              label: localize('com_ui_tars_notif_record_channel_teams_named', { 0: channel.name }),
            }))
          : []),
      ]}
      onChange={(next) => onChange(next as ChannelFilter)}
      ariaLabel={localize('com_ui_tars_notif_log_channel')}
      variant="compact"
      sizeClasses="min-w-[9rem]"
    />
  );
}

/**
 * The filters over either record list: search, 通知方式, the list's own filters, the period
 * and a refresh. 通知方式 and the period are the tab's, so they carry over between lists.
 */
export default function Toolbar({
  idPrefix,
  searchLabel,
  keyword,
  onKeyword,
  filters,
  onFilters,
  refreshing,
  onRefresh,
  children,
}: {
  idPrefix: string;
  searchLabel: string;
  keyword: string;
  onKeyword: (value: string) => void;
  filters: RecordFilters;
  onFilters: (patch: Partial<RecordFilters>) => void;
  refreshing: boolean;
  onRefresh: () => void;
  children?: ReactNode;
}) {
  const localize = useLocalize();

  return (
    <div className="flex flex-wrap items-center gap-3">
      <FilterInput
        inputId={`${idPrefix}-search`}
        label={searchLabel}
        value={keyword}
        onChange={(event) => onKeyword(event.target.value)}
        onClear={() => onKeyword('')}
        containerClassName="min-w-[14rem] flex-1 md:max-w-xs"
      />
      <ChannelPicker value={filters.channel} onChange={(channel) => onFilters({ channel })} />
      {children}
      <Radio
        aria-label={localize('com_ui_tars_notif_range')}
        size="sm"
        options={RECORD_RANGES.map((option) => ({
          value: option.value,
          label: localize(option.labelKey),
        }))}
        value={filters.range}
        onChange={(value) => onFilters({ range: value as RecordRange })}
      />
      <Button
        variant="outline"
        size="icon"
        className="ml-auto"
        aria-label={localize('com_ui_tars_notif_refresh')}
        title={localize('com_ui_tars_notif_refresh')}
        disabled={refreshing}
        onClick={onRefresh}
      >
        {refreshing ? (
          <Spinner className="icon-sm" />
        ) : (
          <RefreshCw className="icon-sm" aria-hidden />
        )}
      </Button>
    </div>
  );
}
