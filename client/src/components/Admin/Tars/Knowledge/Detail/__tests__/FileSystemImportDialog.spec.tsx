import React from 'react';
import userEvent from '@testing-library/user-event';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type {
  TTarsDocument,
  TTarsDatasetLimits,
  TTarsFileSystemFolder,
  TTarsFileListingFilter,
} from 'librechat-data-provider';
import FileSystemImportDialog from '../FileSystemImportDialog';

type MutationOptions = {
  onSuccess?: (result: { success: boolean; background: boolean }) => void;
  onError?: (error: unknown) => void;
};

const mockImport = jest.fn();
const mockShowToast = jest.fn();
const options: { import?: MutationOptions } = {};
/** Set to make listing fail with this error. */
let mockListingError: unknown = null;
/** Set to make listing stop early, as pwc_tars does past MAX_FILES_LIMIT. */
let mockTooMany = false;
/** Set to hold more files than can be listed: only those inside the dates asked for come back. */
let mockCrowded = false;
const mockListed = jest.fn();

/** Each file's update time; pwc_tars gives none where the file server does not. */
const TIMES: Record<string, string | null> = {
  'demo_ftp.txt': '2015-12-31T23:59:59+08:00',
  'test/demo_ftp.txt': '2016-01-01T00:00:00+08:00',
  'test/deep/test_ftp.txt': '2024-05-06T07:08:09+08:00',
  'test2/demo_ftp.txt': null,
};
const mockFiles = Object.keys(TIMES);
const LIMITS: TTarsDatasetLimits = {
  max_upload_counts: 5,
  max_chunk_size: 30000,
  max_overlap: 300,
};

const folderOf = (folder: string): TTarsFileSystemFolder => {
  const prefix = folder === '' ? '' : `${folder}/`;
  const below = mockFiles
    .filter((file) => file.startsWith(prefix))
    .map((file) => file.slice(prefix.length));
  const folders = [
    ...new Set(below.filter((rest) => rest.includes('/')).map((rest) => rest.split('/')[0])),
  ];
  const files = below.filter((rest) => !rest.includes('/'));
  return {
    folder,
    rootFolder: '',
    folders,
    folderCount: folders.length,
    files,
    fileCount: files.length,
  };
};

jest.mock('~/data-provider', () => ({
  useTarsFileSystemSourcesQuery: () => ({
    data: [{ id: 'fs-1', name: 'FTP_Demo', mount_type: 'FTP', path: '/' }],
    isLoading: false,
  }),
  useTarsFileSystemFolderQuery: (_kb: string, _fsId: string, folder: string) => ({
    data: folderOf(folder),
    isLoading: false,
    isError: false,
  }),
  useTarsFileSystemFilesQuery: (
    _kb: string,
    listingId: string | null,
    { folder = '', modifiedFrom = '' }: TTarsFileListingFilter,
  ) => {
    const key = `${folder}|${modifiedFrom}`;
    return jest.requireActual<typeof import('react')>('react').useMemo(() => {
      if (!listingId) {
        return { data: undefined, isSuccess: false, isFetching: false, isError: false };
      }
      mockListed(key);
      if (mockListingError != null) {
        return { data: undefined, isFetching: false, isError: true, error: mockListingError };
      }
      const inFolder = mockFiles.filter((file) => folder === '' || file.startsWith(`${folder}/`));
      const files = mockCrowded
        ? inFolder.filter((file) => (TIMES[file] ?? '') >= modifiedFrom)
        : inFolder;
      const stopped = mockTooMany || (mockCrowded && modifiedFrom === '');
      const data = stopped
        ? { files: [], tooMany: true, stoppedBy: 'limit', found: 1501, limit: 1500 }
        : { files, tooMany: false, stoppedBy: null, found: files.length, limit: 1500 };
      return {
        data: {
          ...data,
          modifiedTimes: data.files.map((file) => TIMES[file]),
          dateFiltered: mockCrowded && !stopped,
          skippedByDate: mockCrowded ? 4210 : 0,
          skippedUnknownTime: mockCrowded ? 1 : 0,
          folder,
          rootFolder: '',
          elapsedSeconds: 2,
        },
        isSuccess: true,
        isFetching: false,
        isError: false,
      };
    }, [listingId, folder, modifiedFrom, key]);
  },
  useImportTarsFileSystemMutation: (_kb: string, opts: MutationOptions) => {
    options.import = opts;
    return { mutate: mockImport, isLoading: false };
  },
}));

