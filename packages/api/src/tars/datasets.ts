import type {
  TTarsFileSystemFolder,
  TTarsFileListingStop,
  TTarsFileListingFilter,
  TTarsFileModifiedRange,
  TTarsFileSystemSyncInput,
  TTarsFileSystemSyncResult,
  TTarsFileSystemFileListing,
  TTarsFileSystemSyncFailure,
} from 'librechat-data-provider';
import type { TarsDocument, TarsKnowledgeBase } from './knowledge';
import { getTarsFileServerTimeoutSeconds } from './fileServerTimeout';
import { tarsFetch } from './client';

/**
 * Crawling, downloading and embedding all happen inside the pwc_tars request,
 * which budgets 250s for the summary step alone. The default client timeout
 * would abandon a job that is still running and about to succeed.
 */
const INGEST_TIMEOUT_MS = 300000;

/**
 * Importing a document group downloads every chosen file and reads its
 * metadata before pwc_tars answers; its own form waits 600s for that.
 */
const FILE_SERVER_IMPORT_TIMEOUT_MS = 600000;

/** Listing a database's tables opens a real connection, which can be slow. */
const CONNECT_TIMEOUT_MS = 60000;

/** A website dataset bound to a knowledge base (`DatasetWebsite.to_json()`). */
export interface TarsDatasetWebsite {
  id: string;
  name: string | null;
  description: string | null;
  url: string | null;
  status: number | null;
  size: number | null;
  word_count: number | null;
  tokens: number | null;
  /** Characters per chunk; `null` on a site stored without a setting. */
  chunk_size: number | null;
  /** `null` on sites imported before pwc_tars stored it (split without overlap). */
  chunk_overlap?: number | null;
  tags: string | null;
  website_metatype: string | null;
  /** Both injected by `prepare_data` from the knowledge-base relation. */
  llm_model?: string | null;
  data_security_level_id?: string | null;
  created_by: string | null;
  created_at: string | null;
  updated_by: string | null;
  updated_at: string | null;
}

/**
 * A database connection, with every credential removed.
 *
 * pwc_tars' `DatasetSQL.to_json()` serialises the whole row — `password` and
 * `connection_string` included — so the fields are listed explicitly here
 * rather than spread, making it impossible to widen the shape by accident.
 */
