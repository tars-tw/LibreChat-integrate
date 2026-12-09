import { useMemo, useState } from 'react';
import { Bell, Plus, ListChecks, ShieldAlert, CalendarClock } from 'lucide-react';
import {
  Chip,
  Alert,
  Radio,
  Button,
  Switch,
  Spinner,
  EmptyState,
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
import {
  useTarsNotificationRulesQuery,
  useTarsNotificationEventsQuery,
  useTarsNotificationChannelsQuery,
  useSetTarsNotificationEventMutation,
  useDeleteTarsNotificationRuleMutation,
} from '~/data-provider';
import ConfirmDialog from '../../Knowledge/Detail/ConfirmDialog';
import RuleRow, { scopeText } from './Row';
import { SCOPE_LABEL_KEYS } from './form';
import { errorMessage } from '../helpers';
import LoadFailed from '../LoadFailed';
import { useLocalize } from '~/hooks';
import RuleDialog from './Dialog';
import { cn } from '~/utils';

type ScopeFilter = 'any' | TTarsNotificationScopeType;

type EventLook = { icon: LucideIcon; tint: string; color: string };

/** Each event category's mark (pwc_tars `notification_event.category`). */
const CATEGORY_LOOKS = new Map<string, EventLook>([
  ['knowledge_base', { icon: CalendarClock, tint: 'bg-series-3/15', color: 'text-series-3' }],
  ['auth', { icon: ShieldAlert, tint: 'bg-series-5/15', color: 'text-series-5' }],
]);

const OTHER_LOOK: EventLook = { icon: Bell, tint: 'bg-series-8/15', color: 'text-series-8' };

const SCOPE_FILTERS: ScopeFilter[] = ['any', 'all', 'knowledge_base', 'schedule'];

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

/** One event: its switch, its rules, and the way to add another. */
function EventSection({
  event,
  rules,
  total,
  channels,
  onAdd,
  onEdit,
  onDelete,
}: {
  event: TTarsNotificationEvent;
  rules: TTarsNotificationRule[];
  total: number;
  channels: TTarsNotificationChannels;
  onAdd: () => void;
  onEdit: (rule: TTarsNotificationRule) => void;
  onDelete: (rule: TTarsNotificationRule) => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const setEnabled = useSetTarsNotificationEventMutation();
  const headingId = `tars-notif-event-${event.code}`;
  const look = CATEGORY_LOOKS.get(event.category) ?? OTHER_LOOK;
  const Icon = look.icon;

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
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="border-border-light bg-surface-secondary flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border p-4">
        <span
          className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', look.tint)}
        >
          <Icon className={cn('size-4.5', look.color)} aria-hidden />
        </span>
        <div className="min-w-[12rem] flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId} className="text-text-primary text-base font-semibold">
              {event.name}
            </h2>
            <Chip tone={event.is_enabled ? 'success' : 'neutral'}>
              {localize(event.is_enabled ? 'com_ui_enabled' : 'com_ui_disabled')}
            </Chip>
          </div>
          <p className="text-text-secondary text-sm">
            {event.description ?? localize('com_ui_tars_notif_event_kb_schedule')}
          </p>
          <p className="text-text-tertiary text-xs">
            {localize('com_ui_tars_notif_event_rules', {
              0: String(event.rule_count),
              1: String(event.enabled_rule_count),
            })}
          </p>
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
      </div>

      {!event.is_enabled && (
        <Alert variant="warning" role="note">
          {localize('com_ui_tars_notif_event_disabled')}
        </Alert>
      )}

      {total === 0 && (
        <EmptyState
          icon={ListChecks}
          title={localize('com_ui_tars_notif_rules_empty_title')}
          description={localize('com_ui_tars_notif_rules_empty')}
        />
      )}
      {total > 0 && rules.length === 0 && (
        <p className="border-border-medium text-text-secondary rounded-xl border border-dashed px-4 py-6 text-center text-sm">
          {localize('com_ui_tars_notif_rules_no_match')}
        </p>
      )}
      {rules.length > 0 && (
        <ul className="space-y-2">
          {rules.map((rule) => (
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
      )}
    </section>
  );
}

/**
 * 通知規則: for each event, which runs notify whom. Global rules (every knowledge base or
 * one) are made here; a schedule's own rule comes from the schedule dialog and is listed
 * here too. pwc_tars merges every matching rule and sends each address once.
 */
export default function RulesTab() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const events = useTarsNotificationEventsQuery();
  const rules = useTarsNotificationRulesQuery();
  const channels = useTarsNotificationChannelsQuery();
  const remove = useDeleteTarsNotificationRuleMutation();
  const [scope, setScope] = useState<ScopeFilter>('any');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{
    rule: TTarsNotificationRule | null;
    event: TTarsNotificationEvent;
  } | null>(null);
  const [deleting, setDeleting] = useState<TTarsNotificationRule | null>(null);

  const allRules = useMemo(() => rules.data ?? [], [rules.data]);
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return allRules.filter(
      (rule) =>
        (scope === 'any' || rule.scope_type === scope) &&
        (needle === '' || searchText(rule, scopeText(rule.scope, localize)).includes(needle)),
    );
  }, [allRules, scope, search, localize]);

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

  const counts = new Map<ScopeFilter, number>([['any', allRules.length]]);
  for (const rule of allRules) {
    counts.set(rule.scope_type, (counts.get(rule.scope_type) ?? 0) + 1);
  }

  return (
    <div className="space-y-6">
      <p className="text-text-secondary max-w-3xl text-sm">
        {localize('com_ui_tars_notif_rules_intro')}
      </p>

      {allRules.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Radio
            aria-label={localize('com_ui_tars_notif_rule_scope')}
            size="sm"
            wrap
            options={SCOPE_FILTERS.map((value) => ({
              value,
              label: `${localize(
                value === 'any' ? 'com_ui_tars_notif_filter_any' : SCOPE_LABEL_KEYS[value],
              )} (${counts.get(value) ?? 0})`,
            }))}
            value={scope}
            onChange={(value) => setScope(value as ScopeFilter)}
          />
          <FilterInput
            inputId="tars-notif-rule-search"
            label={localize('com_ui_tars_notif_rules_search')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch('')}
            containerClassName="min-w-[14rem] flex-1 md:max-w-xs"
          />
        </div>
      )}

      {(events.data ?? []).map((event) => (
        <EventSection
          key={event.code}
          event={event}
          rules={visible.filter((rule) => rule.event_code === event.code)}
          total={allRules.filter((rule) => rule.event_code === event.code).length}
          channels={channelData}
          onAdd={() => setEditing({ rule: null, event })}
          onEdit={(rule) => setEditing({ rule, event })}
          onDelete={setDeleting}
        />
      ))}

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
