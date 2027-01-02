import { TARS_FILE_SERVER_TIMEOUT, TARS_FILE_SYSTEM_LINK_CANCELING } from 'librechat-data-provider';
import type {
  TTarsDocumentFailureReason,
  TTarsFileSystemFileListing,
  TTarsFileSystemSyncResult,
  TTarsFileSystemSyncInput,
  TTarsFileModifiedRange,
  TTarsDatasetFileSystemLink,
  TTarsDatasetDatabase,
  TTarsDatasetWebsite,
  TTarsDatasetLimits,
  TTarsDocument,
} from 'librechat-data-provider';
import type { TranslationKeys, useLocalize } from '~/hooks';
import { relayedError, relayedStatus } from '../helpers';

/** pwc_tars `Document.status` codes (backend `sys_const.py`). */
export const DOC_STATUS = {
  uploaded: 0,
  processing: 1,
  completed: 2,
  failed: 4,
} as const;

export interface StatusMeta {
  labelKey: TranslationKeys;
  className: string;
  /**
   * PwC's palette has no green — `--pwc-success` is amber, the same family as
   * `--pwc-warning` — so colour alone cannot separate "processing" from
   * "completed". Processing carries a spinner instead, which reads as motion
   * regardless of hue.
   */
  spinning?: boolean;
}

const STATUS_META: Record<number, StatusMeta> = {
  [DOC_STATUS.uploaded]: {
    labelKey: 'com_ui_tars_kb_status_uploaded',
    className: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-300',
  },
  [DOC_STATUS.processing]: {
    labelKey: 'com_ui_tars_kb_status_processing',
    className:
      'bg-pwc-orange-100 text-pwc-orange-700 dark:bg-pwc-orange-900/40 dark:text-pwc-orange-300',
    spinning: true,
  },
  [DOC_STATUS.completed]: {
    labelKey: 'com_ui_tars_kb_status_completed',
    className: 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-300',
  },
  [DOC_STATUS.failed]: {
    labelKey: 'com_ui_tars_kb_status_failed',
    className: 'bg-pwc-danger/10 text-pwc-danger',
  },
};

export const docStatusMeta = (status: number | null | undefined): StatusMeta =>
  STATUS_META[status ?? DOC_STATUS.uploaded] ?? STATUS_META[DOC_STATUS.uploaded];

export const isProcessing = (status: number | null | undefined): boolean =>
  status === DOC_STATUS.uploaded || status === DOC_STATUS.processing;

/** pwc_tars's default `DOCUMENT_PROCESSING_TIMEOUT_MINUTES`, for a record that names no limit. */
const DEFAULT_PROCESSING_TIMEOUT_MINUTES = 60;

const FAILURE_KEYS: Record<
  TTarsDocumentFailureReason,
  { label: TranslationKeys; detail: TranslationKeys }
> = {
  processing_timeout: {
    label: 'com_ui_tars_kb_failure_timeout',
    detail: 'com_ui_tars_kb_failure_timeout_detail',
  },
  processing_interrupted: {
    label: 'com_ui_tars_kb_failure_interrupted',
    detail: 'com_ui_tars_kb_failure_interrupted_detail',
  },
};

export interface DocFailureNote {
  label: string;
  detail: string;
}

/**
 * Why a failed document stopped, when pwc_tars gave up on it rather than the
 * parser failing: it ran past the time limit, or the process handling it ended.
 */
export const docFailureNote = (
  doc: Pick<TTarsDocument, 'status' | 'file_metadata'>,
  localize: Localize,
): DocFailureNote | null => {
  const reason = doc.file_metadata?.failure_reason;
  if (doc.status !== DOC_STATUS.failed || reason == null || !(reason in FAILURE_KEYS)) {
    return null;
  }
  const keys = FAILURE_KEYS[reason as TTarsDocumentFailureReason];
  const minutes =
    doc.file_metadata?.failure_detail?.timeout_minutes ?? DEFAULT_PROCESSING_TIMEOUT_MINUTES;
  return { label: localize(keys.label), detail: localize(keys.detail, { 0: String(minutes) }) };
};

/**
 * Websites and document groups use a different scale from documents: pwc_tars
 * stores 1 for enabled and 0 for imported-but-inactive on those rows.
 */