export interface TarsDatasetDatabase {
  id: string;
  name: string;
  description: string | null;
  db_type: string | null;
  host: string | null;
  port: number | null;
  database_name: string | null;
  schema: string | null;
  service_name: string | null;
  sid: string | null;
  status: number | null;
  allowed_km_ids: string[];
  /** Both injected by `prepare_data` from the knowledge-base relation. */
  llm_model?: string | null;
  created_by: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/** A document-group link between a knowledge base and a file server. */
export interface TarsDatasetFileSystemLink {
  id: string;
  knowledge_base_id: string;
  dataset_file_system_id: string;
  name: string | null;
  status: number | null;
  llm_model: string | null;
  schedule_id: string | null;
  is_sync_all: boolean | null;
  is_upload_only: boolean | null;
  /** An import is still bringing files in from the source. Older pwc_tars versions leave it out. */
  is_importing?: boolean;
  /**
   * The directory this knowledge base bound when it imported the group, which
   * scheduled syncs stay inside. `null` binds the file server's whole path.
   */
  directory_path: string | null;
  /** Chunking chosen at import, which syncs apply to files they find new. `null` predates the setting. */
  chunk_size: number | null;
  overlap_size: number | null;
  /** The update dates (`YYYY-MM-DD`) new files must fall in; `null` is open-ended. */
  file_modified_from?: string | null;
  file_modified_to?: string | null;
  data_security_level_id?: string | null;
  created_by: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/** A file server that document groups can be imported from, without its password. */
export interface TarsFileSystemSource {
  id: string;
  name: string;
  description: string | null;
  mount_type: string | null;
  host: string | null;
  port: number | null;
  path: string | null;
  host_name: string | null;
  status: number | null;
  allowed_km_ids: string[];
  /**
   * Only filled when listed for one knowledge base: the directory that base
   * bound, or `null` when it binds the whole path or has not imported the group.
   */
  directory_path?: string | null;
  created_by: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/** System-wide ceilings the upload forms must respect (`sys_config`). */
export interface TarsDatasetLimits {
  max_upload_counts: number;
  max_chunk_size: number;
  max_overlap: number;
}

export interface TarsDatasetStats {
  document_count: number;
  total_word_count: number;
  total_token_count: number;
  /** API datasets are listed nowhere else, so the count keeps them visible. */
  api_count: number;
}

/** Everything the knowledge-base detail page needs, in one call. */
export interface TarsKnowledgeBaseDatasets {
  knowledge_base: TarsKnowledgeBase | null;
  documents: TarsDocument[];
  websites: TarsDatasetWebsite[];
  databases: TarsDatasetDatabase[];
  file_systems: TarsDatasetFileSystemLink[];
  /** Connections this knowledge base is allowed to bind, already-bound ones included. */
  available_databases: TarsDatasetDatabase[];
  limits: TarsDatasetLimits;
  stats: TarsDatasetStats;
}

export interface TarsRawDatabase extends TarsDatasetDatabase {
  password?: string;
  connection_string?: string;
  username?: string;
  extra_params?: string;
}

/**
 * The stored row as pwc_tars serialises it. `to_dict()` includes the file
 * server's account and password, so nothing may hand this to a client.
 */
export interface TarsRawFileSystem extends TarsFileSystemSource {
  password?: string;
  account?: string;
}

interface PrepareDatasetsResponse {
  knowledge_base?: TarsKnowledgeBase;
  documents?: TarsDocument[];
  dataset_websites?: TarsDatasetWebsite[];
  dataset_apis?: unknown[];
  dataset_sqls?: TarsRawDatabase[];
  dataset_file_systems?: TarsDatasetFileSystemLink[];
  all_dataset_sqls?: TarsRawDatabase[];
  document_count?: number;
  total_word_count?: number;
  total_token_count?: number;
  max_upload_counts?: number;
  max_chunk_size?: number;
  max_overlap?: number;
}

/**
 * Copies only the fields the UI needs. pwc_tars sends the stored password and
 * connection string on every database row; neither belongs in a browser.
 */
export const toSafeDatabase = (row: TarsRawDatabase): TarsDatasetDatabase => ({
  id: row.id,
  name: row.name,
  description: row.description ?? null,
  db_type: row.db_type ?? null,
  host: row.host ?? null,
  port: row.port ?? null,
  database_name: row.database_name ?? null,
  schema: row.schema ?? null,
  service_name: row.service_name ?? null,
  sid: row.sid ?? null,
  status: row.status ?? null,
  allowed_km_ids: row.allowed_km_ids ?? [],
  llm_model: row.llm_model ?? null,
  created_by: row.created_by ?? null,
  created_at: row.created_at ?? null,
  updated_at: row.updated_at ?? null,
});

/** Same reasoning as `toSafeDatabase`: the file-server password never leaves here. */
export const toSafeFileSystem = (row: TarsRawFileSystem): TarsFileSystemSource => ({
  id: row.id,
  name: row.name,
  description: row.description ?? null,
  mount_type: row.mount_type ?? null,
  host: row.host ?? null,
  port: row.port ?? null,
  path: row.path ?? null,
  host_name: row.host_name ?? null,
  status: row.status ?? null,
  allowed_km_ids: row.allowed_km_ids ?? [],
  directory_path: row.directory_path ?? null,
  created_by: row.created_by ?? null,
  created_at: row.created_at ?? null,
  updated_at: row.updated_at ?? null,
});

/**
 * The five dataset kinds a knowledge base holds
 * (`GET /api/knowledge_detail/prepare_data`).
 */
export async function fetchTarsKnowledgeBaseDatasets(
  tarsId: string,
  knowledgeBaseId: string,
  baseUrl?: string,
): Promise<TarsKnowledgeBaseDatasets> {
  const data = await tarsFetch<PrepareDatasetsResponse>('/api/knowledge_detail/prepare_data', {
    query: { user_id: tarsId, knowledge_base_ids: knowledgeBaseId },
    baseUrl,
  });

  return {
    knowledge_base: data?.knowledge_base ?? null,
    documents: data?.documents ?? [],
    websites: data?.dataset_websites ?? [],
    databases: (data?.dataset_sqls ?? []).map(toSafeDatabase),
    file_systems: data?.dataset_file_systems ?? [],
    available_databases: (data?.all_dataset_sqls ?? []).map(toSafeDatabase),
    limits: {
      max_upload_counts: data?.max_upload_counts ?? 5,
      max_chunk_size: data?.max_chunk_size ?? 30000,
      max_overlap: data?.max_overlap ?? 300,
    },
    stats: {
      document_count: data?.document_count ?? 0,
      total_word_count: data?.total_word_count ?? 0,
      total_token_count: data?.total_token_count ?? 0,
      api_count: (data?.dataset_apis ?? []).length,
    },
  };
}

export interface TarsWebsiteImportInput {
  knowledgeBaseId: string;
  name: string;
  url: string;
  description?: string;
  /** pwc_tars treats 1 as enabled, 0 as imported-but-inactive. */
  enabled?: boolean;
  /**
   * Characters per chunk (100–5000) and shared between neighbours (below the
   * size). Left out, pwc_tars uses the site's stored setting, then its default.
   */
  chunkSize?: number;
  chunkOverlap?: number;
}

/**
 * Crawls a site and imports it as a dataset
 * (`POST /api/knowledge_detail/import_website_dataset`).
 */
export async function importTarsWebsiteDataset(
  tarsId: string,
  input: TarsWebsiteImportInput,
  baseUrl?: string,
): Promise<TarsDatasetWebsite | null> {
  const data = await tarsFetch<{ dataset_websites?: TarsDatasetWebsite }>(
    '/api/knowledge_detail/import_website_dataset',
    {
      method: 'POST',
      timeoutMs: INGEST_TIMEOUT_MS,
      baseUrl,
      body: {
        user_id: tarsId,
        knowledge_base_id: input.knowledgeBaseId,
        name: input.name,
        url: input.url,
        description: input.description ?? '',
        status: input.enabled === false ? 0 : 1,
        ...(input.chunkSize != null ? { chunk_size: input.chunkSize } : {}),
        ...(input.chunkOverlap != null ? { chunk_overlap: input.chunkOverlap } : {}),
      },
    },
  );
  return data?.dataset_websites ?? null;
}

/** Renames or re-describes a website dataset. The URL is not editable. */
export async function updateTarsWebsiteDataset(
  tarsId: string,
  websiteId: string,
  update: { name: string; description?: string },
  baseUrl?: string,
): Promise<TarsDatasetWebsite | null> {
  const data = await tarsFetch<{ dataset_websites?: TarsDatasetWebsite }>(
    '/api/knowledge_detail/update_dataset_website',
    {
      method: 'POST',
      baseUrl,
      body: {
        user_id: tarsId,
        dataset_website_id: websiteId,
        name: update.name,
        description: update.description ?? '',
      },
    },
  );
  return data?.dataset_websites ?? null;
}

/** Deletes a website dataset along with its chunks and vectors. */
export async function deleteTarsWebsiteDataset(
  tarsId: string,
  knowledgeBaseId: string,
  websiteId: string,
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/knowledge_detail/delete_dataset_website', {
    method: 'POST',
    baseUrl,
    body: {
      user_id: tarsId,
      knowledge_base_id: knowledgeBaseId,
      dataset_website_id: websiteId,
    },
  });
}

/** The tables and views a database connection exposes. */
export interface TarsDatabaseTables {
  tables: string[];
  views: string[];
}

/**
 * Lists a connection's tables (`POST /api/dataset_sql/test_connection`).
 *
 * That endpoint wants the credentials in its body, so the connection is read
 * here — where pwc_tars still sends the password — rather than asking the
 * browser to hold one and hand it back.
 */
export async function fetchTarsDatabaseTables(
  tarsId: string,
  knowledgeBaseId: string,
  datasetSqlId: string,
  baseUrl?: string,
): Promise<TarsDatabaseTables> {
  const prepared = await tarsFetch<PrepareDatasetsResponse>('/api/knowledge_detail/prepare_data', {
    query: { user_id: tarsId, knowledge_base_ids: knowledgeBaseId },
    baseUrl,
  });
  const connection = (prepared?.all_dataset_sqls ?? []).find((row) => row.id === datasetSqlId);
  if (connection == null) {
    throw new Error(`pwc_tars has no database connection ${datasetSqlId}`);
  }

  const data = await tarsFetch<{ data?: Partial<TarsDatabaseTables> }>(
    '/api/dataset_sql/test_connection',
    {
      method: 'POST',
      timeoutMs: CONNECT_TIMEOUT_MS,
      baseUrl,
      body: {
        host: connection.host,
        port: connection.port,
        username: connection.username,
        password: connection.password,
        database_name: connection.database_name,
        db_type: connection.db_type,
        service_name: connection.service_name,
        sid: connection.sid,
      },
    },
  );
  return { tables: data?.data?.tables ?? [], views: data?.data?.views ?? [] };
}

/**
 * Binds a database's chosen tables to a knowledge base
 * (`POST /api/knowledge_detail/bind_db_to_km`). Re-binding with a different
 * table list is how pwc_tars adjusts an existing binding.
 */
export async function bindTarsDatabase(
  tarsId: string,
  knowledgeBaseId: string,
  datasetSqlId: string,
  tables: string[],
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/knowledge_detail/bind_db_to_km', {
    method: 'POST',
    timeoutMs: INGEST_TIMEOUT_MS,
    baseUrl,
    body: {
      user_id: tarsId,
      knowledge_base_id: knowledgeBaseId,
      dataset_sql_id: datasetSqlId,
      tables,
    },
  });
}

