import { Alert } from '@librechat/client';
import { CopyButton } from '@librechat/chat/components';
import { Info, Clock, LogIn, LogOut } from 'lucide-react';
import type { TTarsMcpLog } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import { Block, Field, Fields } from '~/components/Admin/Tars/Operations/Detail';
import { useCopyFeedback } from '~/components/Admin/Tars/Audit/Trace/copy';
import { formatDateTime } from '~/components/Admin/Tars/Users/helpers';
import { formatDuration, prettyValue } from './logs';
import McpLogStatus from './McpLogStatus';
import { useLocalize } from '~/hooks';

/** One recorded payload with a copy button; `—` when pwc_tars kept nothing. */
function Payload({
  icon,
  tint,
  title,
  value,
}: {
  icon: LucideIcon;
  tint: string;
  title: string;
  value: unknown;
}) {
  const localize = useLocalize();
  const { isCopied, copyText } = useCopyFeedback();
  const text = prettyValue(value);
  return (
    <Block icon={icon} tint={tint} title={title}>
      <div className="border-border-light overflow-hidden rounded-lg border">
        <div className="bg-surface-secondary border-border-light flex items-center justify-end border-b px-2 py-1">
          <CopyButton
            isCopied={isCopied}
            disabled={text === ''}
            onClick={() => copyText(text)}
            label={localize('com_ui_copy')}
            className="ml-0 text-xs font-medium"
          />
        </div>
        <pre className="data-table-scroll text-text-primary max-h-80 overflow-auto p-3 text-xs break-all whitespace-pre-wrap">
          {text === '' ? '—' : text}
        </pre>
      </div>
    </Block>
  );
}

/**
 * Everything pwc_tars recorded about one MCP call: who ran which tool on which server and
 * how it ended, then what the tool was given and what it returned.
 */
export default function McpLogDetail({
  log,
  userLabel,
  serverLabel,
  locale,
}: {
  log: TTarsMcpLog;
  userLabel: string;
  serverLabel: string;
  locale: string;
}) {
  const localize = useLocalize();
  const startedAt = log.start_time ?? log.created_at;
  const field = (key: Parameters<typeof localize>[0], value: string, mono?: boolean) => (
    <Field label={localize(key)} value={value} mono={mono} />
  );

  return (
    <div className="@container space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <McpLogStatus status={log.status} />
        <span className="text-text-secondary ml-auto flex items-center gap-1.5 text-sm tabular-nums">
          <Clock className="size-4" aria-hidden />
          {formatDateTime(startedAt, locale)}
        </span>
      </div>

      {log.error_message != null && log.error_message !== '' && (
        <Alert variant="error">
          <span className="font-medium">{localize('com_ui_tars_mcp_logs_detail_error')}</span>
          <span className="block break-words whitespace-pre-wrap">{log.error_message}</span>
        </Alert>
      )}

      <Block
        icon={Info}
        tint="bg-series-2/15 text-series-2"
        title={localize('com_ui_tars_mcp_logs_detail_basic')}
      >
        <Fields>
          {field('com_ui_tars_mcp_logs_user', userLabel)}
          {field('com_ui_tars_mcp_logs_server', serverLabel)}
          {field('com_ui_tars_mcp_logs_tool', log.tool_name, true)}
          {field('com_ui_tars_mcp_logs_duration', formatDuration(log.duration_ms, localize))}
          {field('com_ui_tars_mcp_logs_detail_start', formatDateTime(startedAt, locale))}
          {field('com_ui_tars_mcp_logs_detail_end', formatDateTime(log.end_time, locale))}
          {field('com_ui_tars_mcp_logs_detail_user_id', log.sys_user_id, true)}
          {field('com_ui_tars_mcp_logs_detail_conversation', log.conversation_id ?? '', true)}
          {field('com_ui_tars_mcp_logs_detail_message', log.message_id ?? '', true)}
        </Fields>
      </Block>

      <Payload
        icon={LogIn}
        tint="bg-series-3/15 text-series-3"
        title={localize('com_ui_tars_mcp_logs_detail_input')}
        value={log.input_params}
      />
      <Payload
        icon={LogOut}
        tint="bg-series-8/15 text-series-8"
        title={localize('com_ui_tars_mcp_logs_detail_output')}
        value={log.output_result}
      />
    </div>
  );
}
