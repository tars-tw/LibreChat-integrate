import React from 'react';
import userEvent from '@testing-library/user-event';
import { fireEvent, render, screen } from '@testing-library/react';
import type {
  TTarsFileSystemSyncResult,
  TTarsDatasetFileSystemLink,
  TTarsDatasetLimits,
} from 'librechat-data-provider';
import type { Localize } from '../helpers';
import { syncResultToast } from '../helpers';
import SyncDialog from '../SyncDialog';

/** Spells out every argument, so a line shows which numbers and names it was given. */
const localizeStub = (key: string, params?: Record<string, string>) =>
  params != null ? `${key} ${Object.values(params).join('|')}` : key;

jest.mock('~/hooks', () => ({
  useLocalize: () => localizeStub,
}));

const LIMITS: TTarsDatasetLimits = {
  max_upload_counts: 5,
  max_chunk_size: 30000,
  max_overlap: 300,
};

const link = (
  isSyncAll: boolean,
  overrides: Partial<TTarsDatasetFileSystemLink> = {},
): TTarsDatasetFileSystemLink => ({
  id: 'assoc-1',
  knowledge_base_id: 'kb-1',
  dataset_file_system_id: 'fs-1',
  name: 'FTP_Demo',
  status: 1,
  llm_model: null,
  schedule_id: null,
  is_sync_all: isSyncAll,
  is_upload_only: false,
  directory_path: '/test2',
  chunk_size: 800,
  overlap_size: 80,
  created_by: null,
  created_at: null,
  updated_at: null,
  ...overrides,
});

const renderDialog = (isSyncAll: boolean, overrides?: Partial<TTarsDatasetFileSystemLink>) => {
  const onConfirm = jest.fn();
  render(
    <SyncDialog
      link={link(isSyncAll, overrides)}
      limits={LIMITS}
      isBusy={false}
      onConfirm={onConfirm}
      onClose={jest.fn()}
    />,
  );
  return onConfirm;
};

const confirm = () => screen.getByRole('button', { name: 'com_ui_tars_kb_ds_sync' });

describe('SyncDialog', () => {
  it('tells a selected-files group that new source files stay out', async () => {
    const onConfirm = renderDialog(false);

    expect(screen.getByText('com_ui_tars_kb_ds_sync_selected_note')).toBeInTheDocument();
    expect(
      screen.getByText('com_ui_tars_kb_ds_sync_description_selected FTP_Demo'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('com_ui_tars_kb_chunk_size')).not.toBeInTheDocument();

    await userEvent.click(confirm());

    expect(onConfirm).toHaveBeenCalledWith({ chunkSize: 800, overlap: 80, syncAll: false });
  });

  it('asks for chunking once the switch lets new files in, and sends the switch', async () => {
    const user = userEvent.setup();
    const onConfirm = renderDialog(false);

    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_switch_all' }));

    expect(screen.getByText('com_ui_tars_kb_ds_sync_description FTP_Demo')).toBeInTheDocument();
    const chunk = screen.getByLabelText('com_ui_tars_kb_chunk_size');
    await user.clear(chunk);
    await user.type(chunk, '1200');
    await user.click(confirm());

    expect(onConfirm).toHaveBeenCalledWith({ chunkSize: 1200, overlap: 80, syncAll: true });
  });

  it('keeps a bad chunk setting from going out with the switch', async () => {
    const user = userEvent.setup();
    renderDialog(false);

    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_switch_all' }));
    await user.clear(screen.getByLabelText('com_ui_tars_kb_overlap'));
    await user.type(screen.getByLabelText('com_ui_tars_kb_overlap'), '900');

    expect(confirm()).toBeDisabled();
  });

  it('offers no switch to a group that already syncs everything', async () => {
    const onConfirm = renderDialog(true);

    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByText('com_ui_tars_kb_ds_sync_selected_note')).not.toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_tars_kb_chunk_size')).toHaveValue(800);

    await userEvent.click(confirm());

    expect(onConfirm).toHaveBeenCalledWith({ chunkSize: 800, overlap: 80, syncAll: false });
  });
});

describe('SyncDialog update dates', () => {
  const FROM_2016 = { file_modified_from: '2016-01-01', file_modified_to: null };
  const startDate = () => screen.getByLabelText('com_ui_tars_audit_start_date');
  const setStart = (value: string) => fireEvent.change(startDate(), { target: { value } });

  it('starts from the dates the group recorded and leaves them out while unchanged', async () => {
    const onConfirm = renderDialog(true, FROM_2016);

    expect(startDate()).toHaveValue('2016-01-01');
    expect(screen.queryByText('com_ui_tars_kb_ds_modified_sync_note')).not.toBeInTheDocument();
    await userEvent.click(confirm());

    expect(onConfirm).toHaveBeenCalledWith({ chunkSize: 800, overlap: 80, syncAll: false });
  });

  it('sends changed dates, saying imported files stay', async () => {
    const onConfirm = renderDialog(true, FROM_2016);

    setStart('2020-01-01');
    expect(screen.getByText('com_ui_tars_kb_ds_modified_sync_note')).toBeInTheDocument();
    await userEvent.click(confirm());

    expect(onConfirm).toHaveBeenCalledWith({
      chunkSize: 800,
      overlap: 80,
      syncAll: false,
      modifiedFrom: '2020-01-01',
      modifiedTo: '',
    });
  });

  it('sends blank dates to drop the limit', async () => {
    const user = userEvent.setup();
    const onConfirm = renderDialog(true, FROM_2016);

    await user.click(screen.getByRole('radio', { name: 'com_ui_any' }));
    await user.click(confirm());

    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ modifiedFrom: '', modifiedTo: '' }),
    );
  });

  it('asks a selected-files group for dates only once the switch lets new files in', async () => {
    const user = userEvent.setup();
    renderDialog(false, FROM_2016);
    expect(screen.queryByLabelText('com_ui_tars_audit_start_date')).not.toBeInTheDocument();

    await user.click(screen.getByRole('switch', { name: 'com_ui_tars_kb_ds_sync_switch_all' }));
    expect(startDate()).toHaveValue('2016-01-01');

    await user.click(screen.getByRole('radio', { name: 'com_ui_any' }));
    await user.click(screen.getByRole('radio', { name: 'com_ui_custom' }));
    expect(confirm()).toBeDisabled();
  });
});