/** Removes the binding. The connection itself is left in place. */
export async function unbindTarsDatabase(
  tarsId: string,
  knowledgeBaseId: string,
  datasetSqlId: string,
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/knowledge_detail/disconnect_sql_km', {
    method: 'POST',
    baseUrl,
    body: {
      user_id: tarsId,
      knowledge_base_id: knowledgeBaseId,
      dataset_sql_id: datasetSqlId,
    },
  });
}

/** The tables currently bound, for pre-ticking the table picker. */
export async function fetchTarsBoundTables(
  tarsId: string,
  knowledgeBaseId: string,
  datasetSqlId: string,
  baseUrl?: string,
): Promise<string[]> {
  const data = await tarsFetch<{ tables?: string[] }>('/api/knowledge_detail/get_bind_tables', {
    query: {
      user_id: tarsId,
      knowledge_base_id: knowledgeBaseId,
      dataset_sql_id: datasetSqlId,
    },
    baseUrl,
  });
  return data?.tables ?? [];
}

/** The schema description the text-to-SQL prompt is built from. */
export interface TarsDatabasePrompt {
  id: string;
  dataset_sql_id: string;
  knowledge_base_id: string;
  tables: string | null;
  llm_table_info: string | null;
  llm_model: string | null;
}

export async function fetchTarsDatabasePrompt(
  knowledgeBaseId: string,
  datasetSqlId: string,
  baseUrl?: string,
): Promise<TarsDatabasePrompt> {
  return tarsFetch<TarsDatabasePrompt>('/api/knowledge_detail/get_km_to_sql_prompt', {
    query: { knowledge_base_id: knowledgeBaseId, dataset_sql_id: datasetSqlId },
    baseUrl,
  });
}

