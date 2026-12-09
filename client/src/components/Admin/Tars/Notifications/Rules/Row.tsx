import { Chip, Button, Switch, useToastContext } from '@librechat/client';
import { Mail, Pencil, Trash2, CircleAlert, TriangleAlert, MessagesSquare } from 'lucide-react';
import type {
  TTarsNotificationRule,
  TTarsNotificationEvent,
  TTarsNotificationChannels,
  TTarsNotificationScopeView,
  TTarsNotificationRecipientView,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { ChipTone } from '../helpers';
import { useSaveTarsNotificationRuleMutation } from '~/data-provider';
import { outcomeTone, modeLabelKey } from './form';
import { errorMessage } from '../helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type Localize = ReturnType<typeof useLocalize>;

/** Names shown in a row before the rest are folded into a count. */
const VISIBLE_NAMES = 2;

/** Where a rule applies, in words: every knowledge base, one, or one schedule. */
export function scopeText(scope: TTarsNotificationScopeView, localize: Localize): string {
  if (scope.type === 'all') {
    return localize('com_ui_tars_notif_scope_everywhere');
  }
  if (scope.missing === true) {
    return localize(
      scope.type === 'knowledge_base'
        ? 'com_ui_tars_notif_scope_kb_deleted'
        : 'com_ui_tars_notif_scope_schedule_deleted',
    );
  }
  if (scope.type === 'knowledge_base') {
    return localize('com_ui_tars_notif_scope_kb_named', { 0: scope.name ?? '' });
  }
  const source = [scope.name, scope.dataset_type_label != null && `（${scope.dataset_type_label}）`]
    .filter(Boolean)
    .join('');
  return localize('com_ui_tars_notif_scope_schedule_named', {
    0: [scope.knowledge_base_name, source].filter(Boolean).join(' › '),
  });
}

function recipientName(item: TTarsNotificationRecipientView, localize: Localize): string {
  if (item.status === 'missing') {
    return localize('com_ui_tars_notif_recipient_deleted');
  }
  return item.name ?? item.value ?? item.id ?? '';
}

type Warning = { tone: Exclude<ChipTone, 'neutral' | 'success'>; text: string };

/** What would keep this rule from reaching everyone it names, worst first. */
function ruleWarnings(
  rule: TTarsNotificationRule,
  email: TTarsNotificationChannels['email'],
  localize: Localize,
): Warning[] {
  const warnings: Warning[] = [];
  if (rule.scope.missing === true) {
    warnings.push({ tone: 'error', text: localize('com_ui_tars_notif_warn_scope_missing') });
  }
  if (rule.send_email) {
    if (email == null) {
      warnings.push({ tone: 'warning', text: localize('com_ui_tars_notif_warn_email_missing') });
    } else if (!email.is_enabled) {
      warnings.push({ tone: 'warning', text: localize('com_ui_tars_notif_warn_email_disabled') });
    }
    const missing = rule.recipients_display.filter((item) => item.status === 'missing').length;
    if (missing > 0) {
      warnings.push({
        tone: 'warning',
        text: localize('com_ui_tars_notif_warn_recipients_missing', { 0: String(missing) }),
      });
    }
    const inactive = rule.recipients_display.filter((item) => item.status === 'inactive');
    if (inactive.length > 0) {
      warnings.push({
        tone: 'warning',
        text: localize('com_ui_tars_notif_warn_recipients_inactive', {
          0: inactive.map((item) => item.name).join('、'),
        }),
      });
    }
    const noEmail = rule.recipients_display.filter(
      (item) => item.type === 'user' && item.status === 'active' && item.has_email === false,
    );
    if (noEmail.length > 0) {
      warnings.push({
        tone: 'warning',
        text: localize('com_ui_tars_notif_warn_no_email', {
          0: noEmail.map((item) => item.name).join('、'),
        }),
      });
    }
  }
  const teamsMissing = rule.teams_channels.filter((channel) => channel.missing).length;
  if (teamsMissing > 0) {
    warnings.push({
      tone: 'warning',
      text: localize('com_ui_tars_notif_warn_teams_missing', { 0: String(teamsMissing) }),
    });
  }
  const teamsOff = rule.teams_channels.filter((channel) => !channel.missing && !channel.is_enabled);
  if (teamsOff.length > 0) {
    warnings.push({
      tone: 'warning',
      text: localize('com_ui_tars_notif_warn_teams_disabled', {
        0: teamsOff.map((channel) => channel.name).join('、'),
      }),
    });
  }
  const unverified = rule.teams_channels.filter(
    (channel) => !channel.missing && channel.is_enabled && !channel.verified,
  );
  if (unverified.length > 0) {
    warnings.push({
      tone: 'info',
      text: localize('com_ui_tars_notif_warn_teams_unverified', {
        0: unverified.map((channel) => channel.name).join('、'),
      }),
    });
  }
  return warnings;
}

const WARNING_STYLES: Record<Warning['tone'], readonly [LucideIcon, string]> = {
  error: [CircleAlert, 'text-status-error'],
  warning: [TriangleAlert, 'text-status-warning'],
  info: [CircleAlert, 'text-status-info'],
};

/** Who a rule reaches, in one line: the first few names and how many more. */
function namesLine(names: string[], localize: Localize): string {
  const shown = names.slice(0, VISIBLE_NAMES).join('、');
  const hidden = names.length - VISIBLE_NAMES;
  return hidden > 0
    ? `${shown} ${localize('com_ui_tars_notif_rule_more', { 0: String(hidden) })}`
    : shown;
}

function DeliveryLine({
  icon: Icon,
  label,
  names,
}: {
  icon: LucideIcon;
  label: string;
  names: string[];
}) {
  const localize = useLocalize();
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-xs" title={names.join('、')}>
      <Icon className="text-text-tertiary size-3.5 shrink-0" aria-label={label} />
      <span className="text-text-primary truncate">{namesLine(names, localize)}</span>
    </p>
  );
}