const result = (overrides: Partial<TTarsFileSystemSyncResult> = {}): TTarsFileSystemSyncResult => ({
  total_updated: 2,
  total_failed: 0,
  failed_files: [],
  deleted_count: 1,
  deletion_notices: [],
  same_name_files: [],
  is_sync_all: false,
  file_modified_from: null,
  file_modified_to: null,
  skipped_by_date: 0,
  skipped_unknown_time: 0,
  status: 'success',
  ...overrides,
});

const localize = localizeStub as Localize;

describe('syncResultToast', () => {
  it('reports the counts of a plain sync', () => {
    expect(syncResultToast(result(), {}, localize)).toEqual({
      message: 'com_ui_tars_kb_ds_sync_done 2|0|1',
      status: 'success',
    });
  });

  it('confirms the switch only when pwc_tars reports the group syncing everything', () => {
    expect(syncResultToast(result({ is_sync_all: true }), { syncAll: true }, localize)).toEqual({
      message: 'com_ui_tars_kb_ds_sync_done 2|0|1\ncom_ui_tars_kb_ds_sync_switched',
      status: 'success',
    });
    for (const isSyncAll of [false, null]) {
      expect(
        syncResultToast(result({ is_sync_all: isSyncAll }), { syncAll: true }, localize),
      ).toEqual({
        message: 'com_ui_tars_kb_ds_sync_done 2|0|1\ncom_ui_tars_kb_ds_sync_switch_failed',
        status: 'warning',
      });
    }
  });

  it('counts the new files the update dates left out, which is no warning', () => {
    const dated = { file_modified_from: '2016-01-01', skipped_by_date: 342 };
    expect(syncResultToast(result(dated), {}, localize)).toEqual({
      message: 'com_ui_tars_kb_ds_sync_done 2|0|1\ncom_ui_tars_kb_ds_sync_dated 342',
      status: 'success',
    });
    expect(
      syncResultToast(result({ ...dated, skipped_unknown_time: 2 }), {}, localize).message.split(
        '\n',
      )[2],
    ).toBe('com_ui_tars_kb_ds_sync_unknown_time 2');
  });

  it('says when pwc_tars did not keep the dates it was sent', () => {
    const sent = { modifiedFrom: '2020-01-01', modifiedTo: '' };
    expect(
      syncResultToast(result({ file_modified_from: '2020-01-01' }), sent, localize).status,
    ).toBe('success');
    for (const kept of ['2016-01-01', null]) {
      expect(syncResultToast(result({ file_modified_from: kept }), sent, localize)).toEqual({
        message: 'com_ui_tars_kb_ds_sync_done 2|0|1\ncom_ui_tars_kb_ds_sync_dates_failed',
        status: 'warning',
      });
    }
  });

  it('names the files kept beside an upload of the same name', () => {
    expect(syncResultToast(result({ same_name_files: ['a.pdf', 'b.pdf'] }), {}, localize)).toEqual({
      message: 'com_ui_tars_kb_ds_sync_done 2|0|1\ncom_ui_tars_kb_ds_sync_same_name 2|a.pdf, b.pdf',
      status: 'warning',
    });
    const many = Array.from({ length: 6 }, (_, i) => `f${i}.pdf`);
    expect(
      syncResultToast(result({ same_name_files: many }), {}, localize).message.split('\n')[1],
    ).toBe('com_ui_tars_kb_ds_sync_same_name 6|f0.pdf, f1.pdf, f2.pdf, f3.pdf, f4.pdf…');
  });

  it('lists failures and deferred deletions, then counts what it leaves out', () => {
    const failed_files = Array.from({ length: 6 }, (_, i) => ({
      file: `f${i}.pdf`,
      reason: '下載失敗',
    }));
    const toast = syncResultToast(
      result({
        total_failed: 6,
        failed_files,
        deletion_notices: ['「old.pdf」：已延後刪除'],
        status: 'warning',
      }),
      {},
      localize,
    );

    expect(toast.status).toBe('warning');
    expect(toast.message.split('\n')).toEqual([
      'com_ui_tars_kb_ds_sync_done 2|6|1',
      ...failed_files
        .slice(0, 5)
        .map(({ file }) => `com_ui_tars_kb_ds_sync_failed_file ${file}|下載失敗`),
      'com_ui_tars_kb_ds_sync_more 2',
    ]);
  });
});
