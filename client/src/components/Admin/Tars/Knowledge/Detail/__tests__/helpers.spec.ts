import {
  folderTrail,
  sameNamesIn,
  listingRootOf,
  storedFileName,
  docFailureNote,
  bindingFolderOf,
  fileListingError,
  UPLOAD_ACCEPT,
  clashingUploads,
  unsupportedFiles,
  fileListingCutShort,
  documentNamesBySource,
} from '../helpers';

/** Spells out every argument, so a message shows the wait it names. */
const localize = ((key: string, params?: Record<string, string>) =>
  params != null ? `${key} ${Object.values(params).join(' ')}` : key) as Parameters<
  typeof fileListingError
>[1];

const failed = (status: number, data: Record<string, unknown> = {}) => ({
  response: { status, data },
});

describe('unsupportedFiles', () => {
  it('passes what pwc_tars takes, in any case, and .markdown', () => {
    const taken =
      'pdf doc docx ppt pptx rtf xls xlsx csv txt md mdx json xml html htm mp3 wav m4a webm aac mp4';
    const names = [...taken.split(' ').map((type) => `a.${type}`), 'README.MARKDOWN', 'A.PDF'];

    expect(unsupportedFiles(names)).toEqual([]);
    expect(UPLOAD_ACCEPT.split(',')).toHaveLength(23);
  });

  it('names every other file once', () => {
    expect(unsupportedFiles(['a.zip', 'a.zip', 'b.pdf.exe', 'pdf', 'ok.pdf'])).toEqual([
      'a.zip',
      'b.pdf.exe',
      'pdf',
    ]);
  });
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

describe('same-named files', () => {
  it('reads a file by the name pwc_tars stores it under', () => {
    expect(
      ['a/b/slides.PPTX', 'old.ppt', 'memo.doc', 'memo.docx', 'v1.2 報告.pdf', '.doc'].map(
        storedFileName,
      ),
    ).toEqual(['slides.pdf', 'old.pdf', 'memo.docx', 'memo.docx', 'v1.2 報告.pdf', '.doc']);
  });

  it('keeps uploads and document groups apart, and leaves out rows that name no source', () => {
    const names = documentNamesBySource([
      { filename: 'a.pdf', file_source: 'manual ' },
      { filename: 'a.pdf', file_source: 'SMB' },
      { filename: 'b.pdf', file_source: 'NFS' },
      { filename: 'c.pdf', file_source: null },
    ]);
    expect([...names.uploaded]).toEqual(['a.pdf']);
    expect([...names.grouped]).toEqual(['a.pdf', 'b.pdf']);
  });

  it('groups the files of one upload that would be stored under one name', () => {
    expect(
      clashingUploads(['a.pptx', 'b.pdf', 'a.pdf', 'c.doc', 'c.docx', 'b.md', 'd.txt', 'd.txt']),
    ).toEqual([
      ['a.pptx', 'a.pdf'],
      ['c.doc', 'c.docx'],
      ['d.txt', 'd.txt'],
    ]);
  });

  it('names each clash once, however many folders hold it', () => {
    expect(sameNamesIn(['x/a.pptx', 'y/a.pdf', 'b.pdf'], new Set(['a.pdf']))).toEqual(['a.pdf']);
  });
});

describe('fileListingCutShort', () => {
  it('names the limit when a folder holds too many files to list', () => {
    expect(
      fileListingCutShort(
        { stoppedBy: 'limit', found: 1501, limit: 1500, elapsedSeconds: 3 },
        localize,
      ),
    ).toBe('com_ui_tars_kb_ds_too_many_files 1500');
  });

  it('names how long it read and what it found when time ran out', () => {
    expect(
      fileListingCutShort(
        { stoppedBy: 'time', found: 820, limit: 1500, elapsedSeconds: 295 },
        localize,
      ),
    ).toBe('com_ui_tars_kb_ds_listing_unfinished 295 820');
  });
});

describe('listingRootOf', () => {
  it('counts SMB from the share, SFTP from /, FTP and NFS from the group path', () => {
    expect(listingRootOf('SMB', '/docs/reports')).toBe('reports');
    expect(listingRootOf('SMB', 'docs')).toBe('');
    expect(listingRootOf('sftp', '/upload/reports')).toBe('upload/reports');
    expect(listingRootOf('SFTP', '/')).toBe('');
    expect(listingRootOf('FTP', '/reports')).toBe('');
    expect(listingRootOf('NFS', '/mnt/data')).toBe('');
  });
});

describe('bindingFolderOf', () => {
  it('reads a stored directory back as the folder the picker and the import write', () => {
    expect(bindingFolderOf('SMB', '/docs/reports', 'docs/reports/2026')).toBe('reports/2026');
    expect(bindingFolderOf('SFTP', '/upload/reports', '/upload/reports/2026')).toBe(
      'upload/reports/2026',
    );
    expect(bindingFolderOf('FTP', '/reports', '/reports/2026')).toBe('2026');
    expect(bindingFolderOf('NFS', '/mnt/data', '/mnt/data/a/b')).toBe('a/b');
    expect(bindingFolderOf('SMB', 'docs\\reports', 'docs\\reports\\2026')).toBe('reports/2026');
  });

  it("treats no directory, or the group's own path, as the whole group", () => {
    expect(bindingFolderOf('SMB', '/docs/reports', null)).toBe('');
    expect(bindingFolderOf('SMB', '/docs/reports', 'docs/reports')).toBe('');
    expect(bindingFolderOf('SFTP', '/upload', '/upload')).toBe('');
    expect(bindingFolderOf('FTP', '/reports', '/reports')).toBe('');
  });

  it('gives up on a directory outside the group rather than binding the wrong folder', () => {
    expect(bindingFolderOf('FTP', '/reports', '/other/2026')).toBe('');
  });
});

describe('folderTrail', () => {
  it('walks from the group path down to the folder, each step written like the folder', () => {
    expect(folderTrail('', 'a/b')).toEqual([
      { name: 'a', folder: 'a' },
      { name: 'b', folder: 'a/b' },
    ]);
    expect(folderTrail('reports', 'reports/2026/q1')).toEqual([
      { name: '2026', folder: 'reports/2026' },
      { name: 'q1', folder: 'reports/2026/q1' },
    ]);
    expect(folderTrail('reports', '')).toEqual([]);
    expect(folderTrail('reports', 'reports')).toEqual([]);
  });
});

describe('docFailureNote', () => {
  const note = (
    status: number,
    file_metadata: Parameters<typeof docFailureNote>[0]['file_metadata'],
  ) => docFailureNote({ status, file_metadata }, localize);

  it('names the time limit a timed-out document ran past', () => {
    expect(
      note(4, {
        failure_reason: 'processing_timeout',
        failure_detail: { timeout_minutes: 45 },
      }),
    ).toEqual({
      label: 'com_ui_tars_kb_failure_timeout',
      detail: 'com_ui_tars_kb_failure_timeout_detail 45',
    });
    expect(note(4, { failure_reason: 'processing_timeout' })?.detail).toBe(
      'com_ui_tars_kb_failure_timeout_detail 60',
    );
  });

  it('explains a document whose process ended part way through', () => {
    expect(note(4, { failure_reason: 'processing_interrupted' })?.label).toBe(
      'com_ui_tars_kb_failure_interrupted',
    );
  });

  it('says nothing for a parse failure, an unknown reason, or a document that is not failed', () => {
    expect(note(4, null)).toBeNull();
    expect(note(4, { failure_reason: 'something_else' })).toBeNull();
    expect(note(2, { failure_reason: 'processing_timeout' })).toBeNull();
  });
});
