import { useMemo, useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Chip, Spinner, Dropdown, EmptyState } from '@librechat/client';
import {
  Bell,
  Mail,
  Clock,
  Inbox,
  XCircle,
  BellOff,
  CheckCircle2,
  AlertTriangle,
  MessagesSquare,
} from 'lucide-react';
import type {
  TTarsNotificationDispatch,
  TTarsNotificationChannelType,
  TTarsNotificationChannelCounts,
  TTarsNotificationDispatchState,
  TTarsNotificationDispatchFilter,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { RecordListProps } from './helpers';
import type { ChipTone } from '../helpers';
import {
  TONE_TEXT,
  TONE_TINTS,
  rangeStart,
  sourceText,
  channelQuery,
  channelTally,
  dispatchState,
  sendingState,
  SENDING_STATES,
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
import usePage from './usePage';
import { cn } from '~/utils';

const STATE_ICONS: Record<TTarsNotificationDispatchState, LucideIcon> = {
  sent: CheckCircle2,
  failed: XCircle,
  skipped: BellOff,
  active: Clock,
};

const TONE_ICONS: Record<ChipTone, LucideIcon> = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Clock,
  neutral: BellOff,
};

const CHANNEL_ORDER: readonly TTarsNotificationChannelType[] = ['email', 'teams'];

/** One channel of a notification: 「✉ 2/3」, red when one failed, 「略過」 when none were sent. */
function ChannelTally({
  type,
  counts,
}: {
  type: TTarsNotificationChannelType;
  counts: TTarsNotificationChannelCounts;
}) {
  const localize = useLocalize();
  const { reached, tone } = channelTally(counts);
  const Icon = type === 'teams' ? MessagesSquare : Mail;
  const label = localize('com_ui_tars_notif_record_tally', {
    0: localize(
      type === 'teams' ? 'com_ui_tars_notif_channel_teams' : 'com_ui_tars_notif_channel_email',
    ),
    1: String(counts.sent),
    2: String(counts.failed),
    3: String(counts.skipped),
  });
  return (
    <span
      title={label}
      className={cn('inline-flex items-center gap-1 text-xs tabular-nums', TONE_TEXT[tone])}
    >
      <Icon className="size-3.5" aria-hidden />
      <span aria-hidden>
        {reached === 0
          ? localize('com_ui_tars_notif_record_tally_skipped')
          : `${counts.sent}/${reached}`}
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/**
 * One notification. What happened is the title with the event's result beside it; how its
 * sending went sits on the right, with each channel's tally, and a line says why when it
 * failed or was skipped.
 */
function DispatchRow({
  dispatch,
  channel,
  outcomeLabels,
  onOpen,
}: {
  dispatch: TTarsNotificationDispatch;
  channel: TTarsNotificationChannelType | undefined;
  outcomeLabels: Map<string, string>;
  onOpen: () => void;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const sending = sendingState(dispatch);
  const sent = channel != null ? (dispatch.channels?.[channel]?.sent ?? 0) : dispatch.sent_count;
  const state = dispatchState(dispatch, sent);
  const StateIcon = TONE_ICONS[state.tone];
  const [tint, iconColor] = TONE_TINTS[state.tone];
  const source = sourceText(dispatch);
  const knowledgeBase = dispatch.payload.knowledge_base_name;
  const statusLabel = dispatch.payload.status_label;
  const reason = sending === 'failed' ? dispatch.first_error : dispatch.status_message;
  const shown = channel != null ? [channel] : CHANNEL_ORDER;
  const reachedAny = shown.some((type) => {
    const counts = dispatch.channels?.[type];
    return counts != null && channelTally(counts).reached > 0;
  });
  const tallies = reachedAny
    ? shown.flatMap((type) => {
        const counts = dispatch.channels?.[type];
        return counts != null ? [<ChannelTally key={type} type={type} counts={counts} />] : [];
      })
    : [];

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="hover:bg-surface-hover focus-visible:ring-ring-primary flex w-full flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset"
      >
        <span
          className={cn(
            'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full',
            tint,
          )}
        >
          <StateIcon className={cn('size-4', iconColor)} aria-hidden />
        </span>
        <span className="min-w-[14rem] flex-1 space-y-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="text-text-primary min-w-0 truncate text-sm font-medium">
              {dispatch.title ?? dispatch.event_name ?? dispatch.event_code}
            </span>
            {dispatch.outcome != null && (
              <span title={localize('com_ui_tars_notif_record_outcome')} className="shrink-0">
                <Chip tone={payloadTone(dispatch.payload, dispatch.outcome)}>
                  {typeof statusLabel === 'string' && statusLabel !== ''
                    ? statusLabel
                    : (outcomeLabels.get(dispatch.outcome) ?? dispatch.outcome)}
                </Chip>
              </span>
            )}
          </span>
          <span className="text-text-secondary block truncate text-xs">
            {[dispatch.event_name, source, typeof knowledgeBase === 'string' ? knowledgeBase : null]
              .filter((part) => part != null && part !== '')
              .join(' · ')}
          </span>
          {reason != null && reason !== '' && (
            <span
              title={reason}
              className={cn(
                'block truncate text-xs',
                sending === 'failed' ? 'text-status-error' : 'text-text-tertiary',
              )}
            >
              {reason}
            </span>
          )}
        </span>
        <span className="ml-11 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 sm:ml-0 sm:flex-col sm:items-end">
          <span className={cn('text-xs font-medium', TONE_TEXT[state.tone])}>
            {localize(state.labelKey)}
          </span>
          {tallies.length > 0 && <span className="flex items-center gap-2.5">{tallies}</span>}
          <span className="text-text-tertiary text-xs tabular-nums">
            {formatDateTime(dispatch.created_at, i18n.language)}
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * 通知: each notification an event raised, newest first. The cards count the filtered set by
 * how its sending went and narrow the list to one; a row opens its record.
 */
export default function Dispatches({ filters, onFilters, onCounts, onOpen }: RecordListProps) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const [state, setState] = useState<'all' | TTarsNotificationDispatchState>('all');
  const [outcome, setOutcome] = useState('all');
  const [keyword, setKeyword] = useState('');
  const [pageSize, setPageSize] = useState(20);
  const search = useDebounce(keyword.trim(), 400);
  const events = useTarsNotificationEventsQuery();

  const outcomeLabels = useMemo(() => {
    const labels = new Map<string, string>();
    for (const event of events.data ?? []) {
      if (filters.event !== '' && event.code !== filters.event) {
        continue;
      }
      for (const option of event.outcomes) {
        if (!labels.has(option.value)) {
          labels.set(option.value, option.label);
        }
      }
    }
    return labels;
  }, [events.data, filters.event]);
  const pickedOutcome = outcomeLabels.has(outcome) ? outcome : 'all';
  const channel = channelQuery(filters.channel);

  const [page, setPage] = usePage(
    JSON.stringify([filters, state, pickedOutcome, search, pageSize]),
  );
  const filter = useMemo<TTarsNotificationDispatchFilter>(
    () => ({
      page,
      page_size: pageSize,
      event_code: filters.event === '' ? undefined : filters.event,
      state: state === 'all' ? undefined : state,
      outcome: pickedOutcome === 'all' ? undefined : pickedOutcome,
      start: rangeStart(filters.range),
      keyword: search === '' ? undefined : search,
      ...channelQuery(filters.channel),
    }),
    [page, pageSize, filters, state, pickedOutcome, search],
  );
  const list = useTarsNotificationDispatchesQuery(filter);
  const byEvent = list.data?.by_event;
  useEffect(() => onCounts(byEvent), [byEvent, onCounts]);

  if (list.isError && list.data == null) {
    return <LoadFailed onRetry={() => void list.refetch()} />;
  }

  const data = list.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const count = (key: TTarsNotificationDispatchState) => data?.states?.[key] ?? 0;
  const filtered =
    filters.event !== '' ||
    filters.channel !== 'all' ||
    state !== 'all' ||
    pickedOutcome !== 'all' ||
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
          value={SENDING_STATES.reduce((sum, entry) => sum + count(entry.value), 0)}
          icon={Bell}
          tint="bg-surface-tertiary"
          iconClassName="text-text-primary"
          pressed={state === 'all'}
          loading={list.isLoading}
          onClick={() => setState('all')}
        />
        {SENDING_STATES.map((entry) => {
          const [tint, iconClassName] = TONE_TINTS[entry.tone];
          return (
            <CountCard
              key={entry.value}
              label={localize(entry.labelKey)}
              value={count(entry.value)}
              icon={STATE_ICONS[entry.value]}
              tint={tint}
              iconClassName={iconClassName}
              pressed={state === entry.value}
              loading={list.isLoading}
              onClick={() => setState(state === entry.value ? 'all' : entry.value)}
            />
          );
        })}
      </div>

      <Toolbar
        idPrefix="tars-notif-dispatch"
        searchLabel={localize('com_ui_tars_notif_record_search')}
        keyword={keyword}
        onKeyword={setKeyword}
        filters={filters}
        onFilters={onFilters}
        refreshing={list.isFetching}
        onRefresh={() => void list.refetch()}
      >
        {outcomeLabels.size > 1 && (
          <Dropdown
            {...dropdownSearch}
            value={pickedOutcome}
            options={[
              { value: 'all', label: localize('com_ui_tars_notif_record_any_outcome') },
              ...Array.from(outcomeLabels, ([value, label]) => ({ value, label })),
            ]}
            onChange={setOutcome}
            ariaLabel={localize('com_ui_tars_notif_record_outcome')}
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
              channel={channel.channel_type}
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
          onPageSizeChange={setPageSize}
        />
      )}
    </div>
  );
}
