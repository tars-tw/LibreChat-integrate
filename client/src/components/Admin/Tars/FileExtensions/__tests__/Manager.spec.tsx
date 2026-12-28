import React from 'react';
import userEvent from '@testing-library/user-event';
import { dataService, QueryKeys } from 'librechat-data-provider';
import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TFileExtensionList } from 'librechat-data-provider';
import FileExtensionsManager from '../Manager';

const mockShowToast = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, params?: Record<string, string | number>) =>
    params != null ? `${key} ${Object.values(params).join(' ')}` : key,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getTarsFileExtensions: jest.fn(),
      saveTarsFileExtensions: jest.fn(),
      deleteTarsFileExtension: jest.fn(),
    },
  };
});

const list: TFileExtensionList = {
  extensions: [
    {
      extension: 's2p',
      parse: true,
      description: 'Touchstone',
      instructions: 'Use scikit-rf',
      source: 'config',
    },
    { extension: 's4p', parse: false, description: '', source: 'admin' },
  ],
  previewTokens: 2000,
};

const getList = jest.mocked(dataService.getTarsFileExtensions);
const save = jest.mocked(dataService.saveTarsFileExtensions);
const remove = jest.mocked(dataService.deleteTarsFileExtension);

function renderManager() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    logger: { log: () => undefined, warn: () => undefined, error: () => undefined },
  });
  const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <FileExtensionsManager />
    </QueryClientProvider>,
  );
  return { invalidate };
}

beforeEach(() => {
  jest.clearAllMocks();
  getList.mockResolvedValue(list);
  save.mockResolvedValue(list);
  remove.mockResolvedValue({ ...list, extensions: [list.extensions[0]] });
});

