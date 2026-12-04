import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/extend-expect';
import McpCustomApiTools from '../McpCustomApiTools';

const mockShowToast = jest.fn();

jest.mock('../SystemVariablesHint', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: { name?: string; count?: number }) =>
    values?.name ? `${key}:${values.name}` : key,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

const importJson = (json: string) => {
  const [openButton] = screen.getAllByRole('button', { name: 'com_ui_tars_mcp_tool_import' });
  fireEvent.click(openButton);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: json } });
  const buttons = screen.getAllByRole('button', { name: 'com_ui_tars_mcp_tool_import' });
  fireEvent.click(buttons[buttons.length - 1]);
};

describe('McpCustomApiTools import', () => {
  beforeEach(() => mockShowToast.mockReset());

  it('names an unnamed tool by its position when it is refused', () => {
    const onChange = jest.fn();
    render(<McpCustomApiTools value={[]} onChange={onChange} />);
    importJson('[{"method": "GET", "path": "/issues"}]');

    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_mcp_tool_import_failed (#1): com_ui_tars_mcp_tool_name_required',
      status: 'error',
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('names the path placeholder a refused tool has no parameter for', () => {
    const onChange = jest.fn();
    render(<McpCustomApiTools value={[]} onChange={onChange} />);
    importJson('{"name": "get_issue", "method": "GET", "path": "/issues/{id}"}');

    expect(mockShowToast).toHaveBeenCalledWith({
      message:
        'com_ui_tars_mcp_tool_import_failed (get_issue): com_ui_tars_mcp_tool_path_param_missing:id',
      status: 'error',
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('adds every valid tool and refuses a name already in the list', () => {
    const onChange = jest.fn();
    const { rerender } = render(<McpCustomApiTools value={[]} onChange={onChange} />);
    importJson('[{"name": "list_issues", "method": "GET", "path": "/issues"}]');

    expect(onChange).toHaveBeenCalledWith([
      { name: 'list_issues', method: 'GET', path: '/issues', parameters: [] },
    ]);

    rerender(<McpCustomApiTools value={onChange.mock.calls[0][0]} onChange={onChange} />);
    importJson('[{"name": "list_issues", "method": "GET", "path": "/issues"}]');
    expect(mockShowToast).toHaveBeenLastCalledWith({
      message:
        'com_ui_tars_mcp_tool_import_failed (list_issues): com_ui_tars_mcp_tool_name_duplicate',
      status: 'error',
    });
  });
});

describe('McpCustomApiTools editor', () => {
  it('shows a path parameter as required and locks the switch', () => {
    const tool = {
      name: 'get_issue',
      method: 'GET',
      path: '/issues/{id}',
      parameters: [
        { name: 'id', in: 'path', required: false, schema: { type: 'string' } },
        { name: 'q', in: 'query', required: false, schema: { type: 'string' } },
      ],
    };
    render(<McpCustomApiTools value={[tool]} onChange={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_edit' }));

    const [pathSwitch, querySwitch] = screen.getAllByRole('switch', {
      name: 'com_ui_tars_mcp_param_required',
    });
    expect(pathSwitch).toBeChecked();
    expect(pathSwitch).toBeDisabled();
    expect(querySwitch).not.toBeChecked();
    expect(querySwitch).toBeEnabled();
  });
});
