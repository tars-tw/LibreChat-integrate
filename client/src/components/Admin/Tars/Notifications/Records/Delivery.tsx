import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Chip, Checkbox } from '@librechat/client';
import { Mail, Lightbulb, ChevronDown, MessagesSquare } from 'lucide-react';
import type { TTarsNotificationLog } from 'librechat-data-provider';
import { TONE_TEXT, TONE_TINTS, LOG_STATUSES, deliveryDetail } from './helpers';
import { formatDateTime } from '../../Users/helpers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const ACTION_CLASS =
  'hover:text-text-primary focus-visible:ring-ring-primary inline-flex items-center gap-0.5 rounded-sm underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none';

/**
 * One delivery: who it went to and through which channel, how it ended and why, with what
 * the mail server or Teams answered folded under 詳細資訊. A failed one can be picked for a
 * resend.
 */
export default function Delivery({
  log,
  selected,
  onSelect,
  showSubject = false,
  framed = true,
  onOpen,
}: {
  log: TTarsNotificationLog;
  /** Set only where a resend can pick it: a failed delivery in a notification's record. */
  selected?: boolean;
  onSelect?: (checked: boolean) => void;
  /** The recipient list shows each one's subject; a notification's record already has it. */
  showSubject?: boolean;
  /** Its own bordered card; a row of a divided list otherwise. */
  framed?: boolean;
  /** Opens the notification it belongs to; a test send belongs to none. */
  onOpen?: () => void;
}) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const status = LOG_STATUSES[log.status] ?? LOG_STATUSES.pending;
  const { facts, hint } = deliveryDetail(log);
  const Icon = log.channel_type === 'teams' ? MessagesSquare : Mail;
  const [tint, iconColor] = TONE_TINTS[status.tone];
  const name = log.recipient_name != null && log.recipient_name !== '' ? log.recipient_name : null;
  const detailsId = `tars-notif-log-details-${log.id}`;
  const error = log.error_message;
  const when = [
    formatDateTime(log.sent_at ?? log.updated_at ?? log.created_at, i18n.language),
    log.attempt_count > 1
      ? localize('com_ui_tars_notif_log_attempts', { 0: String(log.attempt_count) })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <li
      className={
        framed
          ? 'border-border-light bg-surface-primary rounded-lg border px-3 py-2.5'
          : 'px-4 py-3'
      }
    >
      <div className="flex items-start gap-3">
        {onSelect != null && (
          <Checkbox
            id={`tars-notif-log-${log.id}`}
            className="mt-2"
            aria-label={localize('com_ui_tars_notif_resend_pick', { 0: name ?? log.recipient })}
            checked={selected === true}
            onCheckedChange={(checked) => onSelect(checked === true)}
          />
        )}
        <span
          className={cn(
            'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full',
            tint,
          )}
        >
          <Icon className={cn('size-4', iconColor)} aria-hidden />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-start gap-3">
            <p className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
              <span className="text-text-primary min-w-0 truncate text-sm font-medium">
                {name ?? log.recipient}
              </span>
              {name != null && (
                <span className="text-text-secondary min-w-0 truncate text-xs">
                  {log.recipient}
                </span>
              )}
            </p>
            <span className="flex shrink-0 items-center gap-1.5">
              {log.is_test && <Chip tone="info">{localize('com_ui_tars_notif_log_test')}</Chip>}
              <span className={cn('text-xs font-medium', TONE_TEXT[status.tone])}>
                {localize(status.labelKey)}
              </span>
            </span>
          </div>
          {showSubject && log.subject != null && log.subject !== '' && (
            <p className="text-text-secondary truncate text-xs" title={log.subject}>
              {log.subject}
            </p>
          )}
          {error != null && error !== '' && (
            <p
              className={cn(
                'text-xs break-words',
                log.status === 'skipped' ? 'text-text-tertiary' : 'text-status-error',
              )}
            >
              {error}
            </p>
          )}
          {hint != null && (
            <p className="text-text-secondary flex items-start gap-1 text-xs">
              <Lightbulb className="mt-px size-3.5 shrink-0" aria-hidden />
              {hint}
            </p>
          )}
          <div className="text-text-tertiary flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs">
            <span className="tabular-nums">{when}</span>
            {facts.length > 0 && (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={detailsId}
                onClick={() => setOpen((current) => !current)}
                className={ACTION_CLASS}
              >
                {localize('com_ui_tars_notif_log_details')}
                <ChevronDown
                  className={cn('size-3.5 transition-transform', open && 'rotate-180')}
                  aria-hidden
                />
              </button>
            )}
            {onOpen != null && (
              <button type="button" onClick={onOpen} className={ACTION_CLASS}>
                {localize('com_ui_tars_notif_log_open')}
              </button>
            )}
          </div>
          {open && facts.length > 0 && (
            <dl
              id={detailsId}
              className="bg-surface-secondary mt-1.5 grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded-lg px-3 py-2 text-xs"
            >
              {facts.map((fact) => (
                <div key={fact.key} className="contents">
                  <dt className="text-text-tertiary truncate">{localize(fact.labelKey)}</dt>
                  <dd className="text-text-secondary break-all">{fact.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </li>
  );
}