/** Keyed by the binding's id, which `fetchTarsDatabasePrompt` returns. */
export async function updateTarsDatabasePrompt(
  tarsId: string,
  bindingId: string,
  tableInfo: string,
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/knowledge_detail/update_km_to_sql_prompt', {
    method: 'POST',
    baseUrl,
    body: { id: bindingId, user_id: tarsId, new_table_info: tableInfo },
  });
}

/**
 * The file servers this knowledge base may import a document group from
 * (`GET /api/dataset_file_system/get_dataset_file_systems`). pwc_tars filters
 * by `allowed_km_ids` unless the caller is an admin.
 */
export async function fetchTarsFileSystemSources(
  tarsId: string,
  knowledgeBaseId: string,
  baseUrl?: string,
): Promise<TarsFileSystemSource[]> {
  const data = await tarsFetch<{ dataset_file_systems?: TarsRawFileSystem[] }>(
    '/api/dataset_file_system/get_dataset_file_systems',
    { query: { user_id: tarsId, knowledge_base_ids: knowledgeBaseId }, baseUrl },
  );
  return (data?.dataset_file_systems ?? []).map(toSafeFileSystem);
}

/** A group's connection as pwc_tars stores it; the credentials never leave this server. */
async function fetchRawFileSystemSource(
  tarsId: string,
  knowledgeBaseId: string,
  fileSystemId: string,
  baseUrl?: string,
): Promise<TarsRawFileSystem> {
  const sources = await tarsFetch<{ dataset_file_systems?: TarsRawFileSystem[] }>(
    '/api/dataset_file_system/get_dataset_file_systems',
    { query: { user_id: tarsId, knowledge_base_ids: knowledgeBaseId }, baseUrl },
  );
  const source = (sources?.dataset_file_systems ?? []).find((row) => row.id === fileSystemId);
  if (source == null) {
    throw new Error(`pwc_tars has no file system ${fileSystemId}`);
  }
  return source;
}

