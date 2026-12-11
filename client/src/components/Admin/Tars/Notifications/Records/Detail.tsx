import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCcw, ChevronDown } from 'lucide-react';
import {
  Chip,
  Alert,
  Button,
  Spinner,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  useToastContext,
} from '@librechat/client';
import type { TTarsNotificationDispatchDetail } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import {
  useTarsNotificationEventsQuery,
  useTarsNotificationDispatchQuery,
  useResendTarsNotificationMutation,
} from '~/data-provider';
import { sourceText, payloadRows, dispatchState } from './helpers';
import { formatDateTime } from '../../Users/helpers';
import { payloadTone } from '../Rules/form';
import { errorMessage } from '../helpers';
import LoadFailed from '../LoadFailed';
import Sheet from '../../Audit/Sheet';
import { useLocalize } from '~/hooks';
import Delivery from './Delivery';
import { cn } from '~/utils';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-text-secondary text-sm">{label}</dt>
      <dd className="text-text-primary min-w-0 text-sm break-words">{children}</dd>
    </div>
  );
}

/** The values the notification was rendered from, as the template's variables name them. */
function Payload({ detail }: { detail: TTarsNotificationDispatchDetail }) {
  const localize = useLocalize();
  const [open, setOpen] = useState(false);
  const rows = payloadRows(detail.payload);
  if (rows.length === 0) {
    return null;
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button variant="quiet" size="sm" className="-ml-2">
          <ChevronDown
            className={cn('icon-sm mr-1 transition-transform', open && 'rotate-180')}
            aria-hidden
          />
          {localize('com_ui_tars_notif_record_payload')}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2">
        <dl className="border-border-light grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-lg border p-3 text-xs">
          {rows.map((row) => (
            <div key={row.key} className="contents">
              <dt className="text-text-tertiary truncate font-mono">{row.key}</dt>
              <dd className="text-text-secondary break-words">{row.value}</dd>
            </div>
          ))}
        </dl>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Body({ detail }: { detail: TTarsNotificationDispatchDetail }) {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const { showToast } = useToastContext();
  const resend = useResendTarsNotificationMutation();
  const events = useTarsNotificationEventsQuery();
  const [picked, setPicked] = useState<string[]>([]);
  const state = dispatchState(detail);
  const failed = useMemo(() => detail.logs.filter((log) => log.status === 'failed'), [detail.logs]);
  const source = sourceText(detail);
  const knowledgeBase = detail.payload.knowledge_base_name;
  const statusLabel = detail.payload.status_label;
  const outcomeLabel =
    typeof statusLabel === 'string' && statusLabel !== ''
      ? statusLabel
      : (events.data
          ?.find((event) => event.code === detail.event_code)
          ?.outcomes.find((option) => option.value === detail.outcome)?.label ?? detail.outcome);

  const sendAgain = (logIds?: string[]) =>
    resend.mutate(
      { id: detail.id, logIds },
      {
        onSuccess: (reply) => {
          setPicked([]);
          showToast({
            message: localize('com_ui_tars_notif_resent', { 0: String(reply.data?.count ?? 0) }),
            status: 'success',
          });
        },
        onError: (error) =>
          showToast({
            message: errorMessage(error) ?? localize('com_ui_tars_admin_error'),
            status: 'error',
          }),
      },
    );

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-4 gap-y-2">
        <Field label={localize('com_ui_tars_notif_record_status')}>
          <span className="flex flex-wrap items-center gap-2">
            <Chip tone={state.tone}>{localize(state.labelKey)}</Chip>
            <span className="text-text-secondary text-xs">
              {localize('com_ui_tars_notif_record_counts', {
                0: String(detail.sent_count),
                1: String(detail.failed_count),
              })}
            </span>
          </span>
        </Field>
        {detail.outcome != null && (
          <Field label={localize('com_ui_tars_notif_record_outcome')}>
            <Chip tone={payloadTone(detail.payload, detail.outcome)}>{outcomeLabel}</Chip>
          </Field>
        )}
        {detail.status_message != null && detail.status_message !== '' && (
          <Field label={localize('com_ui_tars_notif_record_note')}>{detail.status_message}</Field>
        )}
        {typeof knowledgeBase === 'string' && knowledgeBase !== '' && (
          <Field label={localize('com_ui_tars_notif_rule_kb')}>{knowledgeBase}</Field>
        )}
        {source !== '' && (
          <Field label={localize('com_ui_tars_notif_record_source')}>{source}</Field>
        )}
        <Field label={localize('com_ui_tars_notif_record_created')}>
          {formatDateTime(detail.created_at, i18n.language)}
        </Field>
        {detail.wait_until != null && detail.status === 'waiting' && (
          <Field label={localize('com_ui_tars_notif_record_wait_until')}>
            {formatDateTime(detail.wait_until, i18n.language)}
          </Field>
        )}
        {detail.completed_at != null && (
          <Field label={localize('com_ui_tars_notif_record_completed')}>
            {formatDateTime(detail.completed_at, i18n.language)}
          </Field>
        )}
        <Field label={localize('com_ui_tars_notif_record_rules')}>
          {detail.rules.length === 0
            ? '—'
            : detail.rules
                .map((rule) =>
                  rule.missing || rule.name == null
                    ? localize('com_ui_tars_notif_record_rule_deleted')
                    : rule.name,
                )
                .join('、')}
        </Field>
      </dl>

      <section aria-labelledby="tars-notif-record-deliveries" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="tars-notif-record-deliveries" className="text-text-primary text-sm font-semibold">
            {localize('com_ui_tars_notif_record_deliveries', { 0: String(detail.logs.length) })}
          </h3>
          {failed.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {picked.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={resend.isLoading}
                  onClick={() => sendAgain(picked)}
                >
                  {localize('com_ui_tars_notif_resend_picked', { 0: String(picked.length) })}
                </Button>
              )}
              <Button
                variant="submit"
                size="sm"
                disabled={resend.isLoading}
                onClick={() => sendAgain()}
              >
                {resend.isLoading ? (
                  <Spinner className="icon-sm mr-1" />
                ) : (
                  <RotateCcw className="icon-sm mr-1" aria-hidden />
                )}
                {localize('com_ui_tars_notif_resend_failed', { 0: String(failed.length) })}
              </Button>
            </div>
          )}
        </div>
        {failed.length > 0 && (
          <p className="text-text-secondary text-xs">{localize('com_ui_tars_notif_resend_hint')}</p>
        )}
        {detail.logs.length === 0 ? (
          <p className="border-border-medium text-text-secondary rounded-lg border border-dashed px-4 py-6 text-center text-sm">
            {localize(
              detail.status === 'waiting'
                ? 'com_ui_tars_notif_record_no_logs_waiting'
                : 'com_ui_tars_notif_record_no_logs',
            )}
          </p>
        ) : (
          <ul className="space-y-2">
            {detail.logs.map((log) => (
              <Delivery
                key={log.id}
                log={log}
                selected={picked.includes(log.id)}
                onSelect={
                  log.status === 'failed'
                    ? (checked) =>
                        setPicked((current) =>
                          checked
                            ? [...current.filter((id) => id !== log.id), log.id]
                            : current.filter((id) => id !== log.id),
                        )
                    : undefined
                }
              />
            ))}
          </ul>
        )}
      </section>

      <Payload detail={detail} />
    </div>
  );
}

/** One notification in a side panel: how it ended, who it reached, and a way to resend. */
export default function DispatchSheet({
  dispatchId,
  onClose,
}: {
  dispatchId: string;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const detail = useTarsNotificationDispatchQuery(dispatchId);

  return (
    <Sheet
      title={detail.data?.title ?? localize('com_ui_tars_notif_record_title')}
      meta={detail.data?.event_name ?? undefined}
      scrollKey={dispatchId}
      onClose={onClose}
    >
      {detail.isError && <LoadFailed onRetry={() => void detail.refetch()} />}
      {detail.isLoading && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}
      {detail.data != null && <Body key={detail.data.id} detail={detail.data} />}
      {detail.data != null && detail.data.status === 'waiting' && (
        <Alert variant="info" role="note" className="mt-4">
          {localize('com_ui_tars_notif_record_waiting_note')}
        </Alert>
      )}
    </Sheet>
  );
}
