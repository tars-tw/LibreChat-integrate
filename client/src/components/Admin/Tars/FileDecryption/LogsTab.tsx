import { useEffect, useState } from 'react';
import { Button, Chip, Dropdown, Input, Spinner } from '@librechat/client';
import { ChevronLeft, ChevronRight, Filter, Inbox, RefreshCw } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import { useTarsFileDecryptionLogsQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';

const STATUS_LABEL_KEYS: Record<string, TranslationKeys> = {
  decrypted: 'com_ui_tars_decrypt_log_status_decrypted',
  passthrough: 'com_ui_tars_decrypt_log_status_passthrough',
  failed: 'com_ui_tars_decrypt_log_status_failed',
  fallback_original: 'com_ui_tars_decrypt_log_status_fallback',
  skipped: 'com_ui_tars_decrypt_log_status_skipped',
};

/** Maps pwc_tars, LibreChat, and Langflow decryption channels to localized display labels. */
const CHANNEL_LABEL_KEYS: Record<string, TranslationKeys> = {
  librechat_chat: 'com_ui_tars_decrypt_channel_chat',
  librechat_image: 'com_ui_tars_decrypt_channel_image',
  librechat_avatar: 'com_ui_tars_decrypt_channel_avatar',
  librechat_stt: 'com_ui_tars_decrypt_channel_stt',
  librechat_skill: 'com_ui_tars_decrypt_channel_skill',
  librechat_convo_import: 'com_ui_tars_decrypt_channel_convo',
  librechat_mcp_output: 'com_ui_tars_decrypt_channel_mcp_output',
  tars_document_parse: 'com_ui_tars_decrypt_channel_document_parse',
  tars_remote_spreadsheet: 'com_ui_tars_decrypt_channel_spreadsheet',
  tars_mcp_file_input: 'com_ui_tars_decrypt_channel_mcp_input',
  kb_upload: 'com_ui_tars_decrypt_channel_kb_upload',
  kb_create: 'com_ui_tars_decrypt_channel_kb_create',
  kb_read: 'com_ui_tars_decrypt_channel_kb_read',
  file_server_import: 'com_ui_tars_decrypt_channel_fs_import',
  file_server_refresh: 'com_ui_tars_decrypt_channel_fs_refresh',
  file_server_rebuild: 'com_ui_tars_decrypt_channel_fs_rebuild',
  file_server_schedule: 'com_ui_tars_decrypt_channel_fs_schedule',
  tars_chat: 'com_ui_tars_decrypt_channel_tars_chat',
  tars_memory: 'com_ui_tars_decrypt_channel_tars_memory',
  tars_stt: 'com_ui_tars_decrypt_channel_tars_stt',
  workflow_upload: 'com_ui_tars_decrypt_channel_workflow_upload',
  workflow_stage: 'com_ui_tars_decrypt_channel_workflow_stage',
  workflow_folder: 'com_ui_tars_decrypt_channel_workflow_folder',
  workflow_component: 'com_ui_tars_decrypt_channel_workflow_component',
  admin_bulk_import: 'com_ui_tars_decrypt_channel_users_import',
  admin_sqlite: 'com_ui_tars_decrypt_channel_sqlite',
  admin_logo: 'com_ui_tars_decrypt_channel_logo',
  admin_avatar: 'com_ui_tars_decrypt_channel_admin_avatar',
  admin_template: 'com_ui_tars_decrypt_channel_template',
  admin_ticket: 'com_ui_tars_decrypt_channel_ticket',
  admin_course: 'com_ui_tars_decrypt_channel_course',
  admin_finetune: 'com_ui_tars_decrypt_channel_finetune',
  admin_test: 'com_ui_tars_decrypt_channel_test',
};

function formatBytes(bytes: number): string {
  if (!bytes) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function statusTone(status: string): 'success' | 'error' | 'warning' | 'neutral' {
  if (status === 'decrypted') {
    return 'success';
  }
  if (status === 'failed') {
    return 'error';
  }
  if (status === 'fallback_original') {
    return 'warning';
  }
  return 'neutral';
}

/** Sentinel for the "All statuses" filter option so Dropdown renders its label instead of blank. */
const ALL_STATUS = 'all';

export default function LogsTab() {
  const localize = useLocalize();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState(ALL_STATUS);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const { data, isLoading, isError, refetch, isFetching } = useTarsFileDecryptionLogsQuery({
    page,
    page_size: 20,
    status: status === ALL_STATUS ? undefined : status,
    search: debouncedSearch || undefined,
  });

  const formatStatusLabel = (raw: string): string => {
    const key = STATUS_LABEL_KEYS[raw];
    return key ? localize(key) : raw;
  };

  const formatChannel = (channel: string | null | undefined): string => {
    const safeChannel = channel ?? '';
    const key = CHANNEL_LABEL_KEYS[safeChannel];
    if (key) {
      return localize(key);
    }
    if (safeChannel.startsWith('admin_')) {
      return localize('com_ui_tars_decrypt_channel_admin');
    }
    return safeChannel || '—';
  };

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / 20));
  const statusOptions = [
    { value: ALL_STATUS, label: localize('com_ui_tars_decrypt_log_all_statuses') },
    { value: 'decrypted', label: localize('com_ui_tars_decrypt_log_status_decrypted') },
    { value: 'passthrough', label: localize('com_ui_tars_decrypt_log_status_passthrough') },
    { value: 'failed', label: localize('com_ui_tars_decrypt_log_status_failed') },
    { value: 'fallback_original', label: localize('com_ui_tars_decrypt_log_status_fallback') },
  ];

  return (
    <div className="space-y-4">
      <section className="border-border-light flex flex-wrap items-center gap-2.5 rounded-xl border px-4 py-3">
        <span className="text-text-primary flex items-center gap-1.5 text-sm font-medium">
          <Filter className="text-text-secondary size-4" aria-hidden="true" />
          {localize('com_ui_tars_audit_filters')}
        </span>
        <div className="w-64 max-w-full">
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={localize('com_ui_tars_decrypt_log_search')}
          />
        </div>
        <Dropdown
          variant="field"
          sameWidth
          value={status}
          onChange={(val) => {
            setStatus(val);
            setPage(1);
          }}
          options={statusOptions}
          className="w-56"
        />
        <div className="ms-auto">
          <Button size="sm" variant="outline" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw
              className={`size-4 ${isFetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {localize('com_ui_refresh')}
          </Button>
        </div>
      </section>

      {isLoading && (
        <div className="flex h-36 items-center justify-center">
          <Spinner />
        </div>
      )}

      {!isLoading && isError && (
        <div className="border-border-light flex flex-col items-center justify-center gap-3 rounded-lg border py-12 text-center">
          <p className="text-text-secondary text-sm">
            {localize('com_ui_tars_decrypt_logs_load_failed')}
          </p>
          <Button size="sm" variant="outline" onClick={() => refetch()}>
            {localize('com_ui_refresh')}
          </Button>
        </div>
      )}

      {!isLoading && !isError && items.length === 0 && (
        <div className="border-border-light flex flex-col items-center justify-center gap-2 rounded-lg border py-12 text-center">
          <Inbox className="text-text-tertiary size-6" aria-hidden="true" />
          <p className="text-text-secondary text-sm">
            {localize('com_ui_tars_decrypt_logs_empty')}
          </p>
        </div>
      )}

      {!isLoading && !isError && items.length > 0 && (
        <>
          <div className="data-table-scroll border-border-light max-h-[70vh] overflow-auto rounded-lg border">
            <table className="w-full min-w-[56rem] text-left text-sm">
              <thead className="bg-surface-secondary text-text-secondary border-border-light sticky top-0 z-10 border-b text-xs">
                <tr>
                  <th className="px-3 py-2.5 font-medium">
                    {localize('com_ui_tars_decrypt_log_time')}
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    {localize('com_ui_tars_decrypt_log_channel')}
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    {localize('com_ui_tars_decrypt_log_user')}
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    {localize('com_ui_tars_decrypt_log_file')}
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    {localize('com_ui_tars_decrypt_log_status')}
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    {localize('com_ui_tars_decrypt_log_size')}
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    {localize('com_ui_tars_decrypt_log_duration')}
                  </th>
                  <th className="px-3 py-2.5 font-medium">
                    {localize('com_ui_tars_decrypt_log_error')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr
                    key={row.id}
                    className="border-border-light hover:bg-surface-tertiary border-t transition-colors"
                  >
                    <td className="text-text-secondary px-3 py-2.5 text-xs whitespace-nowrap tabular-nums">
                      {row.created_at ? new Date(row.created_at).toLocaleString() : '—'}
                    </td>
                    <td
                      className="text-text-secondary px-3 py-2.5 text-xs whitespace-nowrap"
                      title={row.source_channel}
                    >
                      {formatChannel(row.source_channel)}
                    </td>
                    <td className="text-text-primary px-3 py-2.5 font-mono text-xs">
                      {row.resolved_user_id || '—'}
                    </td>
                    <td
                      className="text-text-primary max-w-[14rem] truncate px-3 py-2.5 text-xs"
                      title={row.filename}
                    >
                      {row.filename}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5" title={row.status}>
                        <Chip tone={statusTone(row.status)}>{formatStatusLabel(row.status)}</Chip>
                        {row.http_status != null && (
                          <span className="bg-surface-secondary text-text-secondary text-2xs rounded px-1.5 py-0.5 font-mono tabular-nums">
                            {row.http_status}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="text-text-secondary px-3 py-2.5 text-xs whitespace-nowrap tabular-nums">
                      {`${formatBytes(row.input_bytes)} → ${formatBytes(row.output_bytes)}`}
                    </td>
                    <td className="text-text-secondary px-3 py-2.5 text-xs whitespace-nowrap tabular-nums">
                      {`${row.duration_ms} ms`}
                    </td>
                    <td
                      className="text-text-secondary max-w-[16rem] truncate px-3 py-2.5 text-xs"
                      title={row.error_summary ?? ''}
                    >
                      {row.error_summary || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <footer className="text-text-secondary flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="tabular-nums">
              {localize('com_ui_tars_decrypt_log_total', { total })}
            </span>
            <nav className="flex items-center gap-2">
              <span className="tabular-nums">{`${page} / ${pageCount}`}</span>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                aria-label={localize('com_ui_tars_users_prev_page')}
                title={localize('com_ui_tars_users_prev_page')}
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                disabled={page >= pageCount}
                onClick={() => setPage((p) => p + 1)}
                aria-label={localize('com_ui_tars_users_next_page')}
                title={localize('com_ui_tars_users_next_page')}
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </nav>
          </footer>
        </>
      )}
    </div>
  );
}
