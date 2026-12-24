import React from 'react';
import userEvent from '@testing-library/user-event';
import { fireEvent, render, screen } from '@testing-library/react';
import type {
  TTarsDocument,
  TTarsDatasetLimits,
  TTarsFileSystemSource,
  TTarsFileListingFilter,
  TTarsDatasetFileSystemLink,
} from 'librechat-data-provider';
import FileSystemEditDialog from '../FileSystemEditDialog';

let mockSources: Partial<TTarsFileSystemSource>[] = [];
const mockFolderQuery = jest.fn();
const mockFilesQuery = jest.fn();

jest.mock('~/data-provider', () => ({
  useTarsFileSystemSourcesQuery: () => ({ data: mockSources, isLoading: false }),
  useTarsFileSystemFolderQuery: (...args: unknown[]) => mockFolderQuery(...args),
  useTarsFileSystemFilesQuery: (...args: unknown[]) => mockFilesQuery(...args),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, params?: Record<string, string>) =>
    params?.[0] != null ? `${key} ${params[0]}` : key,
}));

const LIMITS: TTarsDatasetLimits = {
  max_upload_counts: 5,
  max_chunk_size: 30000,
  max_overlap: 300,
};

/** An SMB group at `/docs/reports`, bound to its `2026` folder; pwc_tars stores the share in front. */
const LINK: TTarsDatasetFileSystemLink = {
  id: 'assoc-1',
  knowledge_base_id: 'kb-1',
  dataset_file_system_id: 'fs-1',
  name: 'reports-2026',
  status: 1,
  llm_model: null,
  schedule_id: null,
  is_sync_all: false,
  is_upload_only: false,
  directory_path: 'docs/reports/2026',
  chunk_size: 800,
  overlap_size: 80,
  created_by: null,
  created_at: null,
  updated_at: null,
};

const NO_DATES = { modifiedFrom: '', modifiedTo: '' };

const renderDialog = (
  onConfirm = jest.fn(),
  documents: TTarsDocument[] = [],
  link: Partial<TTarsDatasetFileSystemLink> = {},
) => {
  render(
    <FileSystemEditDialog
      knowledgeBaseId="kb-1"
      documents={documents}
      link={{ ...LINK, ...link }}
      limits={LIMITS}
      onConfirm={onConfirm}
      onClose={jest.fn()}
    />,
  );
  return onConfirm;
};

const confirmButton = () => screen.getByRole('button', { name: 'com_ui_tars_kb_ds_edit_confirm' });

beforeEach(() => {
  mockSources = [{ id: 'fs-1', name: 'SMB_Docs', mount_type: 'SMB', path: '/docs/reports' }];
  mockFolderQuery.mockReset().mockImplementation((_kb: string, _fs: string, folder: string) => ({
    data: {
      folder: folder === '' ? 'reports' : folder,
      rootFolder: 'reports',
      folders: folder === 'reports/2026' ? [] : ['2026'],
      folderCount: folder === 'reports/2026' ? 0 : 1,
      files: [],
      fileCount: 0,
    },
    isLoading: false,
    isError: false,
  }));
  mockFilesQuery
    .mockReset()
    .mockImplementation(
      (_kb: string, fileSystemId: string | null, { folder }: TTarsFileListingFilter) =>
        fileSystemId
          ? {
              data: {
                files: [`${folder}/a.pdf`, `${folder}/b.pdf`],
                modifiedTimes: ['2015-06-01T09:00:00+08:00', '2020-06-01T09:00:00+08:00'],
                dateFiltered: false,
                skippedByDate: 0,
                skippedUnknownTime: 0,
                folder,
                rootFolder: 'reports',
                tooMany: false,
                stoppedBy: null,
                found: 2,
                limit: 1500,
                elapsedSeconds: 0,
              },
              isSuccess: true,
              isFetching: false,
              isError: false,
            }
          : { data: undefined, isFetching: false, isError: false },
    );
});

