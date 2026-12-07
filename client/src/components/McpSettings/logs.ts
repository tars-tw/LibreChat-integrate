import type { TTarsMcpLog } from 'librechat-data-provider';
import type { LocalizeFunction } from '~/common';

/** pwc_tars logs a call that carried no user under this id. */
export const ANONYMOUS_MCP_USER = 'anonymous';

/** pwc_tars writes `success` or `error`; anything but `success` reads as a failure. */
export const MCP_LOG_SUCCESS = 'success';

export type McpLogStatusFilter = 'all' | 'success' | 'error';

export const MCP_LOG_STATUS_FILTERS: readonly McpLogStatusFilter[] = ['all', 'success', 'error'];

/** The value the server and user filters hold while they narrow nothing; `Dropdown` shows no
 *  label for an empty value, so it is not `''`. */
export const ALL_OPTION = '__all__';

export const isMcpLogSuccess = (log: Pick<TTarsMcpLog, 'status'>): boolean =>
  log.status === MCP_LOG_SUCCESS;

export const matchesMcpLogStatus = (
  log: Pick<TTarsMcpLog, 'status'>,
  filter: McpLogStatusFilter,
): boolean => filter === 'all' || (filter === 'success') === isMcpLogSuccess(log);

/** Who made an MCP call: 顯示名稱（帳號）, the account alone, or why no name is known. */
export function logUserLabel(
  log: Pick<TTarsMcpLog, 'sys_user_id' | 'user'>,
  localize: LocalizeFunction,
): string {
  const { user } = log;
  if (user != null) {
    const name = user.display_name?.trim() ?? '';
    return name === '' || name === user.username
      ? user.username
      : localize('com_ui_tars_mcp_logs_user_label', { 0: name, 1: user.username });
  }
  return localize(
    log.sys_user_id === ANONYMOUS_MCP_USER
      ? 'com_ui_tars_mcp_logs_user_anonymous'
      : 'com_ui_tars_mcp_logs_user_unknown',
  );
}

/**
 * The server a call went to. While the server list is still loading the id stands in;
 * once it is loaded an id it does not hold names a server deleted since.
 */
export function logServerLabel(
  serverId: string,
  serverNames: Map<string, string> | null,
  localize: LocalizeFunction,
): string {
  if (serverNames == null) {
    return serverId;
  }
  return serverNames.get(serverId) ?? localize('com_ui_tars_mcp_logs_server_deleted');
}

/** A duration as people read it: milliseconds under a second, then seconds, then minutes. */
export function formatDuration(ms: number | null | undefined, localize: LocalizeFunction): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) {
    return '';
  }
  if (ms < 1000) {
    return localize('com_ui_tars_mcp_logs_duration_ms', { 0: Math.round(ms) });
  }
  if (ms < 60_000) {
    const seconds = ms / 1000;
    return localize('com_ui_tars_mcp_logs_duration_s', {
      0: seconds < 10 ? seconds.toFixed(1) : Math.round(seconds),
    });
  }
  const totalSeconds = Math.round(ms / 1000);
  return localize('com_ui_tars_mcp_logs_duration_min', {
    0: Math.floor(totalSeconds / 60),
    1: totalSeconds % 60,
  });
}

/** A recorded input or output as readable text: JSON indented, a string that holds JSON too. */
export function prettyValue(value: unknown): string {
  if (value == null || value === '') {
    return '';
  }
  if (typeof value === 'string') {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  return JSON.stringify(value, null, 2);
}

/** Distinct `{ value, label }` options, sorted by label, for a filter over the listed calls. */
export function distinctOptions<T>(
  rows: T[],
  valueOf: (row: T) => string,
  labelOf: (row: T) => string,
  locale: string,
): { value: string; label: string }[] {
  const labels = new Map<string, string>();
  for (const row of rows) {
    const value = valueOf(row);
    if (!labels.has(value)) {
      labels.set(value, labelOf(row));
    }
  }
  return [...labels]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
}
