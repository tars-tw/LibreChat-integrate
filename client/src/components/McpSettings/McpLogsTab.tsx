import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, RefreshCw } from 'lucide-react';
import { Input, Radio, Button, Spinner, Dropdown } from '@librechat/client';
import type { TTarsMcpLog } from 'librechat-data-provider';
import type { McpLogStatusFilter } from './logs';
import {
  ALL_OPTION,
  logUserLabel,
  formatDuration,
  logServerLabel,
  distinctOptions,
  ANONYMOUS_MCP_USER,
  matchesMcpLogStatus,
  MCP_LOG_STATUS_FILTERS,
} from './logs';
import { relativeTime, shortDateTime } from '~/components/Admin/Tars/Audit/helpers';
import { useTarsMcpServersQuery, useTarsMcpLogsQuery } from '~/data-provider';
import { formatDateTime } from '~/components/Admin/Tars/Users/helpers';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import McpPaginationControls from './McpPaginationControls';
import { useClientPagination } from './useClientPagination';
import Sheet from '~/components/Admin/Tars/Audit/Sheet';
import McpLogDetail from './McpLogDetail';
import McpLogStatus from './McpLogStatus';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** The newest calls the tab reads; pwc_tars' log route offers no paging past a limit. */
const LOGS_LIMIT = 500;
const SHORT_ID_LENGTH = 8;

/** Ids that name nothing share one label, so the filters add a short id to tell them apart. */
const withShortId = (label: string, id: string) => `${label} · ${id.slice(0, SHORT_ID_LENGTH)}`;

const STATUS_LABEL_KEYS = {
  all: 'com_ui_tars_mcp_logs_status_all',
  success: 'com_ui_tars_mcp_logs_status_success',
  error: 'com_ui_tars_mcp_logs_status_error',
} as const;

/**
 * pwc_tars `mcp_logs`, newest first: when, who, which tool on which server and how it ended,
 * narrowed by a keyword, the outcome, the server and the user. A row opens the call's
 * input and output on a side panel.
 */
