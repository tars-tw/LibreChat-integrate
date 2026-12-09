import { useTranslation } from 'react-i18next';
import { Chip, Button, Switch, useToastContext } from '@librechat/client';
import {
  Mail,
  User,
  Users,
  AtSign,
  Pencil,
  Trash2,
  Sparkles,
  CircleAlert,
  TriangleAlert,
  MessagesSquare,
} from 'lucide-react';
import type {
  TTarsNotificationRule,
  TTarsNotificationEvent,
  TTarsNotificationChannels,
  TTarsNotificationScopeView,
  TTarsNotificationRecipientView,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ChipTone } from '../helpers';
import { useSaveTarsNotificationRuleMutation } from '~/data-provider';
import { formatDateTime } from '../../Users/helpers';
import { outcomeTone, modeLabelKey } from './form';
import { errorMessage } from '../helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type Localize = ReturnType<typeof useLocalize>;

/** Shown before the rest are folded into a count. */
const VISIBLE_RECIPIENTS = 6;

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

const RECIPIENT_ICONS: Record<TTarsNotificationRecipientView['type'], LucideIcon> = {
  user: User,
  group: Users,
  dynamic: Sparkles,
  email: AtSign,
};

function recipientName(item: TTarsNotificationRecipientView, localize: Localize): string {
  if (item.status === 'missing') {
    return localize('com_ui_tars_notif_recipient_deleted');
  }
  return item.name ?? item.value ?? item.id ?? '';
}

function Token({
  icon: Icon,
  label,
  muted = false,
}: {
  icon: LucideIcon;
  label: string;
  muted?: boolean;
}) {
  return (
    <li
      className={cn(
        'border-border-light bg-surface-secondary flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs',
        muted ? 'text-text-tertiary line-through' : 'text-text-primary',
      )}
    >
      <Icon className="size-3 shrink-0" aria-hidden />
      <span className="truncate">{label}</span>
    </li>
  );
}

function Delivery({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
      <span className="text-text-secondary flex shrink-0 items-center gap-1 pt-0.5 text-xs">
        <Icon className="size-3.5" aria-hidden />
        {label}
      </span>
      <ul className="flex min-w-0 flex-1 flex-wrap gap-1.5">{children}</ul>
    </div>
  );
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

/**
 * One rule: where it applies and on which results, who gets mail, which Teams
 * destinations get a card, and anything that would stop part of it from arriving.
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
  const { i18n } = useTranslation();
  const { showToast } = useToastContext();
  const save = useSaveTarsNotificationRuleMutation();
  const outcomes = new Map(event.outcomes.map((outcome) => [outcome.value, outcome]));
  const warnings = ruleWarnings(rule, email, localize);
  const recipients = rule.recipients_display;
  const hidden = recipients.length - VISIBLE_RECIPIENTS;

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
        'border-border-light bg-surface-primary flex flex-wrap items-start gap-x-4 gap-y-3 rounded-xl border p-4',
        !rule.is_enabled && 'opacity-70',
      )}
    >
      <div className="min-w-[16rem] flex-1 space-y-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-text-primary font-medium">{rule.label}</span>
            {!rule.is_enabled && (
              <Chip tone="neutral">{localize('com_ui_tars_notif_rule_off')}</Chip>
            )}
          </div>
          <p className="text-text-secondary text-sm">{scopeText(rule.scope, localize)}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {rule.outcomes.map((value) => {
            const outcome = outcomes.get(value) ?? { value, label: value };
            return (
              <Chip key={value} tone={outcomeTone(outcome)}>
                {outcome.label}
              </Chip>
            );
          })}
          <span className="text-text-secondary text-xs">
            · {localize(modeLabelKey(event, rule.notify_mode))}
          </span>
        </div>

        {rule.send_email && (
          <Delivery icon={Mail} label={localize('com_ui_tars_notif_rule_by_email')}>
            {recipients.slice(0, VISIBLE_RECIPIENTS).map((item, index) => (
              <Token
                key={`${item.type}-${item.id ?? item.value ?? index}`}
                icon={RECIPIENT_ICONS[item.type]}
                label={recipientName(item, localize)}
                muted={item.status !== 'active'}
              />
            ))}
            {hidden > 0 && (
              <li className="text-text-secondary px-1 text-xs">
                {localize('com_ui_tars_notif_rule_more', { 0: String(hidden) })}
              </li>
            )}
          </Delivery>
        )}
        {rule.teams_channels.length > 0 && (
          <Delivery icon={MessagesSquare} label={localize('com_ui_tars_notif_rule_by_teams')}>
            {rule.teams_channels.map((channel) => (
              <Token
                key={channel.id}
                icon={MessagesSquare}
                label={channel.name ?? localize('com_ui_tars_notif_recipient_deleted')}
                muted={channel.missing || !channel.is_enabled}
              />
            ))}
          </Delivery>
        )}

        {warnings.length > 0 && (
          <ul className="space-y-1">
            {warnings.map((warning) => {
              const [Icon, color] = WARNING_STYLES[warning.tone];
              return (
                <li key={warning.text} className="flex items-start gap-1.5 text-xs">
                  <Icon className={cn('mt-px size-3.5 shrink-0', color)} aria-hidden />
                  <span className="text-text-secondary">{warning.text}</span>
                </li>
              );
            })}
          </ul>
        )}

        {rule.updated_at != null && (
          <p className="text-text-tertiary text-xs">
            {localize('com_ui_tars_notif_rule_updated', {
              0: formatDateTime(rule.updated_at, i18n.language),
            })}
          </p>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Switch
          aria-label={localize('com_ui_tars_notif_rule_toggle', { 0: rule.label })}
          checked={rule.is_enabled}
          disabled={save.isLoading}
          onCheckedChange={toggle}
        />
        <Button variant="outline" size="sm" onClick={onEdit}>
          <Pencil className="icon-sm mr-1" aria-hidden />
          {localize('com_ui_edit')}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={localize('com_ui_delete')}
          title={localize('com_ui_delete')}
          onClick={onDelete}
        >
          <Trash2 className="icon-sm text-status-error" aria-hidden />
        </Button>
      </div>
    </li>
  );
}