/** The column heads of the rule list, for wide screens; each row says the same in its cells. */
export function RuleListHead() {
  const localize = useLocalize();
  return (
    <div
      aria-hidden
      className="text-text-tertiary border-border-light hidden gap-x-4 border-b px-4 py-2 text-xs font-medium md:grid md:grid-cols-[2.75rem_minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1.3fr)_5rem]"
    >
      <span>{localize('com_ui_tars_notif_col_enabled')}</span>
      <span>{localize('com_ui_tars_notif_col_rule')}</span>
      <span>{localize('com_ui_tars_notif_col_outcomes')}</span>
      <span>{localize('com_ui_tars_notif_col_targets')}</span>
      <span className="text-right">{localize('com_ui_tars_notif_col_actions')}</span>
    </div>
  );
}

/**
 * One rule in a line: its switch, name and scope, the results it reports, who it reaches,
 * and the worst thing that would stop part of it from arriving. Clicking the name edits it.
 */
export default function RuleRow({
  rule,
  event,
  email,
  onEdit,
  onDelete,
}: {
  rule: TTarsNotificationRule;
  event: TTarsNotificationEvent;
  email: TTarsNotificationChannels['email'];
  onEdit: () => void;
  onDelete: () => void;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const save = useSaveTarsNotificationRuleMutation();
  const outcomes = new Map(event.outcomes.map((outcome) => [outcome.value, outcome]));
  const warnings = ruleWarnings(rule, email, localize);
  const recipients = rule.send_email
    ? rule.recipients_display.map((item) => recipientName(item, localize))
    : [];
  const teams = rule.teams_channels.map(
    (channel) => channel.name ?? localize('com_ui_tars_notif_recipient_deleted'),
  );
  const [WarningIcon, warningColor] =
    warnings.length > 0 ? WARNING_STYLES[warnings[0].tone] : WARNING_STYLES.info;

  const toggle = (checked: boolean) =>
    save.mutate(
      { id: rule.id, data: { is_enabled: checked } },
      {
        onError: (error) =>
          showToast({
            message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
            status: 'error',
          }),
      },
    );

  return (
    <li
      className={cn(
        'hover:bg-surface-hover grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors md:grid-cols-[2.75rem_minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1.3fr)_5rem]',
        !rule.is_enabled && 'opacity-70',
      )}
    >
      <Switch
        aria-label={localize('com_ui_tars_notif_rule_toggle', { 0: rule.label })}
        checked={rule.is_enabled}
        disabled={save.isLoading}
        onCheckedChange={toggle}
      />

      <button
        type="button"
        onClick={onEdit}
        className="focus-visible:ring-ring-primary min-w-0 rounded-md text-left focus-visible:ring-2 focus-visible:outline-none"
      >
        <span className="text-text-primary block truncate text-sm font-medium hover:underline">
          {rule.label}
        </span>
        <span className="text-text-secondary block truncate text-xs">
          {scopeText(rule.scope, localize)} · {localize(modeLabelKey(event, rule.notify_mode))}
        </span>
        {warnings.length > 0 && (
          <span
            className="mt-0.5 flex min-w-0 items-center gap-1 text-xs"
            title={warnings.map((warning) => warning.text).join('\n')}
          >
            <WarningIcon className={cn('size-3.5 shrink-0', warningColor)} aria-hidden />
            <span className="text-text-secondary truncate">{warnings[0].text}</span>
            {warnings.length > 1 && (
              <span className="text-text-tertiary shrink-0">+{warnings.length - 1}</span>
            )}
          </span>
        )}
      </button>

      <div className="col-span-3 flex flex-wrap items-center gap-1 md:col-span-1">
        {rule.outcomes.map((value) => {
          const outcome = outcomes.get(value) ?? { value, label: value };
          return (
            <Chip key={value} tone={outcomeTone(outcome)}>
              {outcome.label}
            </Chip>
          );
        })}
      </div>

      <div className="col-span-3 min-w-0 space-y-0.5 md:col-span-1">
        {recipients.length > 0 && (
          <DeliveryLine
            icon={Mail}
            label={localize('com_ui_tars_notif_rule_by_email')}
            names={recipients}
          />
        )}
        {teams.length > 0 && (
          <DeliveryLine
            icon={MessagesSquare}
            label={localize('com_ui_tars_notif_rule_by_teams')}
            names={teams}
          />
        )}
      </div>

      <div className="col-start-3 row-start-1 flex items-center justify-end gap-0.5 md:col-start-auto md:row-start-auto">
        <Button
          variant="ghost"
          size="icon"
          aria-label={localize('com_ui_tars_notif_rule_edit_named', { 0: rule.label })}
          title={localize('com_ui_edit')}
          onClick={onEdit}
        >
          <Pencil className="icon-sm" aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={localize('com_ui_tars_notif_rule_delete_named', { 0: rule.label })}
          title={localize('com_ui_delete')}
          onClick={onDelete}
        >
          <Trash2 className="icon-sm text-status-error" aria-hidden />
        </Button>
      </div>
    </li>
  );
}
