import { useId, useMemo, useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import {
  Button,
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
import type { UploadEntry } from './helpers';
import {
  sameNamesIn,
  UPLOAD_ACCEPT,
  uploadEntryOf,
  storedFileName,
  UPLOAD_DEFAULTS,
  clashingUploads,
  unsupportedFiles,
  UPLOAD_TYPES_LABEL,
  documentUploadForm,
  chunkSettingsInvalid,
  documentNamesBySource,
} from './helpers';
import { useUploadTarsDocumentsMutation } from '~/data-provider';
import { SameNameTag, SameNameNotice } from './SameName';
import { relayedError } from '../helpers';
import { LevelSelect } from './Level';
import { useLocalize } from '~/hooks';

/**
 * Uploads documents into a knowledge base.
 *
 * The three ceilings come from pwc_tars' own `sys_config` rows rather than
 * being hard-coded here — an install that raised `MAX_CHUNK_SIZE` should not
 * be blocked by a number baked into the client.
 *
 * A re-upload replaces the earlier upload of the same name, but not a document
 * group's file, so picking a name a group already brought in is warned about first.
 */
export default function UploadDialog({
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
  const { showToast } = useToastContext();
  const fileRef = useRef<HTMLInputElement>(null);
  const levelLabelId = useId();
  const typesHintId = useId();

  const [files, setFiles] = useState<UploadEntry[]>([]);
  const [processImages, setProcessImages] = useState<boolean>(UPLOAD_DEFAULTS.processImages);
  const [levelId, setLevelId] = useState<string | null>(null);

  const uploadMutation = useUploadTarsDocumentsMutation(knowledgeBaseId, {
    onSuccess: () => {
      showToast({ message: localize('com_ui_tars_kb_uploaded'), status: 'success' });
      onClose();
    },
    onError: (error) =>
      showToast({
        message: relayedError(error) ?? localize('com_ui_tars_admin_error'),
        status: 'error',
      }),
  });

  const addFiles = (selected: FileList | null) => {
    if (selected == null) {
      return;
    }
    const added = Array.from(selected).map(uploadEntryOf);
    setFiles((prev) => [...prev, ...added]);
    /** Clear the input so re-picking the same file still fires a change. */
    if (fileRef.current != null) {
      fileRef.current.value = '';
    }
  };

  const setPerFile = (index: number, patch: Partial<UploadEntry>) =>
    setFiles((prev) => prev.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));

  const tooManyFiles = files.length > limits.max_upload_counts;
  const invalidIndexes = useMemo(
    () =>
      new Set(
        files
          .map((entry, index) =>
            chunkSettingsInvalid(entry.chunkSize, entry.overlap, limits) ? index : -1,
          )
          .filter((index) => index >= 0),
      ),
    [files, limits],
  );

  const { grouped } = useMemo(() => documentNamesBySource(documents), [documents]);
  const sameNames = useMemo(
    () =>
      sameNamesIn(
        files.map((entry) => entry.file.name),
        grouped,
      ),
    [files, grouped],
  );

  const unsupported = useMemo(
    () => unsupportedFiles(files.map((entry) => entry.file.name)),
    [files],
  );
  const clashes = useMemo(() => clashingUploads(files.map((entry) => entry.file.name)), [files]);

  const canUpload =
    files.length > 0 &&
    !tooManyFiles &&
    unsupported.length === 0 &&
    clashes.length === 0 &&
    invalidIndexes.size === 0 &&
    !uploadMutation.isLoading;

  const upload = () => uploadMutation.mutate(documentUploadForm(files, { processImages, levelId }));

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && !uploadMutation.isLoading && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_tars_kb_upload_documents')}
        className="w-11/12 md:max-w-3xl"
        showCloseButton={true}
        mainClassName="min-w-0"
        main={
          <div className="max-h-[70vh] min-w-0 space-y-4 overflow-y-auto pr-1">
            <div className="space-y-1.5">
              <Label htmlFor="tars-doc-files">
                {localize('com_ui_tars_kb_choose_files')}
                <span className="text-status-error-strong ml-0.5">*</span>
              </Label>
              <Input
                id="tars-doc-files"
                ref={fileRef}
                type="file"
                multiple
                accept={UPLOAD_ACCEPT}
                aria-describedby={typesHintId}
                onChange={(event) => addFiles(event.target.files)}
              />
              <p className={`text-xs ${tooManyFiles ? 'text-pwc-danger' : 'text-text-secondary'}`}>
                {localize('com_ui_tars_kb_ds_upload_limit', {
                  0: String(files.length),
                  1: String(limits.max_upload_counts),
                })}
              </p>
              <p id={typesHintId} className="text-text-secondary text-xs">
                {localize('com_ui_tars_kb_upload_types', { 0: UPLOAD_TYPES_LABEL })}
              </p>
            </div>

            <div className="border-border-light flex items-center justify-between gap-3 rounded-lg border p-3">
              <Label htmlFor="tars-doc-vlm" className="text-sm">
                {localize('com_ui_tars_kb_process_images')}
              </Label>
              <Switch
                id="tars-doc-vlm"
                checked={processImages}
                onCheckedChange={setProcessImages}
                aria-label={localize('com_ui_tars_kb_process_images')}
              />
            </div>

            <div className="space-y-1.5">
              <Label id={levelLabelId}>{localize('com_ui_tars_kb_level_default')}</Label>
              <LevelSelect
                labelId={levelLabelId}
                levels={levels}
                value={levelId}
                onChange={setLevelId}
              />
              <p className="text-text-secondary text-xs">
                {localize('com_ui_tars_kb_level_upload_hint')}
              </p>
            </div>

            <SameNameNotice
              variant="error"
              messageKey="com_ui_tars_kb_upload_unsupported"
              names={unsupported}
            />
            <SameNameNotice
              variant="error"
              messageKey="com_ui_tars_kb_upload_clash"
              names={clashes.map((group) => group.join(', '))}
            />
            <SameNameNotice
              messageKey="com_ui_tars_kb_same_name_upload_warning"
              names={sameNames}
            />

            {files.length > 0 && (
              <div className="data-table-scroll border-border-light max-h-64 overflow-auto rounded-lg border">
                <table className="w-max min-w-full border-collapse text-sm">
                  <thead className="bg-surface-secondary sticky top-0 z-10">
                    <tr className="text-text-secondary text-left">
                      <th className="px-3 py-2 font-medium">
                        {localize('com_ui_tars_kb_ds_name')}
                      </th>
                      <th className="px-3 py-2 font-medium">
                        {localize('com_ui_tars_kb_chunk_size')}
                      </th>
                      <th className="px-3 py-2 font-medium">
                        {localize('com_ui_tars_kb_overlap')}
                      </th>
                      <th className="w-10 px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {files.map((entry, index) => (
                      <tr
                        key={`${entry.file.name}-${index}`}
                        className="border-border-light border-t"
                      >
                        <td className="max-w-[18rem] px-3 py-1.5">
                          <div className="flex items-center gap-2">
                            <span className="min-w-0 truncate" title={entry.file.name}>
                              {entry.file.name}
                            </span>
                            {grouped.has(storedFileName(entry.file.name)) && (
                              <SameNameTag hintKey="com_ui_tars_kb_same_name_grouped_hint" />
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-1.5">
                          <Input
                            type="number"
                            min={1}
                            max={limits.max_chunk_size}
                            value={entry.chunkSize}
                            onChange={(event) =>
                              setPerFile(index, { chunkSize: Number(event.target.value) })
                            }
                            aria-label={localize('com_ui_tars_kb_chunk_size')}
                            aria-invalid={invalidIndexes.has(index)}
                            className="w-28"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <Input
                            type="number"
                            min={0}
                            max={limits.max_overlap}
                            value={entry.overlap}
                            onChange={(event) =>
                              setPerFile(index, { overlap: Number(event.target.value) })
                            }
                            aria-label={localize('com_ui_tars_kb_overlap')}
                            aria-invalid={invalidIndexes.has(index)}
                            className="w-28"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))}
                            aria-label={localize('com_ui_delete')}
                            title={localize('com_ui_delete')}
                          >
                            <X className="size-4" aria-hidden />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {invalidIndexes.size > 0 && (
              <p className="text-pwc-danger text-xs">
                {localize('com_ui_tars_kb_ds_chunk_invalid', {
                  0: String(limits.max_chunk_size),
                  1: String(limits.max_overlap),
                })}
              </p>
            )}
          </div>
        }
        buttons={
          <Button variant="submit" onClick={upload} disabled={!canUpload} className="gap-1.5">
            {uploadMutation.isLoading ? (
              <Spinner className="size-4" />
            ) : (
              <Upload className="size-4" aria-hidden />
            )}
            {localize(
              sameNames.length > 0 ? 'com_ui_tars_kb_upload_anyway' : 'com_ui_tars_kb_upload',
            )}
          </Button>
        }
      />
    </OGDialog>
  );
}
