jest.mock('@librechat/data-schemas', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
  },
}));

import {
  fetchTarsKnowledgeBaseDatasets,
  fetchTarsDatabaseTables,
  fetchTarsFileSystemSources,
  fetchTarsFileSystemFiles,
  fetchTarsFileSystemFolder,
  cancelTarsFileSystemImport,
  importTarsFileSystemDataset,
  refreshTarsFileSystemDataset,
  importTarsWebsiteDataset,
  batchDeleteTarsDatasets,
  unbindTarsDatabase,
  fetchTarsWebsiteChunks,
} from './datasets';
import { invalidateTarsSysConfigCache } from './sysconfig';

const BASE_URL = 'http://tars.test';

const buildResponse = (status: number, body: unknown): Response =>
  ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  }) as Response;

const bodyOf = (fetchMock: jest.SpyInstance, call = 0): Record<string, unknown> =>
  JSON.parse(String(fetchMock.mock.calls[call][1]?.body));

describe('fetchTarsKnowledgeBaseDatasets', () => {
  afterEach(() => jest.restoreAllMocks());

  it('strips credentials off every database row', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        knowledge_base: { id: 'kb-1', name: 'HR' },
        dataset_sqls: [
          {
            id: 'db-1',
            name: 'warehouse',
            host: 'db.internal',
            port: 5432,
            database_name: 'hr',
            username: 'svc_hr',
            password: 'hunter2',
            connection_string: 'postgresql://svc_hr:hunter2@db.internal/hr',
            extra_params: 'sslmode=require',
            db_type: 'POSTGRESQL',
          },
        ],
        all_dataset_sqls: [
          { id: 'db-2', name: 'sales', password: 'also-secret', db_type: 'MYSQL' },
        ],
      }),
    );

    const result = await fetchTarsKnowledgeBaseDatasets('user-1', 'kb-1', BASE_URL);

    const serialised = JSON.stringify(result);
    expect(serialised).not.toContain('hunter2');
    expect(serialised).not.toContain('also-secret');
    expect(serialised).not.toContain('svc_hr');
    expect(result.databases[0]).not.toHaveProperty('password');
    expect(result.databases[0]).not.toHaveProperty('connection_string');
    expect(result.available_databases[0]).not.toHaveProperty('password');
    /** The identifying fields still have to survive the copy. */
    expect(result.databases[0].host).toBe('db.internal');
    expect(result.databases[0].db_type).toBe('POSTGRESQL');
  });

  /** Without these the upload forms would validate against invented numbers. */
  it('falls back to pwc_tars defaults when the limits are absent', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, {}));

    const result = await fetchTarsKnowledgeBaseDatasets('user-1', 'kb-1', BASE_URL);

    expect(result.limits).toEqual({
      max_upload_counts: 5,
      max_chunk_size: 30000,
      max_overlap: 300,
    });
  });

  /** API datasets have no tab, so the count is the only thing keeping them visible. */
  it('reports how many API datasets are bound', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { dataset_apis: [{ id: 'a' }, { id: 'b' }] }));

    const result = await fetchTarsKnowledgeBaseDatasets('user-1', 'kb-1', BASE_URL);

    expect(result.stats.api_count).toBe(2);
  });
});

describe('fetchTarsDatabaseTables', () => {
  afterEach(() => jest.restoreAllMocks());

  it('reads the stored credentials server-side and never returns them', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        buildResponse(200, {
          all_dataset_sqls: [
            {
              id: 'db-1',
              name: 'warehouse',
              host: 'db.internal',
              port: 5432,
              username: 'svc_hr',
              password: 'hunter2',
              database_name: 'hr',
              db_type: 'POSTGRESQL',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        buildResponse(200, { data: { tables: ['employee'], views: ['v_headcount'] } }),
      );

    const result = await fetchTarsDatabaseTables('user-1', 'kb-1', 'db-1', BASE_URL);

    expect(bodyOf(fetchMock, 1)).toMatchObject({ username: 'svc_hr', password: 'hunter2' });
    expect(result).toEqual({ tables: ['employee'], views: ['v_headcount'] });
  });

  it('refuses to guess when the connection is not one the caller may use', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { all_dataset_sqls: [] }));

    await expect(fetchTarsDatabaseTables('user-1', 'kb-1', 'db-9', BASE_URL)).rejects.toThrow(
      'db-9',
    );
  });
});

