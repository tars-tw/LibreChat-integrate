import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/extend-expect';
import type { TTarsMcpFileField, TTarsMcpFileFieldsUpdate } from 'librechat-data-provider';
import McpFileFields from '../McpFileFields';

const mockMutate = jest.fn();
let mockSaving: TTarsMcpFileFieldsUpdate | undefined;

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: { name?: string; count?: number }) =>
    [key, values?.name ?? values?.count].filter((part) => part != null).join(':'),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: jest.fn() }),
}));

jest.mock('~/data-provider', () => ({
  useUpdateTarsMcpFileFieldsMutation: () => ({
    mutate: mockMutate,
    isLoading: mockSaving != null,
    variables: mockSaving,
  }),
}));

const FIELDS: TTarsMcpFileField[] = [
  { path: 'doc.content', description: 'The document', mode: 'auto', takes_file: false },
  { path: 'cover_base64', mode: 'auto', takes_file: true },
  { path: 'thumb_b64', mode: 'none', takes_file: false },
];

const open = (fields?: TTarsMcpFileField[]) => {
  render(<McpFileFields serverId="s1" toolName="upload" fields={fields} />);
  fireEvent.click(screen.getByRole('button', { name: /com_ui_tars_mcp_file_fields/ }));
};
const modeOf = (path: string) =>
  screen.getByRole('combobox', { name: `com_ui_tars_mcp_file_field_mode:${path}` });

describe('McpFileFields', () => {
  beforeEach(() => {
    mockMutate.mockClear();
    mockSaving = undefined;
  });

  it.each([[undefined], [[]]])('shows nothing for a tool with no text field (%p)', (fields) => {
    const { container } = render(
      <McpFileFields serverId="s1" toolName="upload" fields={fields as TTarsMcpFileField[]} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('counts the fields that take a file and lists them once opened', () => {
    render(<McpFileFields serverId="s1" toolName="upload" fields={FIELDS} />);
    const toggle = screen.getByRole('button', { name: 'com_ui_tars_mcp_file_fields:1' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('doc.content')).not.toBeInTheDocument();

    fireEvent.click(toggle);

    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('The document')).toBeInTheDocument();
    expect(
      rows.map((row) => within(row).queryByText('com_ui_tars_mcp_file_field_sends') != null),
    ).toEqual([false, true, false]);
  });

  it('saves only the field that changed', async () => {
    open(FIELDS);
    fireEvent.click(modeOf('doc.content'));
    fireEvent.click(
      await screen.findByRole('option', { name: 'com_ui_tars_mcp_file_field_base64' }),
    );

    expect(mockMutate).toHaveBeenCalledTimes(1);
    expect(mockMutate).toHaveBeenCalledWith({
      tool_name: 'upload',
      fields: [{ path: 'doc.content', mode: 'base64' }],
    });
  });

  it('shows the choice being saved and takes no other meanwhile', () => {
    mockSaving = { tool_name: 'upload', fields: [{ path: 'doc.content', mode: 'data_uri' }] };
    open(FIELDS);

    expect(modeOf('doc.content')).toHaveTextContent('com_ui_tars_mcp_file_field_data_uri');
    expect(modeOf('doc.content')).toBeDisabled();
    expect(modeOf('cover_base64')).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'com_ui_tars_mcp_file_fields:2' }),
    ).toBeInTheDocument();
  });
});