describe('FileSystemEditDialog', () => {
  it('warns when a ticked file has already been uploaded under the same name', async () => {
    const user = userEvent.setup();
    renderDialog(jest.fn(), [{ id: 'doc-1', filename: 'a.pdf', file_source: 'MANUAL', status: 2 }]);

    await user.click(screen.getByRole('button', { name: 'com_ui_tars_kb_ds_browse' }));
    expect(screen.getAllByText('com_ui_tars_kb_same_name')).toHaveLength(1);
    expect(screen.queryByText(/same_name_import_warning/)).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('checkbox', { name: 'com_ui_tars_kb_ds_select_item reports/2026/a.pdf' }),
    );
    expect(screen.getByText('com_ui_tars_kb_same_name_import_warning 1')).toBeInTheDocument();
    expect(confirmButton()).toBeEnabled();
  });

  it('starts from the stored folder without putting the share in front twice', async () => {
    const user = userEvent.setup();
    const onConfirm = renderDialog();

    expect(mockFolderQuery).toHaveBeenLastCalledWith('kb-1', 'fs-1', 'reports/2026');
    expect(screen.getByText('com_ui_tars_kb_ds_folder_bound_hint 2026')).toBeInTheDocument();
    expect(mockFilesQuery).toHaveBeenLastCalledWith('kb-1', null, { folder: 'reports/2026' });

    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_all' }));
    await user.click(confirmButton());

    expect(onConfirm).toHaveBeenCalledWith({
      folder: 'reports/2026',
      dates: NO_DATES,
      syncAll: true,
      files: [],
    });
  });

  it('lists the files only when asked, and keeps the binding’s chunking for the ones ticked', async () => {
    const user = userEvent.setup();
    const onConfirm = renderDialog();
    expect(confirmButton()).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'com_ui_tars_kb_ds_browse' }));
    expect(mockFilesQuery).toHaveBeenLastCalledWith('kb-1', 'fs-1', {
      folder: 'reports/2026',
      ...NO_DATES,
    });
    await user.click(
      screen.getByRole('checkbox', { name: 'com_ui_tars_kb_ds_select_item reports/2026/a.pdf' }),
    );
    await user.click(confirmButton());

    expect(onConfirm).toHaveBeenCalledWith({
      folder: 'reports/2026',
      dates: NO_DATES,
      syncAll: false,
      files: [{ path: 'reports/2026/a.pdf', chunkSize: 800, overlap: 80 }],
    });
  });

  it('binds the whole group again from the breadcrumb', async () => {
    const user = userEvent.setup();
    const onConfirm = renderDialog();

    await user.click(screen.getByRole('button', { name: 'com_ui_tars_kb_ds_whole_source' }));
    expect(screen.getByText('com_ui_tars_kb_ds_whole_source_hint')).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_all' }));
    await user.click(confirmButton());

    expect(onConfirm).toHaveBeenCalledWith({
      folder: '',
      dates: NO_DATES,
      syncAll: true,
      files: [],
    });
  });

  it('opens on the dates the group recorded, and sends the ones set instead', async () => {
    const user = userEvent.setup();
    const onConfirm = renderDialog(jest.fn(), [], {
      is_sync_all: true,
      file_modified_from: '2016-01-01',
      file_modified_to: null,
    });

    expect(screen.getByRole('radio', { name: 'com_ui_custom' })).toBeChecked();
    expect(screen.getByLabelText('com_ui_tars_audit_start_date')).toHaveValue('2016-01-01');
    await user.click(screen.getByRole('button', { name: 'com_ui_tars_kb_ds_browse' }));
    expect(screen.queryByText('a.pdf')).not.toBeInTheDocument();
    expect(screen.getByText('2020/06/01 09:00')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('com_ui_tars_audit_end_date'), {
      target: { value: '2019-12-31' },
    });
    expect(screen.getByText('com_ui_tars_kb_ds_modified_no_match')).toBeInTheDocument();
    await user.click(confirmButton());

    expect(onConfirm).toHaveBeenCalledWith({
      folder: 'reports/2026',
      dates: { modifiedFrom: '2016-01-01', modifiedTo: '2019-12-31' },
      syncAll: true,
      files: [],
    });
  });

  it('refuses to change a binding whose group cannot be used here', () => {
    mockSources = [];
    renderDialog();

    expect(screen.getByText('com_ui_tars_kb_ds_source_unavailable')).toBeInTheDocument();
    expect(confirmButton()).toBeDisabled();
  });
});
