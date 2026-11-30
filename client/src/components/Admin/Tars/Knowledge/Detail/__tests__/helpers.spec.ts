import { fileListingError } from '../helpers';

/** Spells out every argument, so a message shows the wait it names. */
const localize = ((key: string, params?: Record<string, string>) =>
  params != null ? `${key} ${Object.values(params).join(' ')}` : key) as Parameters<
  typeof fileListingError
>[1];

const failed = (status: number, data: Record<string, unknown> = {}) => ({
  response: { status, data },
});

describe('fileListingError', () => {
  it('names how long a timed-out listing waited, as sys_config set it', () => {
    expect(fileListingError(failed(504, { timeoutSeconds: 120 }), localize)).toBe(
      'com_ui_tars_kb_ds_list_timeout 120 FILE_SERVER_TIMEOUT_SECONDS 600',
    );
    expect(fileListingError(failed(504), localize)).toBe(
      'com_ui_tars_kb_ds_list_timeout 300 FILE_SERVER_TIMEOUT_SECONDS 600',
    );
  });

  it("shows the file server's own reason as given", () => {
    expect(fileListingError(failed(400, { error: '連線失敗: 帳號或密碼錯誤' }), localize)).toBe(
      '連線失敗: 帳號或密碼錯誤',
    );
    expect(fileListingError(failed(502, { error: 'NFS 檔案列表失敗: 拒絕存取' }), localize)).toBe(
      'NFS 檔案列表失敗: 拒絕存取',
    );
  });

  it('reads anything else, the English fallback included, as "could not reach the source"', () => {
    expect(
      fileListingError(
        failed(500, { error: 'Failed to list pwc_tars file server files' }),
        localize,
      ),
    ).toBe('com_ui_tars_kb_ds_connect_failed');
    expect(fileListingError(new Error('Network Error'), localize)).toBe(
      'com_ui_tars_kb_ds_connect_failed',
    );
  });
});
