import { useMemo, useState } from 'react';
import { Eye, Search } from 'lucide-react';
import {
  Alert,
  Button,
  Checkbox,
  Input,
  Label,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  Switch,
} from '@librechat/client';
import type {
  TTarsDocument,
  TTarsDatasetLimits,
  TTarsDatasetFileSystemLink,
} from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import type { ModifiedRange } from './dates';
import {
  sameNamesIn,
  recordedChunk,
  storedFileName,
  bindingFolderOf,
  fileSystemLabel,
  fileListingError,
  fileListingCutShort,
  chunkSettingsInvalid,
  documentNamesBySource,
} from './helpers';
import {
  rangeOf,
  choiceOf,
  hasDates,
  recordedRange,
  modifiedStamp,
  modifiedProblem,
} from './dates';
import { useTarsFileSystemSourcesQuery } from '~/data-provider';
import ModifiedField, { ModifiedMatch } from './Modified';
import { SameNameTag, SameNameNotice } from './SameName';
import { useFolderFiles } from './listing';
import FolderPicker from './FolderPicker';
import { useLocalize } from '~/hooks';

/** A file's own chunking where it departs from the association's; unset fields follow it. */
type ChunkOverride = { chunkSize?: number; overlap?: number };

export type EditFile = { path: string; chunkSize: number; overlap: number };
export type EditValue = {
  folder: string;
  dates: ModifiedRange;
  syncAll: boolean;
  files: EditFile[];
};

const directoryOf = (file: string): string => {
  const cut = file.lastIndexOf('/');
  return cut === -1 ? '' : file.slice(0, cut).replace(/^\/+/, '');
};

const fileNameOf = (file: string): string => file.slice(file.lastIndexOf('/') + 1);

/**
 * Re-points one document-group association at another folder, other update dates or
 * a different set of files, each with its own chunking. The folder is chosen one level at a
 * time from the one stored, and files are listed only when asked, so a large
 * share opens at once. The association's schedule and its recorded chunking are
 * kept; the caller sends the request and closes this dialog, so the work carries
 * on in the background.
 */
