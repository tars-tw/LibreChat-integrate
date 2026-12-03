import { Chip, Alert } from '@librechat/client';
import { Info, Clock, Globe, ArrowRight, GitCompare } from 'lucide-react';
import type { TTarsJsonField, TTarsActionLog, TTarsActionLogModule } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { statusLook, prettyJson, moduleLabel, hasJsonValue } from './helpers';
import { useTarsOperationLogDetailQuery } from '~/data-provider';
import { formatDateTime } from '../Users/helpers';
import ActionBadge from './ActionBadge';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** A recorded outcome as a chip: success, failure, or the raw value pwc_tars sent. */
export function StatusChip({ status }: { status: string | null | undefined }) {
  const localize = useLocalize();
  const { tone, labelKey } = statusLook(status);
  return <Chip tone={tone}>{labelKey != null ? localize(labelKey) : (status ?? '—')}</Chip>;
}

/** One group of fields under a tinted heading. */
export function Block({
  icon: Icon,
  tint,
  title,
  children,
}: {
  icon: LucideIcon;
  tint: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="space-y-3">
      <h3 className="text-text-primary flex items-center gap-2 text-sm font-semibold">
        <span
          aria-hidden="true"
          className={cn('flex size-6 items-center justify-center rounded-md', tint)}
        >
          <Icon className="size-3.5" />
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * One labelled value as a row of a property table: the label on its own shaded
 * column, the value beside it, so the two never read as one line of text. A
 * wide field takes the full row; `—` rather than a blank keeps the table even.
 */
export function Field({
  label,
  value,
  wide,
  mono,
}: {
  label: string;
  value: ReactNode;
  wide?: boolean;
  mono?: boolean;
}) {
  const empty = value == null || value === '';
  return (
    <div
      className={cn(
        'border-border-light grid min-w-0 grid-cols-[7.5rem_minmax(0,1fr)] border-b',
        wide === true && '@3xl:col-span-2',
      )}
    >
      <dt className="bg-surface-secondary text-text-secondary flex items-center px-3 py-2.5 text-xs font-medium">
        {label}
      </dt>
      <dd
        className={cn(
          'flex min-w-0 items-center px-3 py-2.5 text-sm break-all',
          empty ? 'text-text-tertiary' : 'text-text-primary',
          mono === true && 'font-mono text-xs',
        )}
      >
        {empty ? '—' : value}
      </dd>
    </div>
  );
}

/** A property table: bordered, its last row's rule hidden under the frame. */
export function Fields({ children }: { children: ReactNode }) {
  return (
    <div className="border-border-light overflow-hidden rounded-lg border">
      <dl className="-mb-px grid @3xl:grid-cols-2">{children}</dl>
    </div>
  );
}

function Json({ label, value }: { label: string; value: TTarsJsonField }) {
  return (
    <div className="border-border-light min-w-0 flex-1 overflow-hidden rounded-lg border">
      <p className="bg-surface-secondary text-text-secondary border-border-light border-b px-3 py-1.5 text-xs font-medium">
        {label}
      </p>
      <pre className="data-table-scroll text-text-primary max-h-72 overflow-auto p-3 text-xs">
        {prettyJson(value)}
      </pre>
    </div>
  );
}

/**
 * Everything pwc_tars recorded about one operation, in reading order: what
 * happened to what, what changed, then the request behind it. The listed row
 * renders at once and `/audit_logs/<id>` is read back behind it, so the panel
 * never blanks while it loads and a row pwc_tars has since purged still shows
 * what the list knew about it.
 */
export default function LogDetail({
  log,
  modules,
  locale,
}: {
  log: TTarsActionLog;
  modules: TTarsActionLogModule[];
  locale: string;
}) {
  const localize = useLocalize();
  const { data: detail } = useTarsOperationLogDetailQuery(log.id);
  const shown = detail?.id === log.id ? detail : log;
  const field = (
    key: Parameters<typeof localize>[0],
    value: ReactNode,
    wide?: boolean,
    mono?: boolean,
  ) => <Field label={localize(key)} value={value} wide={wide} mono={mono} />;

  return (
    <div className="@container space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <ActionBadge action={shown.action_type} />
        <StatusChip status={shown.status} />
        <span className="text-text-secondary ml-auto flex items-center gap-1.5 text-sm tabular-nums">
          <Clock className="size-4" aria-hidden />
          {formatDateTime(shown.created_at, locale)}
        </span>
      </div>

      {shown.error_message != null && shown.error_message !== '' && (
        <Alert variant="error">
          <span className="font-medium">{localize('com_ui_tars_ops_detail_error')}</span>
          {`：${shown.error_message}`}
        </Alert>
      )}

      <Block
        icon={Info}
        tint="bg-series-2/15 text-series-2"
        title={localize('com_ui_tars_ops_detail_basic')}
      >
        <Fields>
          {field('com_ui_tars_audit_col_user', shown.username)}
          {field('com_ui_tars_ops_detail_email', shown.user_email)}
          {field(
            'com_ui_tars_ops_col_module',
            shown.module ? <Chip tone="neutral">{moduleLabel(shown.module, modules)}</Chip> : null,
          )}
          {field('com_ui_tars_ops_detail_target_type', shown.target_type, false, true)}
          {field('com_ui_tars_ops_detail_target_name', shown.target_name)}
          {field('com_ui_tars_ops_detail_target_id', shown.target_id, false, true)}
          {field('com_ui_tars_ops_detail_description', shown.description, true)}
        </Fields>
      </Block>

      {(hasJsonValue(shown.before_data) || hasJsonValue(shown.after_data)) && (
        <Block
          icon={GitCompare}
          tint="bg-series-3/15 text-series-3"
          title={localize('com_ui_tars_ops_detail_changes')}
        >
          <div className="flex flex-col items-stretch gap-2 @3xl:flex-row @3xl:items-stretch">
            <Json label={localize('com_ui_tars_ops_detail_before')} value={shown.before_data} />
            <ArrowRight
              className="text-text-secondary mx-auto size-4 shrink-0 rotate-90 self-center @3xl:rotate-0"
              aria-hidden
            />
            <Json label={localize('com_ui_tars_ops_detail_after')} value={shown.after_data} />
          </div>
        </Block>
      )}

      <Block
        icon={Globe}
        tint="bg-series-8/15 text-series-8"
        title={localize('com_ui_tars_ops_detail_request')}
      >
        <Fields>
          {field(
            'com_ui_tars_ops_detail_http_method',
            shown.http_method ? <Chip tone="neutral">{shown.http_method}</Chip> : null,
          )}
          {field('com_ui_tars_audit_col_ip', shown.ip_address, false, true)}
          {field('com_ui_tars_ops_detail_api_endpoint', shown.api_endpoint, true, true)}
          {field('com_ui_tars_ops_detail_page_url', shown.page_url, true, true)}
          {field('com_ui_tars_ops_detail_trace_id', shown.trace_id, true, true)}
          {field('com_ui_tars_ops_detail_user_agent', shown.user_agent, true, true)}
        </Fields>
      </Block>

      {hasJsonValue(shown.extra) && (
        <Json label={localize('com_ui_tars_ops_detail_extra')} value={shown.extra} />
      )}
    </div>
  );
}
