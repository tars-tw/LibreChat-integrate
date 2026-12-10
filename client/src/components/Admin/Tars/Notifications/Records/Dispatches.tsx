import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Chip, Spinner, Dropdown, EmptyState } from '@librechat/client';
import { Bell, Clock, Send, Inbox, BellOff, CheckCircle2 } from 'lucide-react';
import type {
  TTarsNotificationDispatch,
  TTarsNotificationDispatchFilter,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { DispatchGroup, RecordRange } from './helpers';
import {
  TONE_TINTS,
  groupCount,
  rangeStart,
  sourceText,
  groupStatus,
  dispatchState,
  DISPATCH_GROUPS,
} from './helpers';
import {
  useTarsNotificationEventsQuery,
  useTarsNotificationDispatchesQuery,
} from '~/data-provider';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import { formatDateTime } from '../../Users/helpers';
import { CountCard } from '../../Operations/Summary';
import { useLocalize, useDebounce } from '~/hooks';
import { payloadTone } from '../Rules/form';
import LoadFailed from '../LoadFailed';
import Pager from '../../Audit/Pager';
import Toolbar from './Toolbar';

const GROUP_ICONS: Record<Exclude<DispatchGroup, 'all'>, LucideIcon> = {
  waiting: Clock,
  sending: Send,
  done: CheckCircle2,
  skipped: BellOff,
};

function DispatchRow({
  dispatch,
  outcomeLabels,
  onOpen,
}: {
  dispatch: TTarsNotificationDispatch;
  outcomeLabels: Map<string, string>;
  onOpen: () => void;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const state = dispatchState(dispatch);
  const source = sourceText(dispatch);
  const knowledgeBase = dispatch.payload.knowledge_base_name;
  const statusLabel = dispatch.payload.status_label;
  const delivered = dispatch.sent_count + dispatch.failed_count > 0;

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="hover:bg-surface-hover focus-visible:ring-ring-primary flex w-full flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
      >
        <span className="min-w-[14rem] flex-1 space-y-0.5">
          <span className="text-text-primary block truncate text-sm font-medium">
            {dispatch.title ?? dispatch.event_name ?? dispatch.event_code}
          </span>
          <span className="text-text-secondary block truncate text-xs">
            {[dispatch.event_name, source, typeof knowledgeBase === 'string' ? knowledgeBase : null]
              .filter((part) => part != null && part !== '')
              .join(' · ')}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="flex flex-wrap items-center justify-end gap-1.5">
            {dispatch.outcome != null && (
              <Chip tone={payloadTone(dispatch.payload, dispatch.outcome)}>
                {typeof statusLabel === 'string' && statusLabel !== ''
                  ? statusLabel
                  : (outcomeLabels.get(dispatch.outcome) ?? dispatch.outcome)}
              </Chip>
            )}
            <Chip tone={state.tone}>{localize(state.labelKey)}</Chip>
          </span>
          <span className="text-text-tertiary text-xs tabular-nums">
            {[
              formatDateTime(dispatch.created_at, i18n.language),
              delivered
                ? localize('com_ui_tars_notif_record_counts', {
                    0: String(dispatch.sent_count),
                    1: String(dispatch.failed_count),
                  })
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * 通知事件: each notification an event raised, newest first, with how it ended. The cards
 * count the filtered set per status and narrow the list to one; a row opens its record.
 */
export default function Dispatches({ onOpen }: { onOpen: (id: string) => void }) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const [group, setGroup] = useState<DispatchGroup>('all');
  const [outcome, setOutcome] = useState('all');
  const [keyword, setKeyword] = useState('');
  const [range, setRange] = useState<RecordRange>('30');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const search = useDebounce(keyword.trim(), 400);
  const events = useTarsNotificationEventsQuery();

  const filter = useMemo<TTarsNotificationDispatchFilter>(
    () => ({
      page,
      page_size: pageSize,
      status: groupStatus(group),
      outcome: outcome === 'all' ? undefined : outcome,
      start: rangeStart(range),
      keyword: search === '' ? undefined : search,
    }),
    [page, pageSize, group, outcome, range, search],
  );
  const list = useTarsNotificationDispatchesQuery(filter);

  const outcomeLabels = useMemo(() => {
    const labels = new Map<string, string>();
    for (const event of events.data ?? []) {
      for (const option of event.outcomes) {
        if (!labels.has(option.value)) {
          labels.set(option.value, option.label);
        }
      }
    }
    return labels;
  }, [events.data]);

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
  const filtered = group !== 'all' || outcome !== 'all' || search !== '';

  return (
    <div className="space-y-4">
      <div
        role="group"
        aria-label={localize('com_ui_tars_notif_record_summary')}
        className="grid auto-cols-[9rem] grid-flow-col gap-2 overflow-x-auto pb-1 sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-5 sm:gap-3 sm:overflow-visible sm:pb-0"
      >
        <CountCard
          label={localize('com_ui_tars_notif_filter_any')}
          value={groupCount(data?.summary, 'all')}
          icon={Bell}
          tint="bg-surface-tertiary"
          iconClassName="text-text-primary"
          pressed={group === 'all'}
          loading={list.isLoading}
          onClick={() => narrow(setGroup)('all')}
        />
        {DISPATCH_GROUPS.map((entry) => {
          const [tint, iconClassName] = TONE_TINTS[entry.tone];
          return (
            <CountCard
              key={entry.value}
              label={localize(entry.labelKey)}
              value={groupCount(data?.summary, entry.value)}
              icon={GROUP_ICONS[entry.value]}
              tint={tint}
              iconClassName={iconClassName}
              pressed={group === entry.value}
              loading={list.isLoading}
              onClick={() => narrow(setGroup)(group === entry.value ? 'all' : entry.value)}
            />
          );
        })}
      </div>

      <Toolbar
        idPrefix="tars-notif-dispatch"
        searchLabel={localize('com_ui_tars_notif_record_search')}
        keyword={keyword}
        onKeyword={narrow(setKeyword)}
        range={range}
        onRange={narrow(setRange)}
        refreshing={list.isFetching}
        onRefresh={() => void list.refetch()}
      >
        {outcomeLabels.size > 0 && (
          <Dropdown
            {...dropdownSearch}
            value={outcome}
            options={[
              { value: 'all', label: localize('com_ui_tars_notif_record_any_outcome') },
              ...Array.from(outcomeLabels, ([value, label]) => ({ value, label })),
            ]}
            onChange={narrow(setOutcome)}
            ariaLabel={localize('com_ui_tars_notif_tpl_outcome')}
            variant="compact"
            sizeClasses="min-w-[9rem]"
          />
        )}
      </Toolbar>

      {list.isLoading && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}
      {!list.isLoading && items.length === 0 && !filtered && (
        <EmptyState
          icon={Inbox}
          title={localize('com_ui_tars_notif_record_empty_title')}
          description={localize('com_ui_tars_notif_record_empty')}
        />
      )}
      {!list.isLoading && items.length === 0 && filtered && (
        <p className="border-border-medium text-text-secondary rounded-xl border border-dashed px-4 py-6 text-center text-sm">
          {localize('com_ui_tars_notif_record_no_match')}
        </p>
      )}
      {items.length > 0 && (
        <ul className="divide-border-light border-border-light bg-surface-primary divide-y overflow-hidden rounded-xl border">
          {items.map((dispatch) => (
            <DispatchRow
              key={dispatch.id}
              dispatch={dispatch}
              outcomeLabels={outcomeLabels}
              onOpen={() => onOpen(dispatch.id)}
            />
          ))}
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
