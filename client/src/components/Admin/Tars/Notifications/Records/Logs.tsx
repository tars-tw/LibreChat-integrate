import { useMemo, useState, useEffect } from 'react';
import { Spinner, Dropdown, EmptyState } from '@librechat/client';
import { Send, Clock, Inbox, XCircle, BellOff, CheckCircle2 } from 'lucide-react';
import type {
  TTarsNotificationLogFilter,
  TTarsNotificationLogStatus,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { LogKindFilter, LogStatusFilter, RecordListProps } from './helpers';
import { TONE_TINTS, rangeStart, channelQuery, LOG_STATUSES } from './helpers';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { useTarsNotificationLogsQuery } from '~/data-provider';
import { CountCard } from '../../Operations/Summary';
import { useLocalize, useDebounce } from '~/hooks';
import LoadFailed from '../LoadFailed';
import Pager from '../../Audit/Pager';
import Delivery from './Delivery';
import Toolbar from './Toolbar';
import usePage from './usePage';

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
export default function Logs({
  filters,
  onFilters,
  onCounts,
  onOpen,
  initial,
}: RecordListProps & {
  /** Where a summary card opened the list: one status, live or test sends. */
  initial?: { status: LogStatusFilter; kind: LogKindFilter };
}) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const [status, setStatus] = useState<LogStatusFilter>(initial?.status ?? 'all');
  const [kind, setKind] = useState<LogKindFilter>(initial?.kind ?? 'all');
  const [keyword, setKeyword] = useState('');
  const [pageSize, setPageSize] = useState(20);
  const search = useDebounce(keyword.trim(), 400);

  const [page, setPage] = usePage(JSON.stringify([filters, status, kind, search, pageSize]));
  const filter = useMemo<TTarsNotificationLogFilter>(
    () => ({
      page,
      page_size: pageSize,
      event_code: filters.event === '' ? undefined : filters.event,
      status: status === 'all' ? undefined : status,
      is_test: kind === 'all' ? undefined : kind === 'test',
      start: rangeStart(filters.range),
      keyword: search === '' ? undefined : search,
      ...channelQuery(filters.channel),
    }),
    [page, pageSize, filters, status, kind, search],
  );
  const list = useTarsNotificationLogsQuery(filter);
  const byEvent = list.data?.by_event;
  useEffect(() => onCounts(byEvent), [byEvent, onCounts]);

  if (list.isError && list.data == null) {
    return <LoadFailed onRetry={() => void list.refetch()} />;
  }

  const data = list.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const count = (key: TTarsNotificationLogStatus) => data?.summary?.[key] ?? 0;
  const filtered =
    filters.event !== '' ||
    filters.channel !== 'all' ||
    status !== 'all' ||
    kind !== 'all' ||
    search !== '';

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
          onClick={() => setStatus('all')}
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
              onClick={() => setStatus(status === key ? 'all' : key)}
            />
          );
        })}
      </div>

      <Toolbar
        idPrefix="tars-notif-log"
        searchLabel={localize('com_ui_tars_notif_log_search')}
        keyword={keyword}
        onKeyword={setKeyword}
        filters={filters}
        onFilters={onFilters}
        refreshing={list.isFetching}
        onRefresh={() => void list.refetch()}
      >
        <Dropdown
          {...dropdownSearch}
          value={kind}
          options={[
            { value: 'all', label: localize('com_ui_tars_notif_log_any_kind') },
            { value: 'live', label: localize('com_ui_tars_notif_log_kind_live') },
            { value: 'test', label: localize('com_ui_tars_notif_log_kind_test') },
          ]}
          onChange={(value) => setKind(value as LogKindFilter)}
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
        <ul className="divide-border-light border-border-light bg-surface-primary divide-y overflow-hidden rounded-xl border">
          {items.map((log) => {
            const dispatchId = log.dispatch_id;
            return (
              <Delivery
                key={log.id}
                log={log}
                showSubject
                framed={false}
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
          onPageSizeChange={setPageSize}
        />
      )}
    </div>
  );
}
