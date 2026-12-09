import { useMemo, useState } from 'react';
import { Spinner, Dropdown, EmptyState } from '@librechat/client';
import { Send, Clock, Inbox, XCircle, BellOff, CheckCircle2 } from 'lucide-react';
import type {
  TTarsNotificationLogFilter,
  TTarsNotificationLogStatus,
  TTarsNotificationChannelType,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { RecordRange } from './helpers';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { TONE_TINTS, rangeStart, LOG_STATUSES } from './helpers';
import { useTarsNotificationLogsQuery } from '~/data-provider';
import { CountCard } from '../../Operations/Summary';
import { useLocalize, useDebounce } from '~/hooks';
import LoadFailed from '../LoadFailed';
import Pager from '../../Audit/Pager';
import Delivery from './Delivery';
import Toolbar from './Toolbar';

type StatusFilter = 'all' | TTarsNotificationLogStatus;
type ChannelFilter = 'all' | TTarsNotificationChannelType;
type KindFilter = 'all' | 'live' | 'test';

const STATUS_ORDER: readonly (readonly [TTarsNotificationLogStatus, LucideIcon])[] = [
  ['sent', CheckCircle2],
  ['failed', XCircle],
  ['skipped', BellOff],
  ['pending', Clock],
];

/**
 * 收件明細: every delivery to one recipient, test sends included, newest first. The cards
 * count the filtered set per status; a delivery that belongs to a notification opens it.
 */
export default function Logs({ onOpen }: { onOpen: (dispatchId: string) => void }) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const [status, setStatus] = useState<StatusFilter>('all');
  const [channel, setChannel] = useState<ChannelFilter>('all');
  const [kind, setKind] = useState<KindFilter>('all');
  const [keyword, setKeyword] = useState('');
  const [range, setRange] = useState<RecordRange>('30');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const search = useDebounce(keyword.trim(), 400);

  const filter = useMemo<TTarsNotificationLogFilter>(
    () => ({
      page,
      page_size: pageSize,
      status: status === 'all' ? undefined : status,
      channel_type: channel === 'all' ? undefined : channel,
      is_test: kind === 'all' ? undefined : kind === 'test',
      start: rangeStart(range),
      keyword: search === '' ? undefined : search,
    }),
    [page, pageSize, status, channel, kind, range, search],
  );
  const list = useTarsNotificationLogsQuery(filter);

  const narrow =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };

  if (list.isError && list.data == null) {
    return <LoadFailed onRetry={() => void list.refetch()} />;
  }

  const data = list.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const count = (key: TTarsNotificationLogStatus) => data?.summary?.[key] ?? 0;
  const filtered = status !== 'all' || channel !== 'all' || kind !== 'all' || search !== '';

  return (
    <div className="space-y-4">
      <div
        role="group"
        aria-label={localize('com_ui_tars_notif_record_summary')}
        className="grid auto-cols-[9rem] grid-flow-col gap-2 overflow-x-auto pb-1 sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-5 sm:gap-3 sm:overflow-visible sm:pb-0"
      >
        <CountCard
          label={localize('com_ui_tars_notif_filter_any')}
          value={STATUS_ORDER.reduce((sum, [key]) => sum + count(key), 0)}
          icon={Send}
          tint="bg-surface-tertiary"
          iconClassName="text-text-primary"
          pressed={status === 'all'}
          loading={list.isLoading}
          onClick={() => narrow(setStatus)('all')}
        />
        {STATUS_ORDER.map(([key, Icon]) => {
          const config = LOG_STATUSES[key];
          const [tint, iconClassName] = TONE_TINTS[config.tone];
          return (
            <CountCard
              key={key}
              label={localize(config.labelKey)}
              value={count(key)}
              icon={Icon}
              tint={tint}
              iconClassName={iconClassName}
              pressed={status === key}
              loading={list.isLoading}
              onClick={() => narrow(setStatus)(status === key ? 'all' : key)}
            />
          );
        })}
      </div>

      <Toolbar
        idPrefix="tars-notif-log"
        searchLabel={localize('com_ui_tars_notif_log_search')}
        keyword={keyword}
        onKeyword={narrow(setKeyword)}
        range={range}
        onRange={narrow(setRange)}
        refreshing={list.isFetching}
        onRefresh={() => void list.refetch()}
      >
        <Dropdown
          {...dropdownSearch}
          value={channel}
          options={[
            { value: 'all', label: localize('com_ui_tars_notif_log_any_channel') },
            { value: 'email', label: localize('com_ui_tars_notif_channel_email') },
            { value: 'teams', label: localize('com_ui_tars_notif_channel_teams') },
          ]}
          onChange={(value) => narrow(setChannel)(value as ChannelFilter)}
          ariaLabel={localize('com_ui_tars_notif_log_channel')}
          variant="compact"
          sizeClasses="min-w-[8rem]"
        />
        <Dropdown
          {...dropdownSearch}
          value={kind}
          options={[
            { value: 'all', label: localize('com_ui_tars_notif_log_any_kind') },
            { value: 'live', label: localize('com_ui_tars_notif_log_kind_live') },
            { value: 'test', label: localize('com_ui_tars_notif_log_kind_test') },
          ]}
          onChange={(value) => narrow(setKind)(value as KindFilter)}
          ariaLabel={localize('com_ui_tars_notif_log_kind')}
          variant="compact"
          sizeClasses="min-w-[8rem]"
        />
      </Toolbar>

      {list.isLoading && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}
      {!list.isLoading && items.length === 0 && !filtered && (
        <EmptyState
          icon={Inbox}
          title={localize('com_ui_tars_notif_log_empty_title')}
          description={localize('com_ui_tars_notif_log_empty')}
        />
      )}
      {!list.isLoading && items.length === 0 && filtered && (
        <p className="border-border-medium text-text-secondary rounded-xl border border-dashed px-4 py-6 text-center text-sm">
          {localize('com_ui_tars_notif_record_no_match')}
        </p>
      )}
      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((log) => {
            const dispatchId = log.dispatch_id;
            return (
              <Delivery
                key={log.id}
                log={log}
                showSubject
                onOpen={dispatchId != null ? () => onOpen(dispatchId) : undefined}
              />
            );
          })}
        </ul>
      )}
      {total > 0 && (
        <Pager
          page={page}
          totalPages={Math.max(1, Math.ceil(total / pageSize))}
          total={total}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={narrow(setPageSize)}
        />
      )}
    </div>
  );
}