export default function FileSystemEditDialog({
  knowledgeBaseId,
  documents,
  link,
  limits,
  onConfirm,
  onClose,
}: {
  knowledgeBaseId: string;
  documents: TTarsDocument[];
  link: TTarsDatasetFileSystemLink;
  limits: TTarsDatasetLimits;
  onConfirm: (value: EditValue) => void;
  onClose: () => void;
}) {
  const localize = useLocalize();

  const base = useMemo(() => recordedChunk(link), [link]);
  const sourcesQuery = useTarsFileSystemSourcesQuery(knowledgeBaseId);
  const source = sourcesQuery.data?.find((row) => row.id === link.dataset_file_system_id);
  /** pwc_tars stores the directory with the group's path in front; the picker counts from the listing root. */
  const storedFolder = useMemo(
    () => bindingFolderOf(source?.mount_type, source?.path, link.directory_path),
    [source, link.directory_path],
  );
  const [chosenFolder, setChosenFolder] = useState<string | null>(null);
  const folder = chosenFolder ?? storedFolder;
  const [syncAll, setSyncAll] = useState(link.is_sync_all === true);
  const [selected, setSelected] = useState<string[]>([]);
  const [overrides, setOverrides] = useState<Record<string, ChunkOverride>>({});
  const [filter, setFilter] = useState('');
  const [dates, setDates] = useState(() => choiceOf(recordedRange(link)));

  const listed = useFolderFiles(knowledgeBaseId, link.dataset_file_system_id, folder, dates);
  const { listing, files: scopedFiles } = listed;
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

  /** A tick outside the new folder would pull in a file the association no longer covers. */
  const changeFolder = (value: string) => {
    setChosenFolder(value);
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
    chunkSize: overrides[file]?.chunkSize ?? base.chunkSize,
    overlap: overrides[file]?.overlap ?? base.overlap,
  });

  const setOverride = (file: string, patch: ChunkOverride) =>
    setOverrides((prev) => ({ ...prev, [file]: { ...prev[file], ...patch } }));

  /**
   * Taking everything sends only the files given their own chunking: pwc_tars
   * reads the folder itself, in the background, and gives the rest the binding's.
   */
  const filesToSend = syncAll ? scopedFiles.filter((file) => overrides[file] != null) : ticked;

  const invalidFiles = new Set(
    filesToSend.filter((file) => {
      const settings = settingsOf(file);
      return chunkSettingsInvalid(settings.chunkSize, settings.overlap, limits);
    }),
  );

  const datesProblem = modifiedProblem(dates);
  const canConfirm =
    source != null &&
    datesProblem == null &&
    (syncAll || ticked.length > 0) &&
    invalidFiles.size === 0;

  const submit = () => {
    if (!canConfirm) {
      return;
    }
    onConfirm({
      folder,
      dates: rangeOf(dates),
      syncAll,
      files: filesToSend.map((path) => ({ path, ...settingsOf(path) })),
    });
  };

  const body = () => {
    if (sourcesQuery.isLoading) {
      return (
        <div className="flex h-32 items-center justify-center">
          <Spinner />
        </div>
      );
    }
    if (source == null) {
      return (
        <p className="text-text-destructive text-sm">
          {localize('com_ui_tars_kb_ds_source_unavailable')}
        </p>
      );
    }

    return (
      <>
        <div className="space-y-1.5">
          <Label>{localize('com_ui_tars_kb_ds_bind_folder')}</Label>
          <FolderPicker
            knowledgeBaseId={knowledgeBaseId}
            fileSystemId={link.dataset_file_system_id}
            folder={folder}
            onChange={changeFolder}
          />
        </div>

        <div className="border-border-light border-t pt-3">
          <ModifiedField value={dates} onChange={setDates} />
        </div>

        <div className="border-border-light space-y-1 border-t pt-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="tars-fs-edit-sync-all" className="text-sm">
              {localize(
                folder !== ''
                  ? 'com_ui_tars_kb_ds_sync_all_folder'
                  : 'com_ui_tars_kb_ds_sync_all_source',
              )}
            </Label>
            <Switch
              id="tars-fs-edit-sync-all"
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

        {fileList()}
      </>
    );
  };

  const listPrompt = (): TranslationKeys => {
    if (syncAll) {
      return 'com_ui_tars_kb_ds_list_optional';
    }
    return listed.outdated ? 'com_ui_tars_kb_ds_modified_relist' : 'com_ui_tars_kb_ds_list_hint';
  };

  /** Not listed yet, listing, too many to list, or listed. */
  const fileList = () => {
    if (listed.needsAsking) {
      return (
        <div className="space-y-2 text-center">
          <p className="text-text-secondary text-sm">{localize(listPrompt())}</p>
          <Button variant="outline" onClick={listed.ask} disabled={datesProblem === 'order'}>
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
        <div className="flex items-center gap-2">
          <div className="border-border-control focus-within:border-border-heavy flex min-w-0 flex-1 items-center rounded-lg border ps-3">
            <Search className="text-text-secondary size-4 shrink-0" aria-hidden />
            <Input
              variant="flush"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder={localize('com_ui_tars_audit_search_placeholder')}
              aria-label={localize('com_ui_tars_kb_ds_filter_files')}
            />
          </div>
          <span className="text-text-secondary shrink-0 text-sm">
            {syncAll
              ? `${localize('com_ui_tars_kb_ds_total')}: ${scopedFiles.length}`
              : localize('com_ui_tars_audit_selected_count', { 0: String(ticked.length) })}
          </span>
        </div>

        <p className="text-text-secondary text-xs">
          {localize('com_ui_tars_kb_ds_edit_chunk_hint', {
            0: `${base.chunkSize} / ${base.overlap}`,
          })}
        </p>

        <SameNameNotice messageKey="com_ui_tars_kb_same_name_import_warning" names={sameNames} />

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
            <table className="w-full min-w-[56rem] border-collapse text-sm">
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
                  <th className="w-28 px-2 py-2 font-medium">
                    {localize('com_ui_tars_kb_chunk_size')}
                  </th>
                  <th className="w-28 px-2 py-2 font-medium">
                    {localize('com_ui_tars_kb_overlap')}
                  </th>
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {invalidFiles.size > 0 && (
          <p className="text-text-destructive text-xs">
            {localize('com_ui_tars_kb_ds_chunk_invalid', {
              0: String(limits.max_chunk_size),
              1: String(limits.max_overlap),
            })}
          </p>
        )}
      </>
    );
  };

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_kb_ds_edit_title', { 0: fileSystemLabel(link) })}
        className="w-11/12 md:max-w-5xl"
        showCloseButton={true}
        mainClassName="min-w-0"
        main={
          <div className="max-h-[70vh] min-w-0 space-y-4 overflow-y-auto pr-1">
            <p className="text-text-secondary text-xs">
              {localize('com_ui_tars_kb_ds_edit_current', {
                0:
                  (link.directory_path ?? '') === ''
                    ? localize('com_ui_tars_kb_ds_whole_source')
                    : (link.directory_path ?? ''),
              })}
            </p>
            <p className="text-text-destructive text-xs">
              {localize('com_ui_tars_kb_ds_edit_warning')}
            </p>
            {body()}
          </div>
        }
        buttons={
          <Button variant="submit" onClick={submit} disabled={!canConfirm}>
            {localize('com_ui_tars_kb_ds_edit_confirm')}
          </Button>
        }
      />
    </OGDialog>
  );
}