export default function McpLogsTab() {
  const localize = useLocalize();
  const { i18n } = useTranslation();
  const locale = i18n.language;
  const dropdownSearch = useTarsDropdownSearch();
  const statusLabelId = useId();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<McpLogStatusFilter>('all');
  const [serverFilter, setServerFilter] = useState(ALL_OPTION);
  const [userFilter, setUserFilter] = useState(ALL_OPTION);
  const [selected, setSelected] = useState<TTarsMcpLog | null>(null);
  const { data: servers } = useTarsMcpServersQuery();
  const {
    data: logs = [],
    isLoading,
    refetch,
    isFetching,
    dataUpdatedAt,
  } = useTarsMcpLogsQuery({ limit: LOGS_LIMIT });

  const serverNames = useMemo(
    () => (servers == null ? null : new Map(servers.map((server) => [server.id, server.name]))),
    [servers],
  );
  const serverLabel = (log: TTarsMcpLog) =>
    logServerLabel(log.mcp_server_id, serverNames, localize);
  const userLabel = (log: TTarsMcpLog) => logUserLabel(log, localize);

  const serverOptions = useMemo(
    () =>
      distinctOptions(
        logs,
        (log) => log.mcp_server_id,
        (log) => {
          const label = logServerLabel(log.mcp_server_id, serverNames, localize);
          return serverNames?.has(log.mcp_server_id) === false
            ? withShortId(label, log.mcp_server_id)
            : label;
        },
        locale,
      ),
    [logs, serverNames, localize, locale],
  );

  const userOptions = useMemo(
    () =>
      distinctOptions(
        logs,
        (log) => log.sys_user_id,
        (log) => {
          const label = logUserLabel(log, localize);
          return log.user == null && log.sys_user_id !== ANONYMOUS_MCP_USER
            ? withShortId(label, log.sys_user_id)
            : label;
        },
        locale,
      ),
    [logs, localize, locale],
  );

  /** Every filter but the outcome, so the outcome switch can count what each choice would show. */
  const narrowedLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (serverFilter !== ALL_OPTION && log.mcp_server_id !== serverFilter) {
        return false;
      }
      if (userFilter !== ALL_OPTION && log.sys_user_id !== userFilter) {
        return false;
      }
      if (!q) {
        return true;
      }
      return [
        log.tool_name,
        logServerLabel(log.mcp_server_id, serverNames, localize),
        log.mcp_server_id,
        logUserLabel(log, localize),
        log.sys_user_id,
        log.error_message,
        log.conversation_id,
      ].some((field) => field != null && field.toLowerCase().includes(q));
    });
  }, [logs, search, serverFilter, userFilter, serverNames, localize]);

  const statusCounts = useMemo(() => {
    const counts: Record<McpLogStatusFilter, number> = { all: 0, success: 0, error: 0 };
    for (const log of narrowedLogs) {
      counts.all += 1;
      counts[matchesMcpLogStatus(log, 'success') ? 'success' : 'error'] += 1;
    }
    return counts;
  }, [narrowedLogs]);

  const filteredLogs = useMemo(
    () => narrowedLogs.filter((log) => matchesMcpLogStatus(log, statusFilter)),
    [narrowedLogs, statusFilter],
  );

  const {
    page: currentPage,
    setPage,
    pageSize,
    setPageSize,
    pageCount,
    pageItems: pageLogs,
  } = useClientPagination(filteredLogs);

  const statusOptions = MCP_LOG_STATUS_FILTERS.map((filter) => ({
    value: filter,
    label: `${localize(STATUS_LABEL_KEYS[filter])} ${statusCounts[filter]}`,
  }));

  const now = new Date(dataUpdatedAt || Date.now());
  const narrowed = search.trim() !== '' || serverFilter !== ALL_OPTION || userFilter !== ALL_OPTION;

  const openLog = (log: TTarsMcpLog) => {
    if (window.getSelection()?.isCollapsed === false) {
      return;
    }
    setSelected(log);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[16rem] flex-1 sm:max-w-md">
          <Search className="icon-sm text-text-secondary pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder={localize('com_ui_tars_mcp_logs_search')}
            aria-label={localize('com_ui_tars_mcp_logs_search')}
            className="pl-9"
          />
        </div>
        <Dropdown
          {...dropdownSearch}
          value={serverFilter}
          onChange={(value) => {
            setServerFilter(value);
            setPage(0);
          }}
          options={[
            { value: ALL_OPTION, label: localize('com_ui_tars_mcp_logs_all_servers') },
            ...serverOptions,
          ]}
          aria-label={localize('com_ui_tars_mcp_logs_server')}
          sizeClasses="min-w-[12rem]"
        />
        <Dropdown
          {...dropdownSearch}
          value={userFilter}
          onChange={(value) => {
            setUserFilter(value);
            setPage(0);
          }}
          options={[
            { value: ALL_OPTION, label: localize('com_ui_tars_mcp_logs_all_users') },
            ...userOptions,
          ]}
          aria-label={localize('com_ui_tars_mcp_logs_user')}
          sizeClasses="min-w-[12rem]"
        />
        {narrowed && (
          <Button
            variant="ghost"
            onClick={() => {
              setSearch('');
              setServerFilter(ALL_OPTION);
              setUserFilter(ALL_OPTION);
              setPage(0);
            }}
          >
            {localize('com_ui_tars_mcp_logs_clear_filters')}
          </Button>
        )}
        <Button
          variant="outline"
          className="ml-auto"
          onClick={() => refetch()}
          disabled={isFetching}
          aria-label={localize('com_ui_refresh')}
          title={localize('com_ui_refresh')}
        >
          <RefreshCw className={cn('icon-sm', isFetching && 'motion-safe:animate-spin')} />
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={statusLabelId} className="sr-only">
          {localize('com_ui_tars_mcp_logs_status')}
        </span>
        <Radio
          options={statusOptions}
          value={statusFilter}
          onChange={(value) => {
            if ((MCP_LOG_STATUS_FILTERS as readonly string[]).includes(value)) {
              setStatusFilter(value as McpLogStatusFilter);
              setPage(0);
            }
          }}
          tone="accent"
          aria-labelledby={statusLabelId}
          wrap
        />
        <p className="text-text-secondary text-xs">
          {localize('com_ui_tars_mcp_logs_latest', { 0: LOGS_LIMIT })}
        </p>
      </div>

      {isLoading && (
        <div className="flex h-40 items-center justify-center">
          <Spinner />
        </div>
      )}
      {!isLoading && logs.length === 0 && (
        <p className="text-text-secondary py-12 text-center text-sm">
          {localize('com_ui_tars_mcp_logs_empty')}
        </p>
      )}
      {!isLoading && logs.length > 0 && filteredLogs.length === 0 && (
        <p className="text-text-secondary py-12 text-center text-sm">
          {localize('com_ui_no_results_found')}
        </p>
      )}
      {!isLoading && filteredLogs.length > 0 && (
        <>
          <div className="border-border-light overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[64rem] table-fixed text-sm">
              <thead className="bg-surface-secondary text-text-secondary text-left">
                <tr>
                  <th className="w-[14%] px-3 py-2 font-medium">
                    {localize('com_ui_tars_mcp_logs_time')}
                  </th>
                  <th className="w-[18%] px-3 py-2 font-medium">
                    {localize('com_ui_tars_mcp_logs_user')}
                  </th>
                  <th className="w-[16%] px-3 py-2 font-medium">
                    {localize('com_ui_tars_mcp_logs_server')}
                  </th>
                  <th className="w-[30%] px-3 py-2 font-medium">
                    {localize('com_ui_tars_mcp_logs_tool')}
                  </th>
                  <th className="w-[11%] px-3 py-2 font-medium">
                    {localize('com_ui_tars_mcp_logs_status')}
                  </th>
                  <th className="w-[11%] px-3 py-2 text-right font-medium">
                    {localize('com_ui_tars_mcp_logs_duration')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {pageLogs.map((log) => {
                  const ago = relativeTime(log.created_at, locale, now.getTime());
                  const server = serverLabel(log);
                  const serverKnown = serverNames == null || serverNames.has(log.mcp_server_id);
                  const hasError = log.error_message != null && log.error_message !== '';
                  return (
                    <tr
                      key={log.id}
                      onClick={() => openLog(log)}
                      className={cn(
                        'border-border-light hover:bg-surface-hover cursor-pointer border-t',
                        selected?.id === log.id && 'bg-accent-primary/5 hover:bg-accent-primary/10',
                      )}
                    >
                      <td className="px-3 py-2 align-top">
                        <time
                          dateTime={log.created_at ?? undefined}
                          title={formatDateTime(log.created_at, locale)}
                          className="text-text-primary block tabular-nums"
                        >
                          {shortDateTime(log.created_at, locale, now) || '—'}
                        </time>
                        {ago !== '' && (
                          <span className="text-text-secondary block text-xs">{ago}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 align-top">
                        <span
                          className={cn(
                            'block truncate',
                            log.user == null ? 'text-text-tertiary' : 'text-text-primary',
                          )}
                          title={log.sys_user_id}
                        >
                          {userLabel(log)}
                        </span>
                      </td>
                      <td className="px-3 py-2 align-top">
                        <span
                          className={cn(
                            'block truncate',
                            serverKnown ? 'text-text-primary' : 'text-text-tertiary',
                          )}
                          title={serverKnown ? server : log.mcp_server_id}
                        >
                          {server}
                        </span>
                      </td>
                      <td className="min-w-0 px-3 py-2 align-top">
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelected(log);
                          }}
                          title={localize('com_ui_tars_mcp_logs_view_detail')}
                          className="focus-visible:ring-ring-primary block w-full min-w-0 rounded-sm text-left focus-visible:ring-2 focus-visible:outline-none"
                        >
                          <span className="text-text-primary block truncate font-mono text-xs font-medium underline-offset-2 hover:underline">
                            {log.tool_name}
                          </span>
                          {hasError && (
                            <span className="text-text-destructive block truncate text-xs">
                              {log.error_message}
                            </span>
                          )}
                        </button>
                      </td>
                      <td className="px-3 py-2 align-top">
                        <McpLogStatus status={log.status} />
                      </td>
                      <td className="text-text-secondary px-3 py-2 text-right align-top tabular-nums">
                        {formatDuration(log.duration_ms, localize) || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <McpPaginationControls
            labelId="tars-mcp-logs-page-size-label"
            page={currentPage}
            pageCount={pageCount}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </>
      )}

      {selected != null && (
        <Sheet
          title={<span className="font-mono">{selected.tool_name}</span>}
          meta={
            <p className="text-text-secondary truncate text-sm">
              {`${serverLabel(selected)} · ${userLabel(selected)}`}
            </p>
          }
          scrollKey={selected.id}
          onClose={() => setSelected(null)}
        >
          <McpLogDetail
            log={selected}
            userLabel={userLabel(selected)}
            serverLabel={serverLabel(selected)}
            locale={locale}
          />
        </Sheet>
      )}
    </div>
  );
}