/** The real one is an Ariakit select; a native one keeps these tests about the dialog. */
jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
  Dropdown: ({
    value,
    onChange,
    options: choices,
    'aria-labelledby': labelledBy,
  }: {
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
    'aria-labelledby'?: string;
  }) => (
    <select
      aria-labelledby={labelledBy}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {choices.map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </select>
  ),
}));

/** Keeps the first argument, so rows stay tellable apart by the file they name. */
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, params?: Record<string, string>) =>
    params?.[0] != null ? `${key} ${params[0]}` : key,
}));

const LEVELS = [{ id: '1', name: '高度機密', description: null, order: 1 }];

const renderDialog = (documents: TTarsDocument[] = []) =>
  render(
    <FileSystemImportDialog
      knowledgeBaseId="kb-1"
      documents={documents}
      levels={LEVELS}
      limits={LIMITS}
      onClose={jest.fn()}
    />,
  );

const nameGroup = (user: ReturnType<typeof userEvent.setup>) =>
  user.type(screen.getByLabelText(/com_ui_tars_kb_ds_group_name/), 'Reports');
const openFolder = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(screen.getByRole('button', { name }));
const listFiles = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'com_ui_tars_kb_ds_browse' }));

const tick = (file: string) =>
  screen.getByRole('checkbox', { name: `com_ui_tars_kb_ds_select_item ${file}` });
const importButton = () => screen.getByRole('button', { name: 'com_ui_tars_kb_ds_import' });
const location = () => screen.getByRole('navigation', { name: 'com_ui_tars_fs_location' });

const startDate = () => screen.getByLabelText('com_ui_tars_audit_start_date');
const endDate = () => screen.getByLabelText('com_ui_tars_audit_end_date');
const setDate = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });
const pickPreset = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(screen.getByRole('radio', { name }));

beforeEach(() => {
  mockImport.mockClear();
  mockShowToast.mockClear();
  mockListed.mockClear();
  mockListingError = null;
  mockTooMany = false;
  mockCrowded = false;
});

