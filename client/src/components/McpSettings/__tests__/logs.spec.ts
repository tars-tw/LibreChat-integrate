import type { LocalizeFunction } from '~/common';
import {
  prettyValue,
  logUserLabel,
  formatDuration,
  logServerLabel,
  distinctOptions,
  matchesMcpLogStatus,
} from '../logs';

const localize = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key}:${Object.values(values).join('|')}` : key) as LocalizeFunction;

describe('MCP log helpers', () => {
  it('names the caller by display name and account, or says why it cannot', () => {
    expect(
      logUserLabel(
        { sys_user_id: 'u1', user: { username: 'milk', display_name: 'Milk Wu' } },
        localize,
      ),
    ).toBe('com_ui_tars_mcp_logs_user_label:Milk Wu|milk');
    expect(
      logUserLabel({ sys_user_id: 'u2', user: { username: 'tars', display_name: null } }, localize),
    ).toBe('tars');
    expect(
      logUserLabel({ sys_user_id: 'u3', user: { username: 'amy', display_name: 'amy' } }, localize),
    ).toBe('amy');
    expect(logUserLabel({ sys_user_id: 'anonymous', user: null }, localize)).toBe(
      'com_ui_tars_mcp_logs_user_anonymous',
    );
    expect(logUserLabel({ sys_user_id: '1', user: null }, localize)).toBe(
      'com_ui_tars_mcp_logs_user_unknown',
    );
  });

  it('reads a server the loaded list lacks as deleted, but not before the list loads', () => {
    const names = new Map([['s1', 'Redmine']]);
    expect(logServerLabel('s1', names, localize)).toBe('Redmine');
    expect(logServerLabel('gone', names, localize)).toBe('com_ui_tars_mcp_logs_server_deleted');
    expect(logServerLabel('gone', null, localize)).toBe('gone');
  });

  it('writes durations in the unit people read them in', () => {
    expect(formatDuration(425, localize)).toBe('com_ui_tars_mcp_logs_duration_ms:425');
    expect(formatDuration(1234, localize)).toBe('com_ui_tars_mcp_logs_duration_s:1.2');
    expect(formatDuration(32_817, localize)).toBe('com_ui_tars_mcp_logs_duration_s:33');
    expect(formatDuration(65_400, localize)).toBe('com_ui_tars_mcp_logs_duration_min:1|5');
    expect(formatDuration(null, localize)).toBe('');
  });

  it('treats anything but success as a failure', () => {
    expect(matchesMcpLogStatus({ status: 'success' }, 'success')).toBe(true);
    expect(matchesMcpLogStatus({ status: 'error' }, 'error')).toBe(true);
    expect(matchesMcpLogStatus({ status: 'timeout' }, 'error')).toBe(true);
    expect(matchesMcpLogStatus({ status: 'error' }, 'success')).toBe(false);
    expect(matchesMcpLogStatus({ status: 'error' }, 'all')).toBe(true);
  });

  it('indents recorded JSON, including JSON kept as a string', () => {
    expect(prettyValue({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(prettyValue('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyValue('plain text')).toBe('plain text');
    expect(prettyValue(null)).toBe('');
  });

  it('lists each value once, sorted by label', () => {
    const rows = [
      { id: 'b', name: 'Beta' },
      { id: 'a', name: 'Alpha' },
      { id: 'b', name: 'Beta again' },
    ];
    expect(
      distinctOptions(
        rows,
        (row) => row.id,
        (row) => row.name,
        'en',
      ),
    ).toEqual([
      { value: 'a', label: 'Alpha' },
      { value: 'b', label: 'Beta' },
    ]);
  });
});