/** A group's update dates as pwc_tars takes them; blank is open-ended. */
interface RawModifiedRange {
  file_modified_from?: string;
  file_modified_to?: string;
}

/** Left out unless a date is given, since pwc_tars then keeps the group's own dates. */
const modifiedRangeBody = ({
  modifiedFrom,
  modifiedTo,
}: TTarsFileModifiedRange): RawModifiedRange =>
  modifiedFrom == null && modifiedTo == null
    ? {}
    : { file_modified_from: modifiedFrom ?? '', file_modified_to: modifiedTo ?? '' };

/** What `test_connection` answers for a folder of a group (`folder`, `limit_files`, `depth`). */
interface RawFolderReading {
  files?: string[];
  modified_times?: (string | null)[];
  date_filtered?: boolean;
  skipped_by_date?: number;
  skipped_unknown_time?: number;
  folder?: string;
  root_folder?: string;
  too_many?: boolean;
  stopped_by?: TTarsFileListingStop | null;
  found?: number;
  limit?: number;
  elapsed_seconds?: number;
  folders?: string[];
  folder_count?: number;
  file_count?: number;
}

/** Reads a folder of a group through `POST /api/dataset_file_system/test_connection`. */
async function readGroupFolder(
  tarsId: string,
  knowledgeBaseId: string,
  fileSystemId: string,
  request: { folder: string } & (({ limit_files: true } & RawModifiedRange) | { depth: 1 }),
  baseUrl?: string,
): Promise<RawFolderReading | undefined> {
  const source = await fetchRawFileSystemSource(tarsId, knowledgeBaseId, fileSystemId, baseUrl);
  const timeoutSeconds = await getTarsFileServerTimeoutSeconds();
  return tarsFetch<RawFolderReading>('/api/dataset_file_system/test_connection', {
    method: 'POST',
    timeoutMs: timeoutSeconds * 1000,
    baseUrl,
    body: {
      protocol: source.mount_type,
      host: source.host,
      port: source.port,
      path: source.path,
      account: source.account,
      password: source.password,
      hostname: source.host_name,
      is_sync_all: true,
      ...request,
    },
  });
}

/**
 * The files of one folder of a group, for picking what to import. pwc_tars
 * stops once there are more than `MAX_FILES_LIMIT` (no more can be picked at
 * once) or its wait runs out, and then reports only how many it found, so a
 * share of hundreds of thousands of files answers in seconds. Only files updated
 * inside the dates asked for count towards that limit. An older pwc_tars lists
 * everything and reports nothing more, so no file has a known update time.
 */
export async function fetchTarsFileSystemFiles(
  tarsId: string,
  knowledgeBaseId: string,
  fileSystemId: string,
  { folder = '', ...range }: TTarsFileListingFilter = {},
  baseUrl?: string,
): Promise<TTarsFileSystemFileListing> {
  const data = await readGroupFolder(
    tarsId,
    knowledgeBaseId,
    fileSystemId,
    { folder, limit_files: true, ...modifiedRangeBody(range) },
    baseUrl,
  );
  const files = data?.files ?? [];
  return {
    files,
    modifiedTimes: files.map((_, index) => data?.modified_times?.[index] ?? null),
    dateFiltered: data?.date_filtered === true,
    skippedByDate: data?.skipped_by_date ?? 0,
    skippedUnknownTime: data?.skipped_unknown_time ?? 0,
    folder: data?.folder ?? folder,
    rootFolder: data?.root_folder ?? '',
    tooMany: data?.too_many === true,
    stoppedBy: data?.stopped_by ?? null,
    found: data?.found ?? files.length,
    limit: data?.limit ?? files.length,
    elapsedSeconds: data?.elapsed_seconds ?? 0,
  };
}

