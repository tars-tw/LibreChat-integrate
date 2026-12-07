import { Chip } from '@librechat/client';
import { CircleCheck, CircleX } from 'lucide-react';
import { isMcpLogSuccess } from './logs';
import { useLocalize } from '~/hooks';

/** How an MCP call ended, as a chip: 成功 or 失敗. */
export default function McpLogStatus({ status }: { status: string }) {
  const localize = useLocalize();
  const ok = isMcpLogSuccess({ status });
  const Icon = ok ? CircleCheck : CircleX;
  return (
    <Chip
      tone={ok ? 'success' : 'error'}
      title={status}
      leading={<Icon className="size-3.5" aria-hidden="true" />}
    >
      {localize(ok ? 'com_ui_tars_mcp_logs_status_success' : 'com_ui_tars_mcp_logs_status_error')}
    </Chip>
  );
}
