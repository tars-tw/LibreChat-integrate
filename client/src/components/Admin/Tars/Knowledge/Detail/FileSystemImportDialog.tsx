import { useEffect, useId, useMemo, useState } from 'react';
import { Eye, Search } from 'lucide-react';
import {
  Alert,
  Button,
  Checkbox,
  Dropdown,
  Input,
  Label,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  Switch,
  useToastContext,
} from '@librechat/client';
import type {
  TTarsDocument,
  TTarsDatasetLimits,
  TTarsDataSecurityLevel,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import {
  sameNamesIn,
  storedFileName,
  fileListingError,
  fileListingCutShort,
  chunkSettingsInvalid,
  documentNamesBySource,
  FILE_SYSTEM_DEFAULT_CHUNK,
} from './helpers';
import { useImportTarsFileSystemMutation, useTarsFileSystemSourcesQuery } from '~/data-provider';
import { ANY_DATE, rangeOf, hasDates, modifiedStamp, modifiedProblem } from './dates';
import useTarsDropdownSearch from '~/hooks/Tars/useTarsDropdownSearch';
import ModifiedField, { ModifiedMatch } from './Modified';
import { SameNameTag, SameNameNotice } from './SameName';
import { useFolderFiles } from './listing';
import { relayedError } from '../helpers';
import FolderPicker from './FolderPicker';
import { LevelSelect } from './Level';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/** A listed file's folder, without a leading slash. */
const directoryOf = (file: string): string => {
  const cut = file.lastIndexOf('/');
  return cut === -1 ? '' : file.slice(0, cut).replace(/^\/+/, '');
};

const fileNameOf = (file: string): string => file.slice(file.lastIndexOf('/') + 1);

/** A file's own chunking where it departs from the group's; unset fields follow the group. */
type ChunkOverride = { chunkSize?: number; overlap?: number };

/**
 * Binds a document group to this knowledge base, the way pwc_tars' own form does.
 *
 * The folder picked here is recorded on the binding: the import and every
 * scheduled sync after it stay inside that folder. It is chosen one level at a
 * time, so a share of any size opens at once. Within it, either every file is
 * taken — later syncs then keep adding new ones — or only the files ticked, which
 * needs the folder listed; a folder holding more than can be ticked reports how
 * many files it found instead. Either way only files updated inside the dates set
 * here come in, and those dates are recorded for later syncs too.
 * The group's chunking is recorded as well, so files a sync finds later get the
 * same; a listed file can override it for itself. 只儲存不處理 chunks nothing,
 * so it hides every chunking field until it is switched off again.
 */
export default function FileSystemImportDialog({
  knowledgeBaseId,
  documents,
  levels,
  limits,
  onClose,
}: {
  knowledgeBaseId: string;
  documents: TTarsDocument[];
  levels: TTarsDataSecurityLevel[];
  limits: TTarsDatasetLimits;
  onClose: () => void;
}) {
  const localize = useLocalize();
  const dropdownSearch = useTarsDropdownSearch();
  const { showToast } = useToastContext();
  const levelLabelId = useId();

  const sourcesQuery = useTarsFileSystemSourcesQuery(knowledgeBaseId);
  const [sourceId, setSourceId] = useState('');
  const [name, setName] = useState('');
  const [syncAll, setSyncAll] = useState(false);
  const [uploadOnly, setUploadOnly] = useState(false);
  const [levelId, setLevelId] = useState<string | null>(null);
  const [chunkSize, setChunkSize] = useState<number>(FILE_SYSTEM_DEFAULT_CHUNK.chunkSize);
  const [overlap, setOverlap] = useState<number>(FILE_SYSTEM_DEFAULT_CHUNK.overlap);
  const [selected, setSelected] = useState<string[]>([]);
  const [overrides, setOverrides] = useState<Record<string, ChunkOverride>>({});
  const [filter, setFilter] = useState('');
  /** Written the way pwc_tars writes import paths; `''` binds the group's own path. */
  const [folder, setFolder] = useState('');
  const [dates, setDates] = useState(ANY_DATE);

  const listed = useFolderFiles(knowledgeBaseId, sourceId, folder, dates);
  const { listing, files: scopedFiles } = listed;

  /** A server already linked here stays listed: each folder is its own association. */
  const available = useMemo(() => sourcesQuery.data ?? [], [sourcesQuery.data]);

  useEffect(() => {
    if (sourceId === '' && available.length > 0) {
      setSourceId(available[0].id);
    }
  }, [available, sourceId]);

  /** Ticks the dates leave out are kept for when the dates let them back in, but neither counted nor sent. */
  const ticked = useMemo(() => {
    const inScope = new Set(scopedFiles);
    return selected.filter((file) => inScope.has(file));
  }, [scopedFiles, selected]);

  const visibleFiles = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle === ''
      ? scopedFiles
      : scopedFiles.filter((file) => file.toLowerCase().includes(needle));
  }, [scopedFiles, filter]);

  /** Files that would sit beside an upload of the same name; only a listed folder can be checked. */
  const { uploaded } = useMemo(() => documentNamesBySource(documents), [documents]);
  const sameNames = useMemo(
    () => sameNamesIn(syncAll ? scopedFiles : ticked, uploaded),
    [syncAll, scopedFiles, ticked, uploaded],
  );

  const importMutation = useImportTarsFileSystemMutation(knowledgeBaseId, {
    onSuccess: ({ background }) => {
      showToast({
        message: localize(
          background ? 'com_ui_tars_kb_ds_import_background' : 'com_ui_tars_kb_ds_imported',
        ),
        status: 'success',
      });
      onClose();
    },
    onError: (error) =>
      showToast({
        message: relayedError(error) ?? localize('com_ui_tars_kb_ds_import_failed'),
        status: 'error',
      }),
  });

  const changeSource = (value: string) => {
    setSourceId(value);
    listed.forget();
    setSelected([]);
    setOverrides({});
    setFolder('');
  };

  /** A tick outside the new folder would import a file the binding no longer covers. */
  const changeFolder = (value: string) => {
    setFolder(value);
    listed.forget();
    setSelected([]);
    setOverrides({});
  };

  const toggle = (file: string) =>
    setSelected((prev) => (prev.includes(file) ? prev.filter((v) => v !== file) : [...prev, file]));

  const allVisibleSelected =
    visibleFiles.length > 0 && visibleFiles.every((file) => selected.includes(file));
  const toggleAllVisible = (checked: boolean) => {
    const visible = new Set(visibleFiles);
    setSelected((prev) =>
      checked
        ? [...prev.filter((file) => !visible.has(file)), ...visibleFiles]
        : prev.filter((file) => !visible.has(file)),
    );
  };

  const settingsOf = (file: string) => ({
    chunkSize: overrides[file]?.chunkSize ?? chunkSize,
    overlap: overrides[file]?.overlap ?? overlap,
  });

  const setOverride = (file: string, patch: ChunkOverride) =>
    setOverrides((prev) => ({ ...prev, [file]: { ...prev[file], ...patch } }));

  /**
   * Taking everything sends only the files given their own chunking: pwc_tars
   * walks the folder itself and gives the rest the group's, which also keeps a
   * large folder clear of its per-request file cap. Stored without processing,
   * no file has chunking of its own to send.
   */
  const overridden = uploadOnly ? [] : scopedFiles.filter((file) => overrides[file] != null);
  const filesToSend = syncAll ? overridden : ticked;

  /**
   * The hidden values are kept for when 只儲存不處理 is switched off, but neither
   * checked nor sent: pwc_tars still refuses an overlap past the chunk size.
   */
  const sentSettingsOf = (file: string) =>
    uploadOnly ? FILE_SYSTEM_DEFAULT_CHUNK : settingsOf(file);
  const groupSettings = uploadOnly ? FILE_SYSTEM_DEFAULT_CHUNK : { chunkSize, overlap };

  const invalidFiles = new Set(
    filesToSend.filter((file) => {
      const settings = settingsOf(file);
      return chunkSettingsInvalid(settings.chunkSize, settings.overlap, limits);
    }),
  );

  const trimmedName = name.trim();
  const invalidChunk =
    !uploadOnly && (chunkSettingsInvalid(chunkSize, overlap, limits) || invalidFiles.size > 0);
  const datesProblem = modifiedProblem(dates);
  const canImport =
    sourceId !== '' &&
    trimmedName !== '' &&
    !invalidChunk &&
    datesProblem == null &&
    (syncAll || ticked.length > 0) &&
    !importMutation.isLoading;

  const submit = () => {
    if (!canImport) {
      return;
    }
    importMutation.mutate({
      fileSystemId: sourceId,
      data: {
        name: trimmedName,
        syncAll,
        uploadOnly,
        ...groupSettings,
        ...rangeOf(dates),
        selectedFolder: folder,
        files: filesToSend.map((path) => ({ path, ...sentSettingsOf(path) })),
        ...(levelId != null ? { dataSecurityLevelId: levelId } : {}),
      },
    });
  };

  /** Fetching sources, having none, and the form itself are three outcomes. */
  const body = () => {
    if (sourcesQuery.isLoading) {
      return (
        <div className="flex h-32 items-center justify-center">
          <Spinner />
        </div>
      );
    }

    if (available.length === 0) {
      return (
        <Alert variant="neutral" role="note">
          {localize('com_ui_tars_kb_ds_no_file_servers')}
        </Alert>
      );
    }

    return (
      <>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label id="tars-fs-source-label">{localize('com_ui_tars_kb_ds_file_server')}</Label>
            <Dropdown
              {...dropdownSearch}
              value={sourceId}
              onChange={changeSource}
              options={available.map((source) => ({
                value: source.id,
                label:
                  source.mount_type != null ? `${source.name} (${source.mount_type})` : source.name,
              }))}
              aria-labelledby="tars-fs-source-label"
              variant="field"
              sameWidth
              className="w-full"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tars-fs-name">
              {localize('com_ui_tars_kb_ds_group_name')}
              <span className="text-pwc-danger ml-0.5">*</span>
            </Label>
            <Input
              id="tars-fs-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
        </div>

        {/**
         * What every file of the group is processed with, in one compact card: the three
         * values the binding records side by side, one shared note, then 只儲存不處理.
         * Switched on, a note takes the chunking fields' place, so the row keeps its height
         * and the switch stays under the pointer.
         */}
        <section
          className="border-border-light space-y-3 rounded-lg border p-3"
          aria-labelledby="tars-fs-processing-title"
        >
          <p id="tars-fs-processing-title" className="text-text-primary text-sm font-medium">
            {localize('com_ui_tars_kb_ds_processing')}
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="min-w-0 space-y-1.5">
              <Label id={levelLabelId}>{localize('com_ui_tars_kb_level_default')}</Label>
              <LevelSelect
                labelId={levelLabelId}
                levels={levels}
                value={levelId}
                onChange={setLevelId}
              />
            </div>
            {uploadOnly ? (
              <Alert variant="neutral" role="note" className="sm:col-span-2 sm:self-end">
                {localize('com_ui_tars_kb_ds_upload_only_chunk_hint')}
              </Alert>
            ) : (
              <>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="tars-fs-chunk">{localize('com_ui_tars_kb_chunk_size')}</Label>
                  <Input
                    id="tars-fs-chunk"
                    type="number"
                    min={1}
                    max={limits.max_chunk_size}
                    value={chunkSize}
                    onChange={(event) => setChunkSize(Number(event.target.value))}
                    aria-invalid={invalidChunk}
                  />
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="tars-fs-overlap">{localize('com_ui_tars_kb_overlap')}</Label>
                  <Input
                    id="tars-fs-overlap"
                    type="number"
                    min={0}
                    max={limits.max_overlap}
                    value={overlap}
                    onChange={(event) => setOverlap(Number(event.target.value))}
                    aria-invalid={invalidChunk}
                  />
                </div>
              </>
            )}
          </div>
          {invalidChunk && (
            <p className="text-pwc-danger text-xs">
              {localize('com_ui_tars_kb_ds_chunk_invalid', {
                0: String(limits.max_chunk_size),
                1: String(limits.max_overlap),
              })}
            </p>
          )}
          <p className="text-text-secondary text-xs">
            {localize(
              uploadOnly
                ? 'com_ui_tars_kb_ds_processing_hint_upload_only'
                : 'com_ui_tars_kb_ds_processing_hint',
            )}
          </p>
          <div className="border-border-light flex items-center justify-between gap-3 border-t pt-3">
            <div className="min-w-0">
              <Label htmlFor="tars-fs-upload-only" className="text-sm">
                {localize('com_ui_tars_kb_ds_upload_only')}
              </Label>
              <p className="text-text-secondary text-xs">
                {localize('com_ui_tars_kb_ds_upload_only_hint')}
              </p>
            </div>
            <Switch
              id="tars-fs-upload-only"
              checked={uploadOnly}
              onCheckedChange={setUploadOnly}
              aria-label={localize('com_ui_tars_kb_ds_upload_only')}
            />
          </div>
        </section>

        <section className="border-border-light space-y-3 rounded-lg border p-3">
          <p className="text-text-primary text-sm font-medium">
            {localize('com_ui_tars_kb_ds_import_scope')}
          </p>
          {scope()}
        </section>

        <Alert variant="info" role="note">
          {localize('com_ui_tars_kb_ds_import_background_hint')}
        </Alert>
      </>
    );
  };

  /** The folder to bind, then which of its files to take. */
  const scope = () => (
    <>
      <div className="space-y-1.5">
        <Label>{localize('com_ui_tars_kb_ds_bind_folder')}</Label>
        {sourceId !== '' && (
          <FolderPicker
            knowledgeBaseId={knowledgeBaseId}
            fileSystemId={sourceId}
            folder={folder}
            onChange={changeFolder}
          />
        )}
      </div>
      <div className="border-border-light border-t pt-3">
        <ModifiedField value={dates} onChange={setDates} />
      </div>
      {syncAllSwitch()}
      {fileList()}
    </>
  );

  /**
   * Not listed yet, listing, too many to list, or listed. Taking everything
   * needs no listing; it only lets a file keep its own chunking, or, stored
   * without processing, shows what will be imported.
   */
  const fileList = () => {
    if (listed.needsAsking) {
      return (
        <div className="space-y-2 text-center">
          <p className="text-text-secondary text-sm">{localize(listPrompt())}</p>
          <Button
            variant="outline"
            onClick={listed.ask}
            disabled={sourceId === '' || datesProblem === 'order'}
          >
            <Eye className="size-4" aria-hidden />
            {localize('com_ui_tars_kb_ds_browse')}
          </Button>
        </div>
      );
    }
    if (listed.isFetching) {
      return (
        <div className="text-text-secondary flex h-24 items-center justify-center gap-2 text-sm">
          <Spinner className="size-4" />
          {localize('com_ui_tars_kb_ds_connecting')}
        </div>
      );
    }
    if (listed.isError || listing == null) {
      return <Alert variant="error">{fileListingError(listed.error, localize)}</Alert>;
    }
    if (listing.tooMany) {
      return (
        <Alert variant="warning" role="note">
          {fileListingCutShort(listing, localize)}
        </Alert>
      );
    }
    return (
      <>
        {hasDates(dates) && <ModifiedMatch dated={listed} />}
        {syncAll && !hasDates(dates) && (
          <p className="text-text-secondary text-sm">
            {localize('com_ui_tars_kb_ds_sync_all_count', { 0: String(scopedFiles.length) })}
          </p>
        )}
        <SameNameNotice messageKey="com_ui_tars_kb_same_name_import_warning" names={sameNames} />
        {fileTable()}
      </>
    );
  };

  const listPrompt = (): TranslationKeys => {
    if (!syncAll) {
      return listed.outdated ? 'com_ui_tars_kb_ds_modified_relist' : 'com_ui_tars_kb_ds_list_hint';
    }
    return uploadOnly
      ? 'com_ui_tars_kb_ds_list_optional_upload_only'
      : 'com_ui_tars_kb_ds_list_optional';
  };

  const syncAllSwitch = () => (
    <div className="border-border-light space-y-1 border-t pt-3">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="tars-fs-sync-all" className="text-sm">
          {localize(
            folder !== ''
              ? 'com_ui_tars_kb_ds_sync_all_folder'
              : 'com_ui_tars_kb_ds_sync_all_source',
          )}
        </Label>
        <Switch
          id="tars-fs-sync-all"
          checked={syncAll}
          onCheckedChange={setSyncAll}
          aria-label={localize('com_ui_tars_kb_ds_sync_all')}
        />
      </div>
      <p className="text-text-secondary text-xs">
        {localize(
          hasDates(dates)
            ? 'com_ui_tars_kb_ds_sync_all_hint_dated'
            : 'com_ui_tars_kb_ds_sync_all_hint',
        )}
      </p>
    </div>
  );

  /**
   * pwc_tars' own file table: each file's folder, update time and chunking, the
   * last editable per file. While everything is taken the ticks go, since every file is; stored
   * without processing the chunking columns go, their values kept.
   */
  const fileTable = () => (
    <>
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder={localize('com_ui_tars_audit_search_placeholder')}
            aria-label={localize('com_ui_tars_kb_ds_filter_files')}
            className="pl-9"
          />
        </div>
        <span className="text-text-secondary shrink-0 text-sm">
          {syncAll
            ? `${localize('com_ui_tars_kb_ds_total')}: ${scopedFiles.length}`
            : localize('com_ui_tars_audit_selected_count', { 0: String(ticked.length) })}
        </span>
      </div>

      {visibleFiles.length === 0 ? (
        <p className="text-text-secondary py-8 text-center text-sm">
          {localize(
            hasDates(dates) && scopedFiles.length === 0
              ? 'com_ui_tars_kb_ds_modified_no_match'
              : 'com_ui_tars_kb_ds_no_remote_files',
          )}
        </p>
      ) : (
        <div className="border-border-light max-h-72 overflow-auto rounded-lg border">
          <table
            className={cn(
              'w-full border-collapse text-sm',
              uploadOnly ? 'min-w-[40rem]' : 'min-w-[56rem]',
            )}
          >
            <thead className="bg-surface-secondary sticky top-0 z-10">
              <tr className="text-text-secondary text-left">
                <th className="w-10 px-3 py-2">
                  {!syncAll && (
                    <Checkbox
                      checked={allVisibleSelected}
                      onCheckedChange={(checked) => toggleAllVisible(checked === true)}
                      aria-label={localize('com_ui_tars_kb_ds_select_all')}
                    />
                  )}
                </th>
                <th className="w-10 px-2 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">{localize('com_ui_tars_fs_file_name')}</th>
                <th className="px-3 py-2 font-medium">
                  {localize('com_ui_tars_fs_file_directory')}
                </th>
                <th className="w-36 px-3 py-2 font-medium">
                  {localize('com_ui_tars_kb_ds_modified_at')}
                </th>
                {!uploadOnly && (
                  <>
                    <th className="w-28 px-2 py-2 font-medium">
                      {localize('com_ui_tars_kb_chunk_size')}
                    </th>
                    <th className="w-28 px-2 py-2 font-medium">
                      {localize('com_ui_tars_kb_overlap')}
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {visibleFiles.map((file, index) => {
                const settings = settingsOf(file);
                const invalid = invalidFiles.has(file);
                const directory = directoryOf(file);
                return (
                  <tr key={file} className="border-border-light hover:bg-surface-hover border-t">
                    <td className="px-3 py-1">
                      {!syncAll && (
                        <Checkbox
                          checked={selected.includes(file)}
                          onCheckedChange={() => toggle(file)}
                          aria-label={localize('com_ui_tars_kb_ds_select_item', { 0: file })}
                        />
                      )}
                    </td>
                    <td className="text-text-secondary px-2 py-1 tabular-nums">{index + 1}</td>
                    <td className="max-w-[20rem] px-3 py-1">
                      <div className="flex items-center gap-2">
                        <span className="text-text-primary min-w-0 truncate" title={file}>
                          {fileNameOf(file)}
                        </span>
                        {uploaded.has(storedFileName(file)) && (
                          <SameNameTag hintKey="com_ui_tars_kb_same_name_uploaded_hint" />
                        )}
                      </div>
                    </td>
                    <td className="max-w-[16rem] px-3 py-1">
                      <span className="text-text-secondary block truncate" title={directory}>
                        {directory === '' ? '—' : directory}
                      </span>
                    </td>
                    <td className="text-text-secondary px-3 py-1 whitespace-nowrap tabular-nums">
                      {modifiedStamp(listed.modifiedTimes.get(file))}
                    </td>
                    {!uploadOnly && (
                      <>
                        <td className="px-2 py-1">
                          <Input
                            type="number"
                            min={1}
                            max={limits.max_chunk_size}
                            value={settings.chunkSize}
                            onChange={(event) =>
                              setOverride(file, { chunkSize: Number(event.target.value) })
                            }
                            aria-label={`${localize('com_ui_tars_kb_chunk_size')} ${file}`}
                            aria-invalid={invalid}
                            className="h-8 w-24 text-right"
                          />
                        </td>
                        <td className="px-2 py-1">
                          <Input
                            type="number"
                            min={0}
                            max={limits.max_overlap}
                            value={settings.overlap}
                            onChange={(event) =>
                              setOverride(file, { overlap: Number(event.target.value) })
                            }
                            aria-label={`${localize('com_ui_tars_kb_overlap')} ${file}`}
                            aria-invalid={invalid}
                            className="h-8 w-24 text-right"
                          />
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && !importMutation.isLoading && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_kb_ds_import_group')}
        className="w-11/12 md:max-w-5xl"
        showCloseButton={true}
        mainClassName="min-w-0"
        main={<div className="max-h-[70vh] min-w-0 space-y-4 overflow-y-auto pr-1">{body()}</div>}
        buttons={
          <Button variant="submit" onClick={submit} disabled={!canImport}>
            {importMutation.isLoading ? (
              <Spinner className="size-4" />
            ) : (
              localize('com_ui_tars_kb_ds_import')
            )}
          </Button>
        }
      />
    </OGDialog>
  );
}