export const enabledStatusMeta = (status: number | null | undefined): StatusMeta =>
  status === 1
    ? {
        labelKey: 'com_ui_tars_kb_ds_enabled',
        className: 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-300',
      }
    : {
        labelKey: 'com_ui_tars_kb_ds_disabled',
        className: 'bg-surface-tertiary text-text-secondary',
      };

export const isCanceling = (link: Pick<TTarsDatasetFileSystemLink, 'status'>): boolean =>
  link.status === TARS_FILE_SYSTEM_LINK_CANCELING;

/** A document group also shows work pwc_tars is doing on it: importing, or clearing a canceled import. */
export const fileSystemStatusMeta = (
  link: Pick<TTarsDatasetFileSystemLink, 'status' | 'is_importing'>,
): StatusMeta => {
  if (isCanceling(link)) {
    return {
      labelKey: 'com_ui_tars_kb_ds_canceling',
      className: 'bg-pwc-danger/10 text-pwc-danger',
      spinning: true,
    };
  }
  if (link.is_importing === true) {
    return { ...STATUS_META[DOC_STATUS.processing], labelKey: 'com_ui_tars_kb_ds_importing' };
  }
  return enabledStatusMeta(link.status);
};

/**
 * What may be uploaded into a knowledge base: pwc_tars' `SysConst.ALLOWED_EXTENSIONS`
 * plus `markdown`, sent as `md` ({@link documentUploadForm}). pwc_tars drops any other
 * file and still answers as if it had taken it, so the forms hold those back.
 */
const UPLOAD_EXTENSIONS = [
  'pdf',
  'doc',
  'docx',
  'ppt',
  'pptx',
  'rtf',
  'xls',
  'xlsx',
  'csv',
  'txt',
  'md',
  'markdown',
  'mdx',
  'json',
  'xml',
  'html',
  'htm',
  'mp3',
  'wav',
  'm4a',
  'webm',
  'aac',
  'mp4',
];

/** For a file input's `accept`. It only narrows the picker; {@link unsupportedFiles} decides. */
export const UPLOAD_ACCEPT = UPLOAD_EXTENSIONS.map((extension) => `.${extension}`).join(',');

export const UPLOAD_TYPES_LABEL = UPLOAD_EXTENSIONS.join(', ');

const extensionOf = (name: string): string =>
  name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';

/** The names among `files` of a type that cannot be uploaded, each once. */
export const unsupportedFiles = (files: string[]): string[] => [
  ...new Set(files.filter((name) => !UPLOAD_EXTENSIONS.includes(extensionOf(name)))),
];

/** pwc_tars takes Markdown as `.md` only, so a `.markdown` file goes up under that name. */
const sentFileName = (name: string): string =>
  extensionOf(name) === 'markdown' ? `${name.slice(0, name.lastIndexOf('.'))}.md` : name;

/** What a file becomes on the way in; every other file keeps its name. */
const CONVERTED_EXTENSIONS: Record<string, string> = {
  doc: 'docx',
  ppt: 'pdf',
  pptx: 'pdf',
  markdown: 'md',
};