describe('FileSystemImportDialog', () => {
  it('binds the folder opened in the picker and imports only the files ticked in it', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);

    await openFolder(user, 'test');
    expect(screen.getByText('com_ui_tars_kb_ds_folder_bound_hint test')).toBeInTheDocument();
    await listFiles(user);
    expect(screen.getAllByRole('row')).toHaveLength(3);

    await user.click(tick('test/deep/test_ftp.txt'));
    await user.click(importButton());

    expect(mockImport).toHaveBeenCalledWith({
      fileSystemId: 'fs-1',
      data: {
        name: 'Reports',
        syncAll: false,
        uploadOnly: false,
        chunkSize: 1000,
        overlap: 100,
        modifiedFrom: '',
        modifiedTo: '',
        selectedFolder: 'test',
        files: [{ path: 'test/deep/test_ftp.txt', chunkSize: 1000, overlap: 100 }],
      },
    });
  });

  it('walks back up through the breadcrumb to the whole source', async () => {
    const user = userEvent.setup();
    renderDialog();

    await openFolder(user, 'test');
    await openFolder(user, 'deep');
    expect(location()).toHaveTextContent('deep');
    expect(screen.getByText('com_ui_tars_kb_ds_folder_bound_hint test/deep')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'com_ui_tars_kb_ds_whole_source' }));
    expect(screen.getByText('com_ui_tars_kb_ds_whole_source_hint')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'test' })).toBeInTheDocument();
  });

  it('drops the listing and its ticks when the bound folder changes', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await listFiles(user);

    await user.click(tick('test2/demo_ftp.txt'));
    expect(importButton()).toBeEnabled();

    await openFolder(user, 'test');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_tars_kb_ds_browse' })).toBeInTheDocument();
    expect(importButton()).toBeDisabled();
  });

  it('ticks every listed file in the folder at once', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await openFolder(user, 'test');
    await listFiles(user);

    await user.click(screen.getByRole('checkbox', { name: 'com_ui_tars_kb_ds_select_all' }));
    await user.click(importButton());

    expect(
      mockImport.mock.calls[0][0].data.files.map((file: { path: string }) => file.path),
    ).toEqual(['test/demo_ftp.txt', 'test/deep/test_ftp.txt']);
  });

  it("sends a file's own chunking and lets the rest follow the group's", async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await listFiles(user);

    await user.click(tick('demo_ftp.txt'));
    await user.click(tick('test2/demo_ftp.txt'));
    const own = screen.getByLabelText('com_ui_tars_kb_chunk_size demo_ftp.txt');
    await user.clear(own);
    await user.type(own, '500');

    const group = screen.getByLabelText('com_ui_tars_kb_chunk_size');
    await user.clear(group);
    await user.type(group, '1200');
    expect(screen.getByLabelText('com_ui_tars_kb_chunk_size test2/demo_ftp.txt')).toHaveValue(1200);

    await user.click(importButton());

    expect(mockImport.mock.calls[0][0].data).toMatchObject({
      chunkSize: 1200,
      files: [
        { path: 'demo_ftp.txt', chunkSize: 500, overlap: 100 },
        { path: 'test2/demo_ftp.txt', chunkSize: 1200, overlap: 100 },
      ],
    });
  });

  it('takes every file in the bound folder, sending only the ones given their own chunking', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);

    await openFolder(user, 'test');
    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_all' }));
    expect(screen.getByText('com_ui_tars_kb_ds_list_optional')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_kb_ds_import_background_hint')).toBeInTheDocument();
    await listFiles(user);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    const own = screen.getByLabelText('com_ui_tars_kb_overlap test/demo_ftp.txt');
    await user.clear(own);
    await user.type(own, '50');
    await user.click(importButton());

    expect(mockImport.mock.calls[0][0].data).toMatchObject({
      syncAll: true,
      selectedFolder: 'test',
      files: [{ path: 'test/demo_ftp.txt', chunkSize: 1000, overlap: 50 }],
    });
  });

  it('takes everything without listing anything', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_all' }));
    await user.click(importButton());

    expect(mockImport.mock.calls[0][0].data).toMatchObject({
      syncAll: true,
      selectedFolder: '',
      files: [],
    });
  });

  it('says how many files a crowded folder holds instead of listing them', async () => {
    mockTooMany = true;
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await listFiles(user);

    expect(screen.getByText('com_ui_tars_kb_ds_too_many_files 1500')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(importButton()).toBeDisabled();

    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_all' }));
    expect(importButton()).toBeEnabled();
  });

  it('says it is importing in the background when pwc_tars took everything', () => {
    renderDialog();
    act(() => options.import?.onSuccess?.({ success: true, background: true }));
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_tars_kb_ds_import_background',
      status: 'success',
    });

    act(() => options.import?.onSuccess?.({ success: true, background: false }));
    expect(mockShowToast).toHaveBeenLastCalledWith({
      message: 'com_ui_tars_kb_ds_imported',
      status: 'success',
    });
  });

  it('leaves the level out unless one is chosen', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_all' }));
    await user.click(importButton());

    expect(mockImport.mock.calls[0][0].data).not.toHaveProperty('dataSecurityLevelId');
  });

  it('sends the level chosen for the new group', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_all' }));
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'com_ui_tars_kb_level_default' }),
      '1',
    );
    await user.click(importButton());

    expect(mockImport.mock.calls[0][0].data).toMatchObject({ dataSecurityLevelId: '1' });
  });

  it('refuses chunking pwc_tars would reject', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await listFiles(user);
    await user.click(tick('demo_ftp.txt'));

    const overlap = screen.getByLabelText('com_ui_tars_kb_overlap demo_ftp.txt');
    await user.clear(overlap);
    await user.type(overlap, '2000');

    expect(importButton()).toBeDisabled();
    expect(screen.getByText(/com_ui_tars_kb_ds_chunk_invalid/)).toBeInTheDocument();
  });

  it('hides every chunking field while stored without processing, keeping the values', async () => {
    const user = userEvent.setup();
    renderDialog();
    await listFiles(user);

    const group = screen.getByLabelText('com_ui_tars_kb_chunk_size');
    await user.clear(group);
    await user.type(group, '1200');
    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_upload_only' }));

    expect(screen.queryByLabelText('com_ui_tars_kb_chunk_size')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('com_ui_tars_kb_overlap')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/com_ui_tars_kb_chunk_size demo_ftp\.txt/)).toBeNull();
    expect(
      screen.queryByRole('columnheader', { name: 'com_ui_tars_kb_overlap' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_kb_ds_upload_only_chunk_hint')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_kb_ds_processing_hint_upload_only')).toBeInTheDocument();

    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_upload_only' }));
    expect(screen.getByLabelText('com_ui_tars_kb_chunk_size')).toHaveValue(1200);
    expect(screen.getByLabelText('com_ui_tars_kb_chunk_size demo_ftp.txt')).toHaveValue(1200);
  });

  it('sends the default chunking when stored without processing, whatever was hidden', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await listFiles(user);
    await user.click(tick('demo_ftp.txt'));

    const overlap = screen.getByLabelText('com_ui_tars_kb_overlap demo_ftp.txt');
    await user.clear(overlap);
    await user.type(overlap, '2000');
    expect(importButton()).toBeDisabled();

    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_upload_only' }));
    expect(screen.queryByText(/com_ui_tars_kb_ds_chunk_invalid/)).not.toBeInTheDocument();
    await user.click(importButton());

    expect(mockImport.mock.calls[0][0].data).toMatchObject({
      uploadOnly: true,
      chunkSize: 1000,
      overlap: 100,
      files: [{ path: 'demo_ftp.txt', chunkSize: 1000, overlap: 100 }],
    });
  });

  it('sends no file of its own when taking everything without processing', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_all' }));
    await listFiles(user);

    const own = screen.getByLabelText('com_ui_tars_kb_overlap demo_ftp.txt');
    await user.clear(own);
    await user.type(own, '50');
    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_upload_only' }));
    await user.click(importButton());

    expect(mockImport.mock.calls[0][0].data).toMatchObject({
      syncAll: true,
      uploadOnly: true,
      files: [],
    });
  });

  it('says listing only shows what will be imported when taking everything unprocessed', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_all' }));
    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_upload_only' }));

    expect(screen.getByText('com_ui_tars_kb_ds_list_optional_upload_only')).toBeInTheDocument();
  });

  it("shows pwc_tars' own reason when the import is refused", async () => {
    renderDialog();
    act(() =>
      options.import?.onError?.({
        response: { data: { error: '已經重複關聯，如要更新請先取消其他關聯' } },
      }),
    );

    expect(mockShowToast).toHaveBeenCalledWith({
      message: '已經重複關聯，如要更新請先取消其他關聯',
      status: 'error',
    });
  });

  it('says how long it waited when listing the files timed out', async () => {
    mockListingError = { response: { status: 504, data: { timeoutSeconds: 240 } } };
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await listFiles(user);

    expect(screen.getByText('com_ui_tars_kb_ds_list_timeout 240')).toBeInTheDocument();
    expect(screen.queryByText(/Failed to list/)).not.toBeInTheDocument();
  });
});

