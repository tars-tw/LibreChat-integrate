import { useMemo, useState, useLayoutEffect, useRef } from 'react';
import { Bell, Plus, Server, ShieldAlert, CalendarClock } from 'lucide-react';
import {
  Chip,
  Alert,
  Radio,
  Button,
  Switch,
  Spinner,
  FilterInput,
  useToastContext,
} from '@librechat/client';
import type {
  TTarsNotificationRule,
  TTarsNotificationEvent,
  TTarsNotificationChannels,
  TTarsNotificationScopeType,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import {
  useTarsNotificationRulesQuery,
  useTarsNotificationEventsQuery,
  useTarsNotificationChannelsQuery,
  useSetTarsNotificationEventMutation,
  useDeleteTarsNotificationRuleMutation,
} from '~/data-provider';
import ConfirmDialog from '../../Knowledge/Detail/ConfirmDialog';
import RuleRow, { scopeText, RuleListHead } from './Row';
import { PAGE_SIZES } from '../../Audit/helpers';
import { SCOPE_LABEL_KEYS } from './form';
import { errorMessage } from '../helpers';
import LoadFailed from '../LoadFailed';
import Pager from '../../Audit/Pager';
import { useLocalize } from '~/hooks';
import RuleDialog from './Dialog';
import { cn } from '~/utils';

type ScopeFilter = 'any' | TTarsNotificationScopeType;

type EventLook = { icon: LucideIcon; tint: string; color: string; labelKey: TranslationKeys };

/** Each event category's mark and name (pwc_tars `notification_event.category`). */
const CATEGORY_LOOKS = new Map<string, EventLook>([
  [
    'knowledge_base',
    {
      icon: CalendarClock,
      tint: 'bg-series-3/15',
      color: 'text-series-3',
      labelKey: 'com_ui_tars_notif_category_knowledge_base',
    },
  ],
  [
    'auth',
    {
      icon: ShieldAlert,
      tint: 'bg-series-5/15',
      color: 'text-series-5',
      labelKey: 'com_ui_tars_notif_category_auth',
    },
  ],
  [
    'system',
    {
      icon: Server,
      tint: 'bg-series-1/15',
      color: 'text-series-1',
      labelKey: 'com_ui_tars_notif_category_system',
    },
  ],
]);

const OTHER_LOOK: EventLook = {
  icon: Bell,
  tint: 'bg-series-8/15',
  color: 'text-series-8',
  labelKey: 'com_ui_tars_notif_category_other',
};

const lookOf = (event: TTarsNotificationEvent): EventLook =>
  CATEGORY_LOOKS.get(event.category) ?? OTHER_LOOK;

/** Rules per page; the list has one row per rule, so a page fills a screen. */
const DEFAULT_PAGE_SIZE = PAGE_SIZES[1];

type Editing = { rule: TTarsNotificationRule | null; event: TTarsNotificationEvent };

/** Everything a search should find a rule by: its name, scope, recipients and destinations. */
const searchText = (rule: TTarsNotificationRule, scope: string): string =>
  [
    rule.label,
    scope,
    ...rule.recipients_display.map((item) => item.name ?? item.value ?? ''),
    ...rule.teams_channels.map((channel) => channel.name ?? ''),
  ]
    .join(' ')
    .toLowerCase();

/** Events by category, in the order pwc_tars sorts them. */
function groupByCategory(events: TTarsNotificationEvent[]) {
  const groups = new Map<string, TTarsNotificationEvent[]>();
  for (const event of events) {
    const group = groups.get(event.category);
    if (group == null) {
      groups.set(event.category, [event]);
    } else {
      group.push(event);
    }
  }
  return [...groups.entries()];
}

/**
 * Every event, grouped by category, with how many rules it has and whether it sends at all.
 * A phone gets the same buttons as one scrolling row.
 */
function EventNav({
  events,
  selected,
  onSelect,
}: {
  events: TTarsNotificationEvent[];
  selected: string;
  onSelect: (code: string) => void;
}) {
  const localize = useLocalize();
  return (
    <nav
      aria-label={localize('com_ui_tars_notif_events')}
      className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 md:sticky md:top-4 md:mx-0 md:flex-col md:gap-4 md:self-start md:overflow-visible md:px-0 md:pb-0"
    >
      {groupByCategory(events).map(([category, items]) => {
        const look = CATEGORY_LOOKS.get(category) ?? OTHER_LOOK;
        return (
          <div key={category} className="contents md:block md:space-y-1">
            <h2 className="text-text-tertiary hidden px-2 text-xs font-medium md:block">
              {localize(look.labelKey)}
            </h2>
            {items.map((event) => {
              const Icon = look.icon;
              const current = event.code === selected;
              return (
                <button
                  key={event.code}
                  type="button"
                  aria-current={current ? 'true' : undefined}
                  onClick={() => onSelect(event.code)}
                  className={cn(
                    'focus-visible:ring-ring-primary flex shrink-0 items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none md:w-full md:shrink',
                    current
                      ? 'border-border-medium bg-surface-active-alt text-text-primary'
                      : 'text-text-secondary hover:bg-surface-hover border-transparent',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-7 shrink-0 items-center justify-center rounded-md',
                      look.tint,
                    )}
                  >
                    <Icon className={cn('size-4', look.color)} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{event.name}</span>
                    {!event.is_enabled && (
                      <span className="text-text-tertiary block text-xs">
                        {localize('com_ui_disabled')}
                      </span>
                    )}
                  </span>
                  <span
                    className="bg-surface-tertiary text-text-secondary rounded-full px-2 py-0.5 text-xs tabular-nums"
                    title={localize('com_ui_tars_notif_event_rules', {
                      0: String(event.rule_count),
                      1: String(event.enabled_rule_count),
                    })}
                  >
                    {event.rule_count}
                    <span className="sr-only">
                      {localize('com_ui_tars_notif_event_rules', {
                        0: String(event.rule_count),
                        1: String(event.enabled_rule_count),
                      })}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

/** The event's description, two lines until the reader asks for the rest. */
function Description({ text }: { text: string }) {
  const localize = useLocalize();
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (element == null || open) {
      return;
    }
    const measure = () => setClipped(element.scrollHeight > element.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, open]);

  return (
    <div className="space-y-0.5">
      <p ref={ref} className={cn('text-text-secondary text-sm', !open && 'line-clamp-2')}>
        {text}
      </p>
      {(clipped || open) && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="text-text-tertiary hover:text-text-primary focus-visible:ring-ring-primary rounded text-xs underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none"
        >
          {localize(open ? 'com_ui_show_less' : 'com_ui_show_more')}
        </button>
      )}
    </div>
  );
}

/** One event: its switch and description, then its rules, filtered, searched and paged. */
function EventPanel({
  event,
  rules,
  channels,
  onAdd,
  onEdit,
  onDelete,
}: {
  event: TTarsNotificationEvent;
  rules: TTarsNotificationRule[];
  channels: TTarsNotificationChannels;
  onAdd: () => void;
  onEdit: (rule: TTarsNotificationRule) => void;
  onDelete: (rule: TTarsNotificationRule) => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const setEnabled = useSetTarsNotificationEventMutation();
  const [scope, setScope] = useState<ScopeFilter>('any');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const headingId = `tars-notif-event-${event.code}`;
  const look = lookOf(event);
  const Icon = look.icon;

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rules.filter(
      (rule) =>
        (scope === 'any' || rule.scope_type === scope) &&
        (needle === '' || searchText(rule, scopeText(rule.scope, localize)).includes(needle)),
    );
  }, [rules, scope, search, localize]);

  const counts = new Map<ScopeFilter, number>([['any', rules.length]]);
  for (const rule of rules) {
    counts.set(rule.scope_type, (counts.get(rule.scope_type) ?? 0) + 1);
  }
  const scopeFilters: ScopeFilter[] = ['any', ...event.scope_types];
  const totalPages = Math.max(1, Math.ceil(visible.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const shown = visible.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const toggle = (checked: boolean) =>
    setEnabled.mutate(
      { code: event.code, isEnabled: checked },
      {
        onError: (error) =>
          showToast({
            message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
            status: 'error',
          }),
      },
    );

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-4">
      <header className="border-border-light bg-surface-secondary flex flex-wrap items-start gap-x-4 gap-y-3 rounded-xl border p-4">
        <span
          className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', look.tint)}
        >
          <Icon className={cn('size-4.5', look.color)} aria-hidden />
        </span>
        <div className="min-w-[12rem] flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId} className="text-text-primary text-base font-semibold">
              {event.name}
            </h2>
            <Chip tone={event.is_enabled ? 'success' : 'neutral'}>
              {localize(event.is_enabled ? 'com_ui_enabled' : 'com_ui_disabled')}
            </Chip>
            <span className="text-text-tertiary text-xs">
              {localize('com_ui_tars_notif_event_rules', {
                0: String(event.rule_count),
                1: String(event.enabled_rule_count),
              })}
            </span>
          </div>
          <Description
            text={event.description ?? localize('com_ui_tars_notif_event_kb_schedule')}
          />
        </div>
        <div className="flex items-center gap-3">
          <Switch
            aria-label={localize('com_ui_tars_notif_event_toggle', { 0: event.name })}
            checked={event.is_enabled}
            disabled={setEnabled.isLoading}
            onCheckedChange={toggle}
          />
          <Button variant="submit" onClick={onAdd}>
            <Plus className="icon-sm mr-1" aria-hidden />
            {localize('com_ui_tars_notif_rule_add')}
          </Button>
        </div>
      </header>

      {!event.is_enabled && (
        <Alert variant="warning" role="note">
          {localize('com_ui_tars_notif_event_disabled')}
        </Alert>
      )}

      {rules.length === 0 ? (
        <div className="border-border-medium flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3">
          <p className="text-text-secondary text-sm">{localize('com_ui_tars_notif_rules_empty')}</p>
          <Button variant="outline" size="sm" onClick={onAdd}>
            <Plus className="icon-sm mr-1" aria-hidden />
            {localize('com_ui_tars_notif_rule_add')}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            {scopeFilters.length > 2 && (
              <Radio
                aria-label={localize('com_ui_tars_notif_rule_scope')}
                size="sm"
                wrap
                options={scopeFilters.map((value) => ({
                  value,
                  label: `${localize(
                    value === 'any' ? 'com_ui_tars_notif_filter_any' : SCOPE_LABEL_KEYS[value],
                  )} (${counts.get(value) ?? 0})`,
                }))}
                value={scope}
                onChange={(value) => {
                  setScope(value as ScopeFilter);
                  setPage(1);
                }}
              />
            )}
            <FilterInput
              inputId={`tars-notif-rule-search-${event.code}`}
              label={localize('com_ui_tars_notif_rules_search')}
              value={search}
              onChange={(change) => {
                setSearch(change.target.value);
                setPage(1);
              }}
              onClear={() => {
                setSearch('');
                setPage(1);
              }}
              containerClassName="min-w-[14rem] flex-1 md:max-w-xs"
            />
          </div>

          {visible.length === 0 ? (
            <p className="border-border-medium text-text-secondary rounded-xl border border-dashed px-4 py-4 text-center text-sm">
              {localize('com_ui_tars_notif_rules_no_match')}
            </p>
          ) : (
            <div className="border-border-light overflow-hidden rounded-xl border">
              <RuleListHead />
              <ul className="divide-border-light divide-y">
                {shown.map((rule) => (
                  <RuleRow
                    key={rule.id}
                    rule={rule}
                    event={event}
                    email={channels.email}
                    onEdit={() => onEdit(rule)}
                    onDelete={() => onDelete(rule)}
                  />
                ))}
              </ul>
            </div>
          )}

          {visible.length > PAGE_SIZES[0] && (
            <Pager
              page={currentPage}
              totalPages={totalPages}
              total={visible.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          )}
        </>
      )}
    </section>
  );
}

/**
 * 通知規則: events down the left, the chosen event's rules on the right. Global rules
 * (every knowledge base or one) are made here; a schedule's own rule comes from the
 * schedule dialog and is listed here too. pwc_tars merges every matching rule and sends
 * each address once.
 */
export default function RulesTab() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const events = useTarsNotificationEventsQuery();
  const rules = useTarsNotificationRulesQuery();
  const channels = useTarsNotificationChannelsQuery();
  const remove = useDeleteTarsNotificationRuleMutation();
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<TTarsNotificationRule | null>(null);

  const rulesByEvent = useMemo(() => {
    const byEvent = new Map<string, TTarsNotificationRule[]>();
    for (const rule of rules.data ?? []) {
      const list = byEvent.get(rule.event_code);
      if (list == null) {
        byEvent.set(rule.event_code, [rule]);
      } else {
        list.push(rule);
      }
    }
    return byEvent;
  }, [rules.data]);

  if (events.isLoading || rules.isLoading || channels.isLoading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (events.isError || rules.isError || channels.isError || channels.data == null) {
    return (
      <LoadFailed
        onRetry={() => {
          void events.refetch();
          void rules.refetch();
          void channels.refetch();
        }}
      />
    );
  }

  const channelData = channels.data;
  const eventList = events.data ?? [];
  const event = eventList.find((item) => item.code === selected) ?? eventList[0];

  const confirmDelete = () => {
    if (deleting == null) {
      return;
    }
    remove.mutate(deleting.id, {
      onSuccess: () => {
        showToast({ message: localize('com_ui_tars_notif_deleted'), status: 'success' });
        setDeleting(null);
      },
      onError: (error) => {
        showToast({
          message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
          status: 'error',
        });
        setDeleting(null);
      },
    });
  };

  return (
    <div className="space-y-6">
      <p className="text-text-secondary max-w-3xl text-sm">
        {localize('com_ui_tars_notif_rules_intro')}
      </p>

      {event != null && (
        <div className="grid gap-4 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-6">
          <EventNav events={eventList} selected={event.code} onSelect={setSelected} />
          <EventPanel
            key={event.code}
            event={event}
            rules={rulesByEvent.get(event.code) ?? []}
            channels={channelData}
            onAdd={() => setEditing({ rule: null, event })}
            onEdit={(rule) => setEditing({ rule, event })}
            onDelete={setDeleting}
          />
        </div>
      )}

      {editing != null && (
        <RuleDialog
          rule={editing.rule}
          event={editing.event}
          channels={channelData}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting != null && (
        <ConfirmDialog
          title={localize('com_ui_tars_notif_rule_delete_title')}
          message={localize('com_ui_tars_notif_rule_delete_message', { 0: deleting.label })}
          note={
            deleting.scope_type === 'schedule'
              ? localize('com_ui_tars_notif_rule_delete_schedule_note')
              : undefined
          }
          confirmLabel={localize('com_ui_delete')}
          destructive
          isBusy={remove.isLoading}
          onConfirm={confirmDelete}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