describe('FileExtensionsManager', () => {
  it('lists each rule with where it comes from', async () => {
    renderManager();

    const configRow = (await screen.findByText('.s2p')).closest('tr') as HTMLElement;
    expect(within(configRow).getByText('Touchstone')).toBeInTheDocument();
    expect(within(configRow).getByRole('switch')).toBeChecked();
    expect(within(configRow).getByText('com_ui_tars_extensions_source_config')).toBeInTheDocument();
    const adminRow = screen.getByText('.s4p').closest('tr') as HTMLElement;
    expect(within(adminRow).getByRole('switch')).not.toBeChecked();
    expect(within(adminRow).getByText('com_ui_tars_extensions_source_admin')).toBeInTheDocument();
    expect(within(configRow).getByText('com_ui_on')).toBeInTheDocument();
    expect(within(adminRow).getByText('com_ui_off')).toBeInTheDocument();
  });

  it('searches extensions and notes, and says when nothing matches', async () => {
    renderManager();
    await screen.findByText('.s2p');
    const search = screen.getByRole('textbox', { name: 'com_ui_tars_extensions_search' });

    await userEvent.type(search, '.S4');
    expect(screen.getByText('.s4p')).toBeInTheDocument();
    expect(screen.queryByText('.s2p')).not.toBeInTheDocument();

    await userEvent.clear(search);
    await userEvent.type(search, 'touch');
    expect(screen.getByText('.s2p')).toBeInTheDocument();
    expect(screen.queryByText('.s4p')).not.toBeInTheDocument();

    await userEvent.type(search, 'zzz');
    expect(screen.getByText('com_ui_tars_extensions_no_search_results')).toBeInTheDocument();
  });

  it('shows ten extensions a page', async () => {
    const extensions = Array.from({ length: 11 }, (_, index) => ({
      extension: `x${index}`,
      parse: true,
      source: 'admin' as const,
    }));
    getList.mockResolvedValue({ ...list, extensions });
    renderManager();

    expect(await screen.findByText('.x9')).toBeInTheDocument();
    expect(screen.queryByText('.x10')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_tars_users_next_page' }));
    expect(screen.getByText('.x10')).toBeInTheDocument();
  });

  it('adds nothing until the list is read, since a rule it holds would pass as new', async () => {
    getList.mockReturnValue(new Promise(() => undefined));
    renderManager();

    expect(screen.getByRole('button', { name: 'com_ui_tars_extensions_add' })).toBeDisabled();
  });

  it('adds several extensions in one save and refreshes the upload rules of this tab', async () => {
    const { invalidate } = renderManager();
    await screen.findByText('.s2p');
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_tars_extensions_add' }));
    const names = screen.getByLabelText(/^com_ui_tars_extensions_extension/);
    const saveButton = screen.getByRole('button', { name: 'com_ui_save' });
    expect(saveButton).toBeDisabled();

    await userEvent.type(names, 's1p, s2p');
    expect(screen.getByText('com_ui_tars_extensions_problem_duplicate s2p')).toBeInTheDocument();
    expect(saveButton).toBeDisabled();

    await userEvent.clear(names);
    await userEvent.type(names, '.S1P, s3p');
    await userEvent.type(screen.getByLabelText('com_ui_tars_extensions_description'), 'Touchstone');
    await userEvent.type(
      screen.getByLabelText('com_ui_tars_extensions_instructions'),
      ' Use scikit-rf ',
    );
    await userEvent.click(saveButton);

    await waitFor(() =>
      expect(save.mock.calls[0][0]).toEqual({
        rules: [
          {
            extension: 's1p',
            parse: true,
            description: 'Touchstone',
            instructions: 'Use scikit-rf',
          },
          {
            extension: 's3p',
            parse: true,
            description: 'Touchstone',
            instructions: 'Use scikit-rf',
          },
        ],
      }),
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith([QueryKeys.fileConfig]));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('switches reading on for one format and keeps everything else', async () => {
    renderManager();
    const row = (await screen.findByText('.s2p')).closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('switch'));

    await waitFor(() =>
      expect(save.mock.calls[0][0]).toEqual({
        rules: [
          {
            extension: 's2p',
            parse: false,
            description: 'Touchstone',
            instructions: 'Use scikit-rf',
          },
        ],
      }),
    );
  });

  it('edits only what the list cannot, and keeps how the format is read', async () => {
    renderManager();
    await userEvent.click(
      await screen.findByRole('button', { name: 'com_ui_tars_extensions_advanced s4p' }),
    );
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('com_ui_tars_extensions_advanced s4p')).toBeInTheDocument();
    expect(dialog.queryByRole('switch')).not.toBeInTheDocument();
    expect(dialog.queryByLabelText(/^com_ui_tars_extensions_extension/)).not.toBeInTheDocument();
    await userEvent.type(
      dialog.getByLabelText('com_ui_tars_extensions_instructions'),
      'Use scikit-rf',
    );
    await userEvent.click(dialog.getByRole('button', { name: 'com_ui_save' }));

    await waitFor(() =>
      expect(save.mock.calls[0][0]).toEqual({
        rules: [{ extension: 's4p', parse: false, description: '', instructions: 'Use scikit-rf' }],
      }),
    );
  });

  it('opens on the first field, so no help mark opens by itself', async () => {
    renderManager();
    await userEvent.click(await screen.findByRole('button', { name: '.s2p' }));
    expect(screen.getByLabelText('com_ui_tars_extensions_description')).toHaveFocus();
    expect(screen.queryByText('com_ui_tars_extensions_description_help')).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(screen.getByRole('button', { name: 'com_ui_tars_extensions_add' }));
    expect(screen.getByLabelText(/^com_ui_tars_extensions_extension/)).toHaveFocus();
  });

  it('opens a rule with the instructions it has, and saves them cleared', async () => {
    renderManager();
    await userEvent.click(await screen.findByRole('button', { name: '.s2p' }));
    const instructions = screen.getByLabelText('com_ui_tars_extensions_instructions');
    expect(instructions).toHaveValue('Use scikit-rf');
    await userEvent.clear(instructions);
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    await waitFor(() =>
      expect(save.mock.calls[0][0].rules[0]).toEqual({
        extension: 's2p',
        parse: true,
        description: 'Touchstone',
        instructions: '',
      }),
    );
  });

  it('explains the columns and fields that need it, on hover', async () => {
    renderManager();
    const help = (field: string) =>
      screen.getAllByRole('button', {
        name: `com_ui_tars_field_help com_ui_tars_extensions_${field}`,
      });
    await screen.findByText('.s2p');
    for (const field of ['library', 'parse', 'source']) {
      expect(help(field)).toHaveLength(1);
    }
    await userEvent.hover(help('source')[0]);
    expect(await screen.findByText('com_ui_tars_extensions_source_help')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'com_ui_tars_extensions_add' }));
    for (const field of ['parse', 'description', 'instructions']) {
      expect(help(field)).toHaveLength(1);
    }
    await userEvent.click(help('instructions')[0]);
    expect(await screen.findByText('com_ui_tars_extensions_instructions_help')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('deletes only after a confirmation', async () => {
    renderManager();
    await userEvent.click(
      await screen.findByRole('button', { name: 'com_ui_tars_extensions_delete s4p' }),
    );
    expect(remove).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText('com_ui_tars_extensions_delete_confirm s4p'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('com_ui_tars_extensions_delete_warning')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'com_ui_delete' }));

    await waitFor(() => expect(screen.queryByText('.s4p')).not.toBeInTheDocument());
    expect(remove.mock.calls[0][0]).toBe('s4p');
  });

  it.each([
    [{ response: { status: 409 } }, 'com_ui_tars_extensions_conflict'],
    [
      { response: { status: 400, data: { extension: 's2p', problem: 'builtin' } } },
      'com_ui_tars_extensions_problem_builtin s2p',
    ],
    [new Error('network'), 'com_ui_tars_admin_error'],
  ])('says why a save failed and reads the list again', async (error, message) => {
    save.mockRejectedValue(error);
    renderManager();
    const row = (await screen.findByText('.s2p')).closest('tr') as HTMLElement;
    await userEvent.click(within(row).getByRole('switch'));

    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith({ message, status: 'error' }));
    await waitFor(() => expect(getList).toHaveBeenCalledTimes(2));
  });

  it('offers a retry when the list cannot be read', async () => {
    getList.mockRejectedValueOnce(new Error('down'));
    renderManager();
    await userEvent.click(await screen.findByRole('button', { name: 'com_ui_refresh' }));

    expect(await screen.findByText('.s2p')).toBeInTheDocument();
  });
});
