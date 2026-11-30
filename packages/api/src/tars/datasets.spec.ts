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

  it('lists the whole tree, waiting as long as sys_config FILE_SERVER_TIMEOUT_SECONDS says', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (url) => {
      const path = new URL(String(url)).pathname;
      if (path === '/api/settings/list_sys_configs') {
        return buildResponse(200, [
          { key: 'FILE_SERVER_TIMEOUT_SECONDS', value: '240', status: 'active' },
        ]);
      }
      if (path === '/api/dataset_file_system/get_dataset_file_systems') {
        return buildResponse(200, {
          dataset_file_systems: [{ id: 'fs-1', mount_type: 'SMB', host: 'nas', path: 'docs' }],
        });
      }
      return buildResponse(200, { files: ['docs/a.pdf', 'docs/2026/b.pdf'] });
    });
    const timers = jest.spyOn(global, 'setTimeout');

    const files = await fetchTarsFileSystemFiles('user-1', 'kb-1', 'fs-1', BASE_URL);

    expect(files).toEqual(['docs/a.pdf', 'docs/2026/b.pdf']);
    const testCall = fetchMock.mock.calls.findIndex(([url]) =>
      String(url).endsWith('/api/dataset_file_system/test_connection'),
    );
    expect(bodyOf(fetchMock, testCall)).not.toHaveProperty('depth');
    expect(timers.mock.calls.map(([, ms]) => ms)).toContain(240000);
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
        is_sync_all: true,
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
      is_sync_all: true,
      status: 'warning',
    });
  });

  it('leaves the mode unknown when pwc_tars predates the switch', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { message: '檔案同步完成', total_updated: 0 }));

    await expect(
      refreshTarsFileSystemDataset('user-1', 'kb-1', 'fs-1', {}, BASE_URL),
    ).resolves.toMatchObject({ is_sync_all: null, deleted_count: 0, status: 'success' });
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

  /** Omitting it lets pwc_tars apply its own WEBSITE_MAX_TOKENS default. */
  it('leaves chunk_size out when the caller did not choose one', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(buildResponse(200, { dataset_websites: { id: 'w-1' } }));

    await importTarsWebsiteDataset(
      'user-1',
      { knowledgeBaseId: 'kb-1', name: 'Docs', url: 'https://x.test' },
      BASE_URL,
    );

    expect(bodyOf(fetchMock)).not.toHaveProperty('chunk_size');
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