/** The name pwc_tars stores a file under, given its name or its path on the file server. */
export const storedFileName = (file: string): string => {
  const name = file.slice(file.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  const converted = CONVERTED_EXTENSIONS[name.slice(dot + 1).toLowerCase()];
  return dot > 0 && converted != null ? `${name.slice(0, dot)}.${converted}` : name;
};

export interface DocumentNames {
  uploaded: Set<string>;
  grouped: Set<string>;
}

/**
 * The file names a knowledge base holds, by how they came in. An upload never
 * replaces a document group's file, nor the other way round, so a name in both
 * is kept twice.
 */
export const documentNamesBySource = (
  documents: Pick<TTarsDocument, 'filename' | 'file_source'>[],
): DocumentNames => {
  const names: DocumentNames = { uploaded: new Set(), grouped: new Set() };
  documents.forEach(({ filename, file_source }) => {
    const source = file_source?.trim().toUpperCase();
    if (source) {
      names[source === 'MANUAL' ? 'uploaded' : 'grouped'].add(filename);
    }
  });
  return names;
};

/** The stored names among `files` that `taken` already holds, each once. */
export const sameNamesIn = (files: string[], taken: Set<string>): string[] => [
  ...new Set(files.map(storedFileName).filter((name) => taken.has(name))),
];

/**
 * Files picked together that pwc_tars would store under one name, grouped. It
 * refuses such an upload: the later file would overwrite the earlier one.
 */
export const clashingUploads = (files: string[]): string[][] => {
  const byStoredName = new Map<string, string[]>();
  files.forEach((file) => {
    const stored = storedFileName(file);
    byStoredName.set(stored, [...(byStoredName.get(stored) ?? []), file]);
  });
  return [...byStoredName.values()].filter((group) => group.length > 1);
};

/** What a file is uploaded with unless the uploader changes it. */
export const UPLOAD_DEFAULTS = { chunkSize: 300, overlap: 50, processImages: true } as const;

export interface UploadEntry {
  file: File;
  chunkSize: number;
  overlap: number;
}

export const uploadEntryOf = (file: File): UploadEntry => ({
  file,
  chunkSize: UPLOAD_DEFAULTS.chunkSize,
  overlap: UPLOAD_DEFAULTS.overlap,
});

/** The multipart form a knowledge base's document upload takes. */
export const documentUploadForm = (
  entries: UploadEntry[],
  {
    processImages = UPLOAD_DEFAULTS.processImages,
    levelId,
    tags,
  }: { processImages?: boolean; levelId?: string | null; tags?: string } = {},
): FormData => {
  const data = new FormData();
  entries.forEach(({ file }) => data.append('files', file, sentFileName(file.name)));
  data.append('processImages', String(processImages));
  if (levelId != null) {
    data.append('dataSecurityLevelId', levelId);
  }
  if (tags) {
    data.append('tags', tags);
  }
  /** pwc_tars converts a file first, then looks its settings up by the name it is stored under. */
  data.append(
    'fileSettings',
    JSON.stringify(
      Object.fromEntries(
        entries.map(({ file, chunkSize, overlap }) => [
          storedFileName(file.name),
          { chunkSize, overlap },
        ]),
      ),
    ),
  );
  return data;
};

/** Matches the name filter on every tab: case-insensitive, name only. */
export const matchesName = (name: string | null | undefined, search: string): boolean => {
  const query = search.trim().toLowerCase();
  return query === '' || (name ?? '').toLowerCase().includes(query);
};

export const websiteLabel = (website: TTarsDatasetWebsite): string =>
  website.name ?? website.url ?? website.id;

export const fileSystemLabel = (link: TTarsDatasetFileSystemLink): string =>
  link.name ?? link.dataset_file_system_id;

/** How a database connection identifies itself when its name is not enough. */
export const databaseTarget = (database: TTarsDatasetDatabase): string => {
  const parts = [database.db_type, database.host, database.database_name].filter(
    (part) => part != null && part !== '',
  );
  return parts.length > 0 ? parts.join(' · ') : '—';
};

/** What pwc_tars chunks a group's new files with when its binding recorded nothing (`schedule_job`). */
export const FILE_SYSTEM_DEFAULT_CHUNK = { chunkSize: 1000, overlap: 100 } as const;

/** The chunking a binding recorded at import, falling back to pwc_tars' default for older bindings. */
export const recordedChunk = (link: TTarsDatasetFileSystemLink) => ({
  chunkSize: link.chunk_size ?? FILE_SYSTEM_DEFAULT_CHUNK.chunkSize,
  overlap: link.overlap_size ?? FILE_SYSTEM_DEFAULT_CHUNK.overlap,
  recorded: link.chunk_size != null,
});

export type Localize = ReturnType<typeof useLocalize>;

/**
 * Why a file server's files could not be listed. A timeout names how long it
 * waited (sys_config sets it); a reason pwc_tars or the file server gave reads
 * as given; anything else, the route's English fallback included, reads as
 * "could not reach the source".
 */
export const fileListingError = (error: unknown, localize: Localize): string => {
  const status = relayedStatus(error);
  if (status === 504) {
    const waited = (error as { response?: { data?: { timeoutSeconds?: number } } })?.response?.data
      ?.timeoutSeconds;
    return localize('com_ui_tars_kb_ds_list_timeout', {
      0: String(waited ?? TARS_FILE_SERVER_TIMEOUT.defaultSeconds),
      1: TARS_FILE_SERVER_TIMEOUT.key,
      2: String(TARS_FILE_SERVER_TIMEOUT.maxSeconds),
    });
  }
  const reason = status != null && status !== 500 ? relayedError(error) : undefined;
  return reason ?? localize('com_ui_tars_kb_ds_connect_failed');
};

/**
 * How a listing of a group's files stopped early: past the limit it found more
 * than can be listed, out of time it found some and did not finish.
 */
export const fileListingCutShort = (
  listing: Pick<TTarsFileSystemFileListing, 'stoppedBy' | 'found' | 'limit' | 'elapsedSeconds'>,
  localize: Localize,
): string =>
  listing.stoppedBy === 'time'
    ? localize('com_ui_tars_kb_ds_listing_unfinished', {
        0: String(listing.elapsedSeconds),
        1: String(listing.found),
      })
    : localize('com_ui_tars_kb_ds_too_many_files', { 0: String(listing.limit) });

const pathSegments = (path: string | null | undefined): string[] =>
  (path ?? '').replace(/\\/g, '/').split('/').filter(Boolean);

/**
 * A group's own path written the way pwc_tars writes import paths: SMB counts
 * from the share, SFTP from `/`, FTP and NFS from the group's path itself.
 */
export const listingRootOf = (
  protocol: string | null | undefined,
  groupPath: string | null | undefined,
): string => {
  const kind = (protocol ?? '').toUpperCase();
  const segments = pathSegments(groupPath);
  if (kind === 'SMB') {
    return segments.slice(1).join('/');
  }
  return kind === 'SFTP' ? segments.join('/') : '';
};

/** A stored directory written from the listing root: pwc_tars puts the share, or the group's path, in front. */
const folderFromDirectory = (
  kind: string,
  groupPath: string | null | undefined,
  directory: string[],
) => {
  if (kind === 'SMB') {
    return directory.slice(1).join('/');
  }
  if (kind === 'SFTP') {
    return directory.join('/');
  }
  const base = pathSegments(groupPath);
  const inside = base.every((segment, index) => directory[index] === segment);
  return inside ? directory.slice(base.length).join('/') : '';
};

/**
 * The folder a binding's stored directory is, written the way the folder picker
 * and the import write it; `''` is the group's own path.
 */
export const bindingFolderOf = (
  protocol: string | null | undefined,
  groupPath: string | null | undefined,
  directoryPath: string | null | undefined,
): string => {
  const directory = pathSegments(directoryPath);
  if (directory.length === 0) {
    return '';
  }
  const kind = (protocol ?? '').toUpperCase();
  const folder = folderFromDirectory(kind, groupPath, directory);
  return folder === listingRootOf(kind, groupPath) ? '' : folder;
};

/** The folders from the group's own path (`root`) down to `folder`, each written like `folder`. */
export const folderTrail = (root: string, folder: string): { name: string; folder: string }[] => {
  if (folder === '' || folder === root) {
    return [];
  }
  const relative =
    root !== '' && folder.startsWith(`${root}/`) ? folder.slice(root.length + 1) : folder;
  const names = relative.split('/').filter(Boolean);
  return names.map((name, index) => {
    const tail = names.slice(0, index + 1).join('/');
    return { name, folder: root === '' ? tail : `${root}/${tail}` };
  });
};

/**
 * The folder a binding reads from. A binding without one takes the file
 * server's whole path, which is named when the server is still listed here.
 */
export const boundFolderLabel = (
  link: TTarsDatasetFileSystemLink,
  sourcePath: string | null | undefined,
  localize: Localize,
): string => {
  if (link.directory_path != null && link.directory_path !== '') {
    return link.directory_path;
  }
  if (sourcePath != null && sourcePath !== '') {
    return localize('com_ui_tars_kb_ds_whole_source_path', { 0: sourcePath });
  }
  return localize('com_ui_tars_kb_ds_whole_source');
};

export const recordedChunkLabel = (
  link: TTarsDatasetFileSystemLink,
  localize: Localize,
): string => {
  const { chunkSize, overlap, recorded } = recordedChunk(link);
  const values = `${chunkSize} / ${overlap}`;
  return recorded ? values : localize('com_ui_tars_kb_ds_chunk_default', { 0: values });
};

/** The chunking bounds every upload form enforces, from pwc_tars' `sys_config` limits. */
export const chunkSettingsInvalid = (
  chunkSize: number,
  overlap: number,
  limits: TTarsDatasetLimits,
): boolean =>
  chunkSize < 1 ||
  chunkSize > limits.max_chunk_size ||
  overlap < 0 ||
  overlap > limits.max_overlap ||
  overlap >= chunkSize;

/** How many same-named files, and how many failures and notices, one sync toast lists. */
const SYNC_DETAIL_LIMIT = 5;

export interface SyncToast {
  message: string;
  status: 'success' | 'warning';
}

/** Dates asked for that the group does not have after the sync; left out, none were asked for. */
const datesNotSaved = (
  result: TTarsFileSystemSyncResult,
  { modifiedFrom, modifiedTo }: TTarsFileModifiedRange,
): boolean =>
  (modifiedFrom ?? result.file_modified_from ?? '') !== (result.file_modified_from ?? '') ||
  (modifiedTo ?? result.file_modified_to ?? '') !== (result.file_modified_to ?? '');

/**
 * The toast a finished sync leaves: what it did, how many new files the group's
 * update dates left out, whether a requested switch to sync everything and new
 * dates took, which files now sit beside an upload of the same name, then
 * pwc_tars's own reasons for failed files and deferred deletions. The switch and
 * the dates only count as made when pwc_tars reports the group with them, so an
 * older pwc_tars that ignores them says so.
 */
export const syncResultToast = (
  result: TTarsFileSystemSyncResult,
  requested: TTarsFileSystemSyncInput,
  localize: Localize,
): SyncToast => {
  const requestedSyncAll = requested.syncAll === true;
  const switchFailed = requestedSyncAll && result.is_sync_all !== true;
  const datesFailed = datesNotSaved(result, requested);
  const details = [
    ...result.failed_files.map(({ file, reason }) =>
      localize('com_ui_tars_kb_ds_sync_failed_file', { 0: file, 1: reason }),
    ),
    ...result.deletion_notices,
  ];
  const hidden = details.length - SYNC_DETAIL_LIMIT;
  const sameNames = result.same_name_files;
  const listedNames = sameNames.slice(0, SYNC_DETAIL_LIMIT).join(', ');
  const lines = [
    localize('com_ui_tars_kb_ds_sync_done', {
      0: String(result.total_updated),
      1: String(result.total_failed),
      2: String(result.deleted_count),
    }),
    result.skipped_by_date > 0
      ? localize('com_ui_tars_kb_ds_sync_dated', { 0: String(result.skipped_by_date) })
      : null,
    result.skipped_unknown_time > 0
      ? localize('com_ui_tars_kb_ds_sync_unknown_time', {
          0: String(result.skipped_unknown_time),
        })
      : null,
    datesFailed ? localize('com_ui_tars_kb_ds_sync_dates_failed') : null,
    requestedSyncAll
      ? localize(
          switchFailed ? 'com_ui_tars_kb_ds_sync_switch_failed' : 'com_ui_tars_kb_ds_sync_switched',
        )
      : null,
    sameNames.length > 0
      ? localize('com_ui_tars_kb_ds_sync_same_name', {
          0: String(sameNames.length),
          1: sameNames.length > SYNC_DETAIL_LIMIT ? `${listedNames}…` : listedNames,
        })
      : null,
    ...details.slice(0, SYNC_DETAIL_LIMIT),
    hidden > 0 ? localize('com_ui_tars_kb_ds_sync_more', { 0: String(hidden) }) : null,
  ];
  return {
    message: lines.filter((line): line is string => line != null).join('\n'),
    status:
      result.status === 'warning' ||
      result.total_failed > 0 ||
      sameNames.length > 0 ||
      switchFailed ||
      datesFailed
        ? 'warning'
        : 'success',
  };
};

/** `Intl` handles the units; this only keeps the call sites short. */
export const formatCount = (value: number | null | undefined): string =>
  (value ?? 0).toLocaleString();

/** The day only, in the reader's locale; the table shows the full time on hover. */
export const formatDate = (value: string | null | undefined, locale: string): string => {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleDateString(locale, { year: 'numeric', month: '2-digit', day: '2-digit' });
};
