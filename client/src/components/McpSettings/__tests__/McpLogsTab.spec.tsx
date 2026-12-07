import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/extend-expect';
import type { TTarsMcpLog, TTarsMcpServer } from 'librechat-data-provider';
import McpLogsTab from '../McpLogsTab';

const servers = [{ id: 's1', name: '員工資料查詢', type: 'custom_api' }] as TTarsMcpServer[];

const logs: TTarsMcpLog[] = [
  {
    id: 'l1',
    sys_user_id: 'u1',
    user: { username: 'milk', display_name: 'Milk Wu' },
    mcp_server_id: 's1',
    tool_name: 'get_user_id',
    status: 'success',
    duration_ms: 425,
    input_params: { user_id: 'u1' },
    output_result: { id: 42 },
    created_at: '2026-12-04T09:16:57.000Z',
  },
  {
    id: 'l2',
    sys_user_id: '1',
    user: null,
    mcp_server_id: 'gone-server',
    tool_name: 'generate_file',
    status: 'error',
    error_message: 'boom',
    duration_ms: 1234,
    created_at: '2026-12-04T08:00:00.000Z',
  },
  {
    id: 'l3',
    sys_user_id: 'anonymous',
    user: null,
    mcp_server_id: 's1',
    tool_name: 'health',
    status: 'success',
    duration_ms: 12,
    created_at: '2026-12-04T07:00:00.000Z',
  },
];

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join('|')}` : key,
}));

jest.mock('react-i18next', () => ({
  ...jest.requireActual('react-i18next'),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: jest.fn() }),
}));

jest.mock('~/data-provider', () => ({
  useTarsMcpServersQuery: () => ({ data: servers }),
  useTarsMcpLogsQuery: () => ({
    data: logs,
    isLoading: false,
    isFetching: false,
    refetch: jest.fn(),
    dataUpdatedAt: Date.parse('2026-12-04T10:00:00.000Z'),
  }),
}));

const rows = () => screen.getAllByRole('row').slice(1);

describe('McpLogsTab', () => {
  it('names the caller and the server instead of their ids', () => {
    render(<McpLogsTab />);

    const [first, second, third] = rows();
    expect(within(first).getByText('com_ui_tars_mcp_logs_user_label:Milk Wu|milk')).toBeVisible();
    expect(within(first).getByText('員工資料查詢')).toBeVisible();
    expect(within(second).getByText('com_ui_tars_mcp_logs_user_unknown')).toHaveAttribute(
      'title',
      '1',
    );
    expect(within(second).getByText('com_ui_tars_mcp_logs_server_deleted')).toHaveAttribute(
      'title',
      'gone-server',
    );
    expect(within(third).getByText('com_ui_tars_mcp_logs_user_anonymous')).toBeVisible();
  });

  it('writes the outcome and the duration for people', () => {
    render(<McpLogsTab />);

    const [first, second] = rows();
    expect(within(first).getByText('com_ui_tars_mcp_logs_status_success')).toBeVisible();
    expect(within(first).getByText('com_ui_tars_mcp_logs_duration_ms:425')).toBeVisible();
    expect(within(second).getByText('com_ui_tars_mcp_logs_status_error')).toBeVisible();
    expect(within(second).getByText('com_ui_tars_mcp_logs_duration_s:1.2')).toBeVisible();
    expect(within(second).getByText('boom')).toBeVisible();
  });

  it('counts each outcome and narrows the table to the one picked', () => {
    render(<McpLogsTab />);

    fireEvent.click(screen.getByRole('radio', { name: 'com_ui_tars_mcp_logs_status_error 1' }));

    expect(rows()).toHaveLength(1);
    expect(within(rows()[0]).getByText('generate_file')).toBeVisible();
    expect(
      screen.getByRole('radio', { name: 'com_ui_tars_mcp_logs_status_all 3' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: 'com_ui_tars_mcp_logs_status_success 2' }),
    ).toBeInTheDocument();
  });

  it('finds calls by the caller name', () => {
    render(<McpLogsTab />);

    fireEvent.change(screen.getByRole('textbox', { name: 'com_ui_tars_mcp_logs_search' }), {
      target: { value: 'milk' },
    });

    expect(rows()).toHaveLength(1);
    expect(within(rows()[0]).getByText('get_user_id')).toBeVisible();
  });

  it('opens what the tool was given and returned', () => {
    render(<McpLogsTab />);

    fireEvent.click(screen.getByRole('button', { name: /get_user_id/ }));

    const panel = screen.getByRole('dialog');
    expect(within(panel).getByText('com_ui_tars_mcp_logs_detail_input')).toBeVisible();
    expect(within(panel).getByText(/"user_id": "u1"/)).toBeVisible();
    expect(within(panel).getByText(/"id": 42/)).toBeVisible();
  });
});