describe('fetchTarsFileSystemSources', () => {
  afterEach(() => jest.restoreAllMocks());

  it('strips the file-server password', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        dataset_file_systems: [
          {
            id: 'fs-1',
            name: 'reports',
            mount_type: 'SFTP',
            host: 'files.internal',
            account: 'svc',
            password: 'sftp-secret',
          },
        ],
      }),
    );

    const sources = await fetchTarsFileSystemSources('user-1', 'kb-1', BASE_URL);

    expect(JSON.stringify(sources)).not.toContain('sftp-secret');
    expect(sources[0]).not.toHaveProperty('account');
    expect(sources[0].mount_type).toBe('SFTP');
  });

  it('keeps the directory this knowledge base bound', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        dataset_file_systems: [
          { id: 'fs-1', name: 'reports', mount_type: 'SMB', directory_path: 'public/2026' },
          { id: 'fs-2', name: 'archive', mount_type: 'FTP' },
        ],
      }),
    );

    const sources = await fetchTarsFileSystemSources('user-1', 'kb-1', BASE_URL);

    expect(sources.map((source) => source.directory_path)).toEqual(['public/2026', null]);
  });
});

describe('fetchTarsFileSystemFiles', () => {
  beforeEach(() => {
    process.env.TARS_AUTH_URL = BASE_URL;
    invalidateTarsSysConfigCache();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.TARS_AUTH_URL;
    invalidateTarsSysConfigCache();
  });

  /** pwc_tars answers the sys_config read, the group lookup, then the folder read with `reading`. */
  const answer = (reading: Record<string, unknown>) =>
    jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
      const path = new URL(String(url)).pathname;
      if (path === '/api/settings/list_sys_configs') {
        return buildResponse(200, [
          { key: 'FILE_SERVER_TIMEOUT_SECONDS', value: '240', status: 'active' },
        ]);
      }
      if (path === '/api/dataset_file_system/get_dataset_file_systems') {
        return buildResponse(200, {
          dataset_file_systems: [
            { id: 'fs-1', mount_type: 'SMB', host: 'nas', path: '/docs/reports', password: 'pw' },
          ],
        });
      }
      return buildResponse(200, reading);
    });

  const readingBody = (fetchMock: jest.SpyInstance) =>
    bodyOf(
      fetchMock,
      fetchMock.mock.calls.findIndex(([url]) =>
        String(url).endsWith('/api/dataset_file_system/test_connection'),
      ),
    );

  it('lists one folder, stopping at MAX_FILES_LIMIT and waiting as long as sys_config says', async () => {
    const fetchMock = answer({
      files: ['reports/2026/a.pdf'],
      modified_times: ['2026-01-15T11:08:00+08:00'],
      date_filtered: false,
      skipped_by_date: 0,
      skipped_unknown_time: 0,
      folder: 'reports/2026',
      root_folder: 'reports',
      too_many: false,
      stopped_by: null,
      found: 1,
      limit: 1500,
      elapsed_seconds: 0,
    });
    const timers = jest.spyOn(global, 'setTimeout');

    const listing = await fetchTarsFileSystemFiles(
      'user-1',
      'kb-1',
      'fs-1',
      { folder: 'reports/2026' },
      BASE_URL,
    );

    expect(listing).toEqual({
      files: ['reports/2026/a.pdf'],
      modifiedTimes: ['2026-01-15T11:08:00+08:00'],
      dateFiltered: false,
      skippedByDate: 0,
      skippedUnknownTime: 0,
      folder: 'reports/2026',
      rootFolder: 'reports',
      tooMany: false,
      stoppedBy: null,
      found: 1,
      limit: 1500,
      elapsedSeconds: 0,
    });
    expect(readingBody(fetchMock)).toMatchObject({
      path: '/docs/reports',
      password: 'pw',
      is_sync_all: true,
      limit_files: true,
      folder: 'reports/2026',
    });
    expect(readingBody(fetchMock)).not.toHaveProperty('depth');
    expect(readingBody(fetchMock)).not.toHaveProperty('file_modified_from');
    expect(timers.mock.calls.map(([, ms]) => ms)).toContain(240000);
  });

  it('counts only files updated inside the dates asked for', async () => {
    const fetchMock = answer({
      files: ['reports/new.pdf'],
      modified_times: ['2026-01-15T11:08:00+08:00'],
      date_filtered: true,
      skipped_by_date: 4210,
      skipped_unknown_time: 3,
      folder: 'reports',
      root_folder: 'reports',
      too_many: false,
      stopped_by: null,
      found: 1,
      limit: 1500,
      elapsed_seconds: 2,
    });

    const listing = await fetchTarsFileSystemFiles(
      'user-1',
      'kb-1',
      'fs-1',
      { modifiedFrom: '2016-01-01' },
      BASE_URL,
    );

    expect(readingBody(fetchMock)).toMatchObject({
      folder: '',
      file_modified_from: '2016-01-01',
      file_modified_to: '',
    });
    expect(listing).toMatchObject({
      files: ['reports/new.pdf'],
      dateFiltered: true,
      skippedByDate: 4210,
      skippedUnknownTime: 3,
    });
  });

  it('reports how many files a crowded folder holds instead of listing them', async () => {
    answer({
      files: [],
      folder: 'reports',
      root_folder: 'reports',
      too_many: true,
      stopped_by: 'limit',
      found: 1501,
      limit: 1500,
      elapsed_seconds: 3,
    });

    const listing = await fetchTarsFileSystemFiles('user-1', 'kb-1', 'fs-1', {}, BASE_URL);

    expect(listing).toMatchObject({
      files: [],
      tooMany: true,
      stoppedBy: 'limit',
      found: 1501,
      limit: 1500,
    });
  });

  it('reads an older pwc_tars that lists everything and says nothing more', async () => {
    answer({ files: ['a.pdf', 'b.pdf'] });

    const listing = await fetchTarsFileSystemFiles('user-1', 'kb-1', 'fs-1', {}, BASE_URL);

    expect(listing).toEqual({
      files: ['a.pdf', 'b.pdf'],
      modifiedTimes: [null, null],
      dateFiltered: false,
      skippedByDate: 0,
      skippedUnknownTime: 0,
      folder: '',
      rootFolder: '',
      tooMany: false,
      stoppedBy: null,
      found: 2,
      limit: 2,
      elapsedSeconds: 0,
    });
  });

  it('reads a folder one level deep for choosing the folder to bind', async () => {
    const fetchMock = answer({
      folders: ['2026'],
      folder_count: 1,
      files: ['q1.pdf'],
      file_count: 1,
      folder: 'reports',
      root_folder: 'reports',
    });

    const folder = await fetchTarsFileSystemFolder('user-1', 'kb-1', 'fs-1', '', BASE_URL);

    expect(folder).toEqual({
      folder: 'reports',
      rootFolder: 'reports',
      folders: ['2026'],
      folderCount: 1,
      files: ['q1.pdf'],
      fileCount: 1,
    });
    expect(readingBody(fetchMock)).toMatchObject({ depth: 1, folder: '' });
    expect(readingBody(fetchMock)).not.toHaveProperty('limit_files');
  });

  it('refuses a group this knowledge base may not use', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(buildResponse(200, { dataset_file_systems: [] }));

    await expect(fetchTarsFileSystemFolder('user-1', 'kb-1', 'fs-9', '', BASE_URL)).rejects.toThrow(
      'pwc_tars has no file system fs-9',
    );
  });
});