describe('FileSystemImportDialog update dates', () => {
  it('narrows a listed folder at once, and sends only the ticks inside the dates', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await listFiles(user);
    expect(screen.getByText('2015/12/31 23:59')).toBeInTheDocument();
    await user.click(tick('demo_ftp.txt'));
    await user.click(tick('test/demo_ftp.txt'));

    setDate(startDate(), '2016-01-01');

    expect(screen.getByRole('radio', { name: 'com_ui_custom' })).toBeChecked();
    expect(
      screen.getByText('com_ui_tars_kb_ds_modified_since_hint 2016/01/01'),
    ).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_kb_ds_modified_match 2')).toBeInTheDocument();
    expect(screen.getByText('com_ui_tars_kb_ds_modified_unknown 1')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(screen.getByText('com_ui_tars_audit_selected_count 1')).toBeInTheDocument();
    expect(mockListed).toHaveBeenCalledTimes(1);

    await user.click(importButton());
    expect(mockImport.mock.calls[0][0].data).toMatchObject({
      modifiedFrom: '2016-01-01',
      modifiedTo: '',
      files: [{ path: 'test/demo_ftp.txt' }],
    });
  });

  it('brings the ticks back once the dates let their files in again', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await listFiles(user);
    await user.click(tick('demo_ftp.txt'));

    setDate(startDate(), '2030-01-01');
    expect(screen.getByText('com_ui_tars_kb_ds_modified_no_match')).toBeInTheDocument();
    expect(importButton()).toBeDisabled();

    await pickPreset(user, 'com_ui_any');
    expect(startDate()).toHaveValue('');
    expect(tick('demo_ftp.txt')).toBeChecked();
    expect(importButton()).toBeEnabled();
  });

  it('records the dates when taking everything without a listing', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_all' }));
    setDate(startDate(), '2016-01-01');
    setDate(endDate(), '2024-12-31');

    expect(screen.getByText('com_ui_tars_kb_ds_sync_all_hint_dated')).toBeInTheDocument();
    await user.click(importButton());
    expect(mockImport.mock.calls[0][0].data).toMatchObject({
      syncAll: true,
      modifiedFrom: '2016-01-01',
      modifiedTo: '2024-12-31',
      files: [],
    });
  });

  it('holds the import until custom has a date and the dates run forwards', async () => {
    const user = userEvent.setup();
    renderDialog();
    await nameGroup(user);
    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_all' }));
    expect(importButton()).toBeEnabled();

    await pickPreset(user, 'com_ui_custom');
    expect(screen.getByText('com_ui_tars_kb_ds_modified_blank')).toBeInTheDocument();
    expect(importButton()).toBeDisabled();

    setDate(startDate(), '2024-01-02');
    setDate(endDate(), '2024-01-01');
    expect(screen.getByText('com_ui_tars_kb_ds_modified_order')).toBeInTheDocument();
    expect(startDate()).toHaveAttribute('aria-invalid', 'true');
    expect(importButton()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'com_ui_tars_kb_ds_browse' })).toBeDisabled();

    setDate(endDate(), '2024-01-02');
    expect(importButton()).toBeEnabled();
  });

  it('lists a crowded folder by its dates, and asks again only when they reach further', async () => {
    mockCrowded = true;
    const user = userEvent.setup();
    renderDialog();
    await listFiles(user);
    expect(screen.getByText('com_ui_tars_kb_ds_too_many_files 1500')).toBeInTheDocument();

    setDate(startDate(), '2016-01-01');
    expect(screen.getByText('com_ui_tars_kb_ds_modified_relist')).toBeInTheDocument();
    await listFiles(user);
    expect(screen.getByText('com_ui_tars_kb_ds_modified_match 2')).toBeInTheDocument();

    setDate(startDate(), '2020-01-01');
    expect(screen.getByText('com_ui_tars_kb_ds_modified_match 1')).toBeInTheDocument();
    expect(mockListed).toHaveBeenCalledTimes(2);

    setDate(startDate(), '2015-01-01');
    expect(screen.getByText('com_ui_tars_kb_ds_modified_relist')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});

describe('FileSystemImportDialog same-named files', () => {
  const uploaded = (filename: string): TTarsDocument => ({
    id: filename,
    filename,
    file_source: 'MANUAL',
    status: 2,
  });

  it('marks files already uploaded under the same name and warns once one is ticked', async () => {
    const user = userEvent.setup();
    renderDialog([uploaded('test_ftp.txt')]);

    await listFiles(user);
    expect(screen.getAllByText('com_ui_tars_kb_same_name')).toHaveLength(1);

    await user.click(tick('demo_ftp.txt'));
    expect(screen.queryByText(/same_name_import_warning/)).not.toBeInTheDocument();

    await user.click(tick('test/deep/test_ftp.txt'));
    expect(screen.getByText('com_ui_tars_kb_same_name_import_warning 1')).toBeInTheDocument();
  });

  it('covers every listed file when everything is taken', async () => {
    const user = userEvent.setup();
    renderDialog([uploaded('demo_ftp.txt'), uploaded('test_ftp.txt')]);

    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_all' }));
    expect(screen.queryByText(/same_name_import_warning/)).not.toBeInTheDocument();
    await listFiles(user);

    expect(screen.getByText('com_ui_tars_kb_same_name_import_warning 2')).toBeInTheDocument();
  });
});