/** One folder of a group, one level deep, for choosing the folder to bind. */
export async function fetchTarsFileSystemFolder(
  tarsId: string,
  knowledgeBaseId: string,
  fileSystemId: string,
  folder = '',
  baseUrl?: string,
): Promise<TTarsFileSystemFolder> {
  const data = await readGroupFolder(
    tarsId,
    knowledgeBaseId,
    fileSystemId,
    { folder, depth: 1 },
    baseUrl,
  );
  const folders = data?.folders ?? [];
  const files = data?.files ?? [];
  return {
    folder: data?.folder ?? folder,
    rootFolder: data?.root_folder ?? '',
    folders,
    folderCount: data?.folder_count ?? folders.length,
    files,
    fileCount: data?.file_count ?? files.length,
  };
}

/** One file to import, by the path the file server reported, with its chunk overrides. */
export interface TarsFileSystemImportFile {
  path: string;
  chunkSize?: number;
  overlap?: number;
}

export interface TarsFileSystemImportInput extends TTarsFileModifiedRange {
  knowledgeBaseId: string;
  fileSystemId: string;
  name: string;
  /** Import everything under the path rather than the listed selection. */
  syncAll?: boolean;
  /** Store the files without chunking or embedding them. */
  uploadOnly?: boolean;
  /**
   * Travels as a list and becomes pwc_tars' path-keyed `file_settings` only
   * here: the server's request sanitizer drops every object key containing
   * `.`, which is every file name.
   */
  files?: TarsFileSystemImportFile[];
  /**
   * The group's own chunking, recorded on the binding: pwc_tars applies it to
   * files a sync-all import or a scheduled sync picks up beyond `files`.
   */
  chunkSize?: number;
  overlap?: number;
  /**
   * A folder as the file listing reported it, relative to the server's path.
   * Binds the group to it, so imports and scheduled syncs stay inside; blank
   * binds the whole path.
   */
  selectedFolder?: string;
  tags?: string;
  /** Edit mode: re-point this existing association instead of creating a new one. */
  existingAssociationId?: string;
  /** The new group's level; files it brings in inherit it. Ignored in edit mode. */
  dataSecurityLevelId?: string;
}

/** Imports a document group (`POST /api/knowledge_detail/upload_file_server_files`). */
export async function importTarsFileSystemDataset(
  tarsId: string,
  input: TarsFileSystemImportInput,
  baseUrl?: string,
): Promise<{ background: boolean }> {
  /**
   * pwc_tars answers 202 once the binding exists and imports in the background, so the group is
   * listed, and can be canceled, from the first file on. A version without `background` still does
   * that only when taking everything.
   */
  const data = await tarsFetch<{ background?: boolean }>(
    '/api/knowledge_detail/upload_file_server_files',
    {
      method: 'POST',
      timeoutMs: FILE_SERVER_IMPORT_TIMEOUT_MS,
      baseUrl,
      body: {
        user_id: tarsId,
        knowledge_base_id: input.knowledgeBaseId,
        dataset_file_system_id: input.fileSystemId,
        name: input.name,
        is_sync_all: input.syncAll === true,
        is_upload_only: input.uploadOnly === true,
        background: true,
        file_settings: Object.fromEntries(
          (input.files ?? []).map(({ path, chunkSize, overlap }) => [path, { chunkSize, overlap }]),
        ),
        /** Left out unless given, so pwc_tars records no setting and keeps its 1000/100 default. */
        ...(input.chunkSize != null ? { chunk_size: input.chunkSize } : {}),
        ...(input.overlap != null ? { overlap: input.overlap } : {}),
        ...modifiedRangeBody(input),
        selected_folder: input.selectedFolder ?? '',
        tags: input.tags ?? '',
        ...(input.existingAssociationId
          ? { existing_association_id: input.existingAssociationId }
          : {}),
        ...(input.dataSecurityLevelId ? { data_security_level_id: input.dataSecurityLevelId } : {}),
      },
    },
  );
  return { background: data?.background === true };
}

/** The parts of pwc_tars's sync reply the knowledge-base page reports. */
interface RawFileSystemSyncResult {
  status?: string;
  total_updated?: number;
  total_failed?: number;
  failed_files?: TTarsFileSystemSyncFailure[];
  deleted_count?: number | null;
  deletion_notices?: string[];
  same_name_files?: string[];
  is_sync_all?: boolean;
  file_modified_from?: string | null;
  file_modified_to?: string | null;
  skipped_by_date?: number;
  skipped_unknown_time?: number;
}

