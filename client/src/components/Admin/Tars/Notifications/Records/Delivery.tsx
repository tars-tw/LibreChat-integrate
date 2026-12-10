import { useTranslation } from 'react-i18next';
import { Chip, Button, Checkbox } from '@librechat/client';
import { Mail, Lightbulb, MessagesSquare } from 'lucide-react';
import type { TTarsNotificationLog } from 'librechat-data-provider';
import { LOG_STATUSES, deliveryDetail } from './helpers';
import { formatDateTime } from '../../Users/helpers';
import { useLocalize } from '~/hooks';

/**
 * One delivery: who it went to and through which channel, how it ended, what the server
 * answered, and pwc_tars's hint when it failed. A failed one can be picked for a resend.
 */
export default function Delivery({
  log,
  selected,
  onSelect,
  showSubject = false,
  onOpen,
}: {
  log: TTarsNotificationLog;
  /** Set only where a resend can pick it: a failed delivery in a notification's record. */
  selected?: boolean;
  onSelect?: (checked: boolean) => void;
  /** The recipient list shows each one's subject; a notification's record already has it. */
  showSubject?: boolean;
  /** Opens the notification it belongs to; a test send belongs to none. */
  onOpen?: () => void;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const status = LOG_STATUSES[log.status] ?? LOG_STATUSES.pending;
  const { facts, hint } = deliveryDetail(log);
  const Icon = log.channel_type === 'teams' ? MessagesSquare : Mail;
  const checkboxId = `tars-notif-log-${log.id}`;
  const name = log.recipient_name != null && log.recipient_name !== '' ? log.recipient_name : null;

  return (
    <li className="border-border-light bg-surface-primary rounded-lg border px-3 py-2.5">
      <div className="flex items-start gap-3">
        {onSelect != null && (
          <Checkbox
            id={checkboxId}
            className="mt-0.5"
            aria-label={localize('com_ui_tars_notif_resend_pick', { 0: name ?? log.recipient })}
            checked={selected === true}
            onCheckedChange={(checked) => onSelect(checked === true)}
          />
        )}
        <Icon className="text-text-tertiary mt-0.5 size-4 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-text-primary min-w-0 truncate text-sm font-medium">
              {name ?? log.recipient}
            </span>
            {name != null && (
              <span className="text-text-secondary min-w-0 truncate text-xs">{log.recipient}</span>
            )}
            <span className="ml-auto flex items-center gap-1.5">
              {log.is_test && <Chip tone="info">{localize('com_ui_tars_notif_log_test')}</Chip>}
              <Chip tone={status.tone}>{localize(status.labelKey)}</Chip>
            </span>
          </div>
          {showSubject && log.subject != null && log.subject !== '' && (
            <p className="text-text-secondary truncate text-xs">{log.subject}</p>
          )}
          <p className="text-text-tertiary text-xs">
            {[
              formatDateTime(log.sent_at ?? log.updated_at ?? log.created_at, i18n.language),
              log.attempt_count > 1
                ? localize('com_ui_tars_notif_log_attempts', { 0: String(log.attempt_count) })
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {log.error_message != null && log.error_message !== '' && (
            <p
              className={
                log.status === 'skipped'
                  ? 'text-text-secondary text-xs break-words'
                  : 'text-status-error text-xs break-words'
              }
            >
              {log.error_message}
            </p>
          )}
          {hint != null && (
            <p className="text-text-secondary flex items-start gap-1 text-xs">
              <Lightbulb className="mt-px size-3.5 shrink-0" aria-hidden />
              {hint}
            </p>
          )}
          {facts.length > 0 && (
            <dl className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
              {facts.map((fact) => (
                <div key={fact.key} className="contents">
                  <dt className="text-text-tertiary truncate">{localize(fact.labelKey)}</dt>
                  <dd className="text-text-secondary break-all">{fact.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {onOpen != null && (
            <Button variant="inline-link" onClick={onOpen}>
              {localize('com_ui_tars_notif_log_open')}
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}