describe('cancelTarsFileSystemImport', () => {
  afterEach(() => jest.restoreAllMocks());

  it('names the one association to stop and clear', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(202, { association_id: 'a-1' }));

    await cancelTarsFileSystemImport('user-1', 'kb-1', 'fs-1', 'a-1', BASE_URL);

    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE_URL}/api/dataset_file_system/cancel_import`);
    expect(bodyOf(fetchMock)).toEqual({
      user_id: 'user-1',
      knowledge_base_id: 'kb-1',
      dataset_file_system_id: 'fs-1',
      association_id: 'a-1',
    });
  });
});

describe('importTarsFileSystemDataset', () => {
  afterEach(() => jest.restoreAllMocks());

  it('records the chunking and bound folder on the binding', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { message: 'ok' }));

    await importTarsFileSystemDataset(
      'user-1',
      {
        knowledgeBaseId: 'kb-1',
        fileSystemId: 'fs-1',
        name: 'Reports',
        syncAll: true,
        chunkSize: 800,
        overlap: 80,
        selectedFolder: 'finance/2026',
      },
      BASE_URL,
    );

    expect(bodyOf(fetchMock)).toMatchObject({
      dataset_file_system_id: 'fs-1',
      is_sync_all: true,
      chunk_size: 800,
      overlap: 80,
      selected_folder: 'finance/2026',
    });
  });

  it('says when pwc_tars took everything to import in the background', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(buildResponse(202, { background: true, association_id: 'a-1' }))
      .mockResolvedValueOnce(buildResponse(200, { message: 'done' }));
    const input = { knowledgeBaseId: 'kb-1', fileSystemId: 'fs-1', name: 'Reports' };

    await expect(
      importTarsFileSystemDataset('user-1', { ...input, syncAll: true }, BASE_URL),
    ).resolves.toEqual({
      background: true,
    });
    await expect(importTarsFileSystemDataset('user-1', input, BASE_URL)).resolves.toEqual({
      background: false,
    });
  });

  it('asks for a background import of picked files too', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(202, { background: true }));

    await expect(
      importTarsFileSystemDataset(
        'user-1',
        {
          knowledgeBaseId: 'kb-1',
          fileSystemId: 'fs-1',
          name: 'Reports',
          files: [{ path: 'a.txt', chunkSize: 1000, overlap: 100 }],
        },
        BASE_URL,
      ),
    ).resolves.toEqual({ background: true });
    expect(bodyOf(fetchMock)).toMatchObject({ is_sync_all: false, background: true });
  });

  it('sends the new group level only when one is chosen', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { message: 'ok' }));
    const input = { knowledgeBaseId: 'kb-1', fileSystemId: 'fs-1', name: 'Reports' };

    await importTarsFileSystemDataset('user-1', input, BASE_URL);
    expect(bodyOf(fetchMock)).not.toHaveProperty('data_security_level_id');

    fetchMock.mockClear();
    await importTarsFileSystemDataset('user-1', { ...input, dataSecurityLevelId: '1' }, BASE_URL);
    expect(bodyOf(fetchMock)).toHaveProperty('data_security_level_id', '1');
  });

  it("keys pwc_tars' file_settings by each file's reported path", async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { message: 'ok' }));

    await importTarsFileSystemDataset(
      'user-1',
      {
        knowledgeBaseId: 'kb-1',
        fileSystemId: 'fs-1',
        name: 'Reports',
        files: [
          { path: 'test2/demo_ftp.txt', chunkSize: 1000, overlap: 100 },
          { path: 'sample_ftp.docx', chunkSize: 500, overlap: 50 },
        ],
      },
      BASE_URL,
    );

    expect(bodyOf(fetchMock).file_settings).toEqual({
      'test2/demo_ftp.txt': { chunkSize: 1000, overlap: 100 },
      'sample_ftp.docx': { chunkSize: 500, overlap: 50 },
    });
  });

  /** pwc_tars keeps an edited group's own dates when it is sent neither. */
  it('sends the update dates only when given, a blank side as open-ended', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(202, { background: true }));
    const input = { knowledgeBaseId: 'kb-1', fileSystemId: 'fs-1', name: 'Reports' };

    await importTarsFileSystemDataset('user-1', input, BASE_URL);
    await importTarsFileSystemDataset(
      'user-1',
      { ...input, modifiedFrom: '2016-01-01', modifiedTo: '' },
      BASE_URL,
    );
    await importTarsFileSystemDataset(
      'user-1',
      { ...input, modifiedFrom: '', modifiedTo: '' },
      BASE_URL,
    );

    expect(bodyOf(fetchMock, 0)).not.toHaveProperty('file_modified_from');
    expect(bodyOf(fetchMock, 0)).not.toHaveProperty('file_modified_to');
    expect(bodyOf(fetchMock, 1)).toMatchObject({
      file_modified_from: '2016-01-01',
      file_modified_to: '',
    });
    expect(bodyOf(fetchMock, 2)).toMatchObject({ file_modified_from: '', file_modified_to: '' });
  });

  /** Omitting them lets pwc_tars record no setting and fall back to its 1000/100 default. */
  it('binds the whole path and leaves chunking out when none was chosen', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { message: 'ok' }));

    await importTarsFileSystemDataset(
      'user-1',
      { knowledgeBaseId: 'kb-1', fileSystemId: 'fs-1', name: 'Reports' },
      BASE_URL,
    );

    const body = bodyOf(fetchMock);
    expect(body.selected_folder).toBe('');
    expect(body).not.toHaveProperty('chunk_size');
    expect(body).not.toHaveProperty('overlap');
  });
});

describe('refreshTarsFileSystemDataset', () => {
  afterEach(() => jest.restoreAllMocks());

  it('asks pwc_tars to switch to sync everything only when told to', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { status: 'success', is_sync_all: false }));

    await refreshTarsFileSystemDataset(
      'user-1',
      'kb-1',
      'fs-1',
      { associationId: 'assoc-1', chunkSize: 800, overlap: 80 },
      BASE_URL,
    );
    await refreshTarsFileSystemDataset(
      'user-1',
      'kb-1',
      'fs-1',
      { associationId: 'assoc-1', syncAll: true },
      BASE_URL,
    );

    expect(bodyOf(fetchMock, 0)).toEqual({
      user_id: 'user-1',
      knowledge_base_id: 'kb-1',
      dataset_file_system_id: 'fs-1',
      association_id: 'assoc-1',
      new_file_chunk_size: 800,
      new_file_overlap_size: 80,
    });
    expect(bodyOf(fetchMock, 1)).toMatchObject({ association_id: 'assoc-1', sync_all: true });
  });

  it('changes the update dates only when told to', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { status: 'success' }));

    await refreshTarsFileSystemDataset(
      'user-1',
      'kb-1',
      'fs-1',
      { associationId: 'assoc-1', modifiedFrom: '2016-01-01', modifiedTo: '2024-12-31' },
      BASE_URL,
    );

    expect(bodyOf(fetchMock)).toMatchObject({
      file_modified_from: '2016-01-01',
      file_modified_to: '2024-12-31',
    });
  });

  it("reports what the sync did in pwc_tars's own terms", async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        message: '檔案同步完成',
        status: 'warning',
        total_updated: 3,
        total_failed: 1,
        failed_files: [{ file: 'a.pdf', reason: '下載失敗' }],
        deleted_count: 2,
        deletion_notices: ['「b.pdf」：已延後刪除'],
        same_name_files: ['c.pdf'],
        is_sync_all: true,
        file_modified_from: '2016-01-01',
        file_modified_to: null,
        skipped_by_date: 342,
        skipped_unknown_time: 2,
        updated_files_info: [{ file_path: '/srv/a.pdf' }],
      }),
    );

    await expect(
      refreshTarsFileSystemDataset('user-1', 'kb-1', 'fs-1', { syncAll: true }, BASE_URL),
    ).resolves.toEqual({
      total_updated: 3,
      total_failed: 1,
      failed_files: [{ file: 'a.pdf', reason: '下載失敗' }],
      deleted_count: 2,
      deletion_notices: ['「b.pdf」：已延後刪除'],
      same_name_files: ['c.pdf'],
      is_sync_all: true,
      file_modified_from: '2016-01-01',
      file_modified_to: null,
      skipped_by_date: 342,
      skipped_unknown_time: 2,
      status: 'warning',
    });
  });

  it('leaves the mode unknown when pwc_tars predates the switch', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { message: '檔案同步完成', total_updated: 0 }));

    await expect(
      refreshTarsFileSystemDataset('user-1', 'kb-1', 'fs-1', {}, BASE_URL),
    ).resolves.toMatchObject({
      is_sync_all: null,
      deleted_count: 0,
      same_name_files: [],
      file_modified_from: null,
      skipped_by_date: 0,
      skipped_unknown_time: 0,
      status: 'success',
    });
  });
});

describe('importTarsWebsiteDataset', () => {
  afterEach(() => jest.restoreAllMocks());

  it('maps the enabled flag onto the numeric status pwc_tars stores', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { dataset_websites: { id: 'w-1', name: 'Docs' } }));

    await importTarsWebsiteDataset(
      'user-1',
      { knowledgeBaseId: 'kb-1', name: 'Docs', url: 'https://x.test', enabled: false },
      BASE_URL,
    );

    expect(bodyOf(fetchMock).status).toBe(0);
  });

  /** Omitting them lets pwc_tars use the site's stored settings, then its defaults. */
  it('leaves the chunk settings out when the caller did not choose them', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { dataset_websites: { id: 'w-1' } }));

    await importTarsWebsiteDataset(
      'user-1',
      { knowledgeBaseId: 'kb-1', name: 'Docs', url: 'https://x.test' },
      BASE_URL,
    );

    expect(bodyOf(fetchMock)).not.toHaveProperty('chunk_size');
    expect(bodyOf(fetchMock)).not.toHaveProperty('chunk_overlap');
  });

  /** An overlap of 0 is a real choice, not a missing value. */
  it('sends the chosen chunk size and overlap, zero included', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { dataset_websites: { id: 'w-1' } }));

    await importTarsWebsiteDataset(
      'user-1',
      {
        knowledgeBaseId: 'kb-1',
        name: 'Docs',
        url: 'https://x.test',
        chunkSize: 1200,
        chunkOverlap: 0,
      },
      BASE_URL,
    );

    expect(bodyOf(fetchMock)).toMatchObject({ chunk_size: 1200, chunk_overlap: 0 });
  });
});

describe('batchDeleteTarsDatasets', () => {
  afterEach(() => jest.restoreAllMocks());

  /** pwc_tars rejects the call outright unless every list is present. */
  it('always sends every id list', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(202, { message: 'started' }));

    await batchDeleteTarsDatasets('user-1', 'kb-1', { documentIds: ['d-1'] }, BASE_URL);

    expect(bodyOf(fetchMock)).toEqual({
      user_id: 'user-1',
      knowledge_base_id: 'kb-1',
      document_ids: ['d-1'],
      dataset_website_ids: [],
      dataset_sql_ids: [],
      dataset_api_ids: [],
      dataset_file_system_ids: [],
      dataset_file_system_association_ids: [],
    });
  });

  it('unlinks document groups by their association id', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(202, { message: 'started' }));

    await batchDeleteTarsDatasets(
      'user-1',
      'kb-1',
      { fileSystemAssociationIds: ['link-1', 'link-2'] },
      BASE_URL,
    );

    expect(bodyOf(fetchMock)).toMatchObject({
      document_ids: [],
      dataset_file_system_ids: [],
      dataset_file_system_association_ids: ['link-1', 'link-2'],
    });
  });
});

describe('unbindTarsDatabase', () => {
  afterEach(() => jest.restoreAllMocks());

  it('posts the ids pwc_tars needs to find the association', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { message: 'ok' }));

    await unbindTarsDatabase('user-1', 'kb-1', 'db-1', BASE_URL);

    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/knowledge_detail/disconnect_sql_km');
    expect(bodyOf(fetchMock)).toEqual({
      user_id: 'user-1',
      knowledge_base_id: 'kb-1',
      dataset_sql_id: 'db-1',
    });
  });
});

describe('fetchTarsWebsiteChunks', () => {
  afterEach(() => jest.restoreAllMocks());

  it('asks pwc_tars for one website by id', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      buildResponse(200, {
        website: { id: 'w-1', name: 'Docs' },
        chunks: [{ id: 'c-1', website_id: 'w-1', position: 0, content: 'hello' }],
        totalChunks: 1,
      }),
    );

    const page = await fetchTarsWebsiteChunks('user-1', 'w-1', BASE_URL);

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe('/api/knowledge_detail/get_website_chunk');
    expect(url.searchParams.get('website_id')).toBe('w-1');
    expect(page.chunks).toHaveLength(1);
  });

  /** pwc_tars omits the count on some paths; the list length is the fallback. */
  it('derives the total from the chunks when pwc_tars omits it', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { chunks: [{ id: 'c-1' }, { id: 'c-2' }] }));

    const page = await fetchTarsWebsiteChunks('user-1', 'w-1', BASE_URL);

    expect(page.totalChunks).toBe(2);
    expect(page.website).toBeNull();
  });
});