/**
 * Brings a document group in line with its source
 * (`POST /api/knowledge_detail/refresh_file_server_files`): changed files are
 * re-imported, files gone from the source are removed, and new files come in
 * only when the group syncs everything and they fall inside its update dates,
 * which this sync may change. pwc_tars reads the connection itself,
 * so only the ids travel; `associationId` picks which of the group's
 * associations (directories) to sync. `syncAll` switches a selected-files
 * group to sync everything, which imports the whole source, so it gets the
 * import's time budget.
 */
export async function refreshTarsFileSystemDataset(
  tarsId: string,
  knowledgeBaseId: string,
  fileSystemId: string,
  input: TTarsFileSystemSyncInput = {},
  baseUrl?: string,
): Promise<TTarsFileSystemSyncResult> {
  const data = await tarsFetch<RawFileSystemSyncResult>(
    '/api/knowledge_detail/refresh_file_server_files',
    {
      method: 'POST',
      timeoutMs: input.syncAll === true ? FILE_SERVER_IMPORT_TIMEOUT_MS : INGEST_TIMEOUT_MS,
      baseUrl,
      body: {
        user_id: tarsId,
        knowledge_base_id: knowledgeBaseId,
        dataset_file_system_id: fileSystemId,
        ...(input.associationId ? { association_id: input.associationId } : {}),
        new_file_chunk_size: input.chunkSize ?? 1000,
        new_file_overlap_size: input.overlap ?? 100,
        ...(input.syncAll === true ? { sync_all: true } : {}),
        ...modifiedRangeBody(input),
      },
    },
  );
  const failed = data?.failed_files ?? [];
  return {
    total_updated: data?.total_updated ?? 0,
    total_failed: data?.total_failed ?? failed.length,
    failed_files: failed,
    deleted_count: data?.deleted_count ?? 0,
    deletion_notices: data?.deletion_notices ?? [],
    same_name_files: data?.same_name_files ?? [],
    is_sync_all: typeof data?.is_sync_all === 'boolean' ? data.is_sync_all : null,
    file_modified_from: data?.file_modified_from ?? null,
    file_modified_to: data?.file_modified_to ?? null,
    skipped_by_date: data?.skipped_by_date ?? 0,
    skipped_unknown_time: data?.skipped_unknown_time ?? 0,
    status: data?.status === 'warning' ? 'warning' : 'success',
  };
}

/**
 * Deletes every existing document in one association (records, chunks and
 * vectors) and re-downloads and re-imports everything from the source file
 * server (`POST /api/knowledge_detail/rebuild_file_server_files`). Destructive
 * and irreversible — pwc_tars rejects it with 409 while any document in the
 * association is still actively processing. Per-file chunk/overlap settings are
 * preserved by source path on the pwc_tars side; the values here only apply
 * to files the source server has never held before.
 */
export async function rebuildTarsFileSystemDataset(
  tarsId: string,
  knowledgeBaseId: string,
  fileSystemId: string,
  chunk: { associationId?: string; chunkSize?: number; overlap?: number } = {},
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/knowledge_detail/rebuild_file_server_files', {
    method: 'POST',
    timeoutMs: INGEST_TIMEOUT_MS,
    baseUrl,
    body: {
      user_id: tarsId,
      knowledge_base_id: knowledgeBaseId,
      dataset_file_system_id: fileSystemId,
      ...(chunk.associationId ? { association_id: chunk.associationId } : {}),
      new_file_chunk_size: chunk.chunkSize ?? 1000,
      new_file_overlap_size: chunk.overlap ?? 100,
    },
  });
}

/** Reprocesses every unfinished document in one association (`reupload_batch_file`). */
export async function reprocessTarsFileSystemDataset(
  tarsId: string,
  knowledgeBaseId: string,
  fileSystemId: string,
  options: { associationId?: string } = {},
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/knowledge_detail/reupload_batch_file', {
    method: 'POST',
    timeoutMs: INGEST_TIMEOUT_MS,
    baseUrl,
    body: {
      user_id: tarsId,
      knowledge_base_id: knowledgeBaseId,
      dataset_file_system_id: fileSystemId,
      ...(options.associationId ? { association_id: options.associationId } : {}),
    },
  });
}

/**
 * Cancels a document group's import (`POST /api/dataset_file_system/cancel_import`).
 *
 * pwc_tars stops every upload and processing step of the association, then
 * removes everything it brought in (documents, chunks, vectors, files) and the
 * association itself. It answers 202 before that removal is done, so the
 * association stays listed as canceling until it is.
 */
export async function cancelTarsFileSystemImport(
  tarsId: string,
  knowledgeBaseId: string,
  fileSystemId: string,
  associationId: string,
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/dataset_file_system/cancel_import', {
    method: 'POST',
    timeoutMs: INGEST_TIMEOUT_MS,
    baseUrl,
    body: {
      user_id: tarsId,
      knowledge_base_id: knowledgeBaseId,
      dataset_file_system_id: fileSystemId,
      association_id: associationId,
    },
  });
}

/** Unlinks one association of a document group, deleting the documents it brought in. */
export async function unlinkTarsFileSystemDataset(
  tarsId: string,
  knowledgeBaseId: string,
  fileSystemId: string,
  options: { associationId?: string } = {},
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/dataset_file_system/unlink_file_system', {
    method: 'POST',
    timeoutMs: INGEST_TIMEOUT_MS,
    baseUrl,
    body: {
      user_id: tarsId,
      knowledge_base_id: knowledgeBaseId,
      dataset_file_system_id: fileSystemId,
      ...(options.associationId ? { association_id: options.associationId } : {}),
    },
  });
}

/**
 * Deletes several datasets at once
 * (`POST /api/knowledge_detail/batch_delete_datasets`).
 *
 * pwc_tars answers 202 and does the work on a background thread, so a caller
 * must refetch rather than treat the response as "deleted". An association
 * that still has a file processing is skipped there and only logged, so it
 * stays linked until it is unlinked again.
 */
export async function batchDeleteTarsDatasets(
  tarsId: string,
  knowledgeBaseId: string,
  ids: {
    documentIds?: string[];
    websiteIds?: string[];
    databaseIds?: string[];
    fileSystemAssociationIds?: string[];
  },
  baseUrl?: string,
): Promise<void> {
  await tarsFetch('/api/knowledge_detail/batch_delete_datasets', {
    method: 'POST',
    baseUrl,
    body: {
      user_id: tarsId,
      knowledge_base_id: knowledgeBaseId,
      document_ids: ids.documentIds ?? [],
      dataset_website_ids: ids.websiteIds ?? [],
      dataset_sql_ids: ids.databaseIds ?? [],
      dataset_api_ids: [],
      dataset_file_system_ids: [],
      dataset_file_system_association_ids: ids.fileSystemAssociationIds ?? [],
    },
  });
}

/**
 * One crawled slice of a website (`ChunkWebsite.to_json()`).
 *
 * The same shape as a document chunk apart from what it belongs to — pwc_tars
 * keeps the two in separate tables, so the identifying pair differs.
 */
export interface TarsWebsiteChunk {
  id: string;
  website_id: string;
  url: string | null;
  position: number;
  content: string;
  word_count: number | null;
  tokens: number | null;
  keywords: string | null;
  hit_count: number | null;
  enabled: boolean | null;
  status: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface TarsWebsiteChunkPage {
  website: TarsDatasetWebsite | null;
  chunks: TarsWebsiteChunk[];
  totalChunks: number;
}

/**
 * Every chunk of one website dataset
 * (`GET /api/knowledge_detail/get_website_chunk`).
 *
 * Unpaged, like the document equivalent: pwc_tars returns the whole set and
 * the client pages through it.
 */
export async function fetchTarsWebsiteChunks(
  tarsId: string,
  websiteId: string,
  baseUrl?: string,
): Promise<TarsWebsiteChunkPage> {
  const data = await tarsFetch<Partial<TarsWebsiteChunkPage>>(
    '/api/knowledge_detail/get_website_chunk',
    { query: { user_id: tarsId, website_id: websiteId }, baseUrl },
  );
  const chunks = data?.chunks ?? [];
  return {
    website: data?.website ?? null,
    chunks,
    totalChunks: data?.totalChunks ?? chunks.length,
  };
}
